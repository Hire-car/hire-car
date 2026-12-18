"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminRole } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeInvalidateTag } from "@/lib/cache/safe-cache";

const ADMIN_REVIEW_ROLES = ["support", "moderator", "admin", "owner", "super_admin"];

const REVIEW_SOURCES = [
  "customer_web",
  "booking_enquiry",
  "admin_entry",
  "google_verified",
  "email_feedback",
  "phone_feedback",
] as const;

const createAdminReviewSchema = z.object({
  customerName: z.string().trim().min(2, "Customer display name is required").max(120),
  reviewerAvatarUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .refine(
      (val) => !val || /^https?:\/\//i.test(val) || val.startsWith("/"),
      "Avatar URL must be a valid http(s) URL or local path",
    ),
  rating: z.coerce.number().int().min(1).max(5),
  body: z.string().trim().min(10, "Review text must be at least 10 characters").max(2000),
  organizationId: z.string().uuid("Please select a valid vendor"),
  vehicleId: z.string().uuid().optional().nullable().or(z.literal("")),
  reviewedAt: z.string().trim().optional().nullable(),
  reviewSource: z.enum(REVIEW_SOURCES).default("admin_entry"),
  bookingReference: z.string().trim().max(120).optional().nullable(),
  status: z.enum(["pending", "approved", "rejected"]).default("approved"),
  moderationNote: z.string().trim().max(1000).optional().nullable(),
  authenticityConfirmed: z.literal(true, {
    message: "You must confirm that the feedback is genuine and permission to publish exists.",
  }),
});

const updateAdminReviewSchema = z.object({
  reviewId: z.string().uuid(),
  customerName: z.string().trim().min(2).max(120),
  reviewerAvatarUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .refine(
      (val) => !val || /^https?:\/\//i.test(val) || val.startsWith("/"),
      "Avatar URL must be a valid http(s) URL or local path",
    ),
  rating: z.coerce.number().int().min(1).max(5),
  body: z.string().trim().min(10).max(2000),
  organizationId: z.string().uuid(),
  vehicleId: z.string().uuid().optional().nullable().or(z.literal("")),
  reviewedAt: z.string().trim().optional().nullable(),
  reviewSource: z.enum(REVIEW_SOURCES).default("admin_entry"),
  bookingReference: z.string().trim().max(120).optional().nullable(),
  status: z.enum(["pending", "approved", "rejected"]),
  moderationNote: z.string().trim().max(1000).optional().nullable(),
  editReason: z.string().trim().min(3, "Please provide a brief reason for editing this review").max(500),
});

async function revalidateReviewSurfaces(organizationId?: string | null) {
  revalidatePath("/admin/reviews");
  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/locations");
  revalidatePath("/locations/[city]", "page");
  revalidatePath("/locations/[city]/suburbs/[suburb]", "page");
  revalidatePath("/vendors");
  revalidatePath("/vendors/[slug]", "page");
  revalidatePath("/cars/[slug]", "page");

  if (organizationId) {
    try {
      const supabase = createAdminClient();
      const { data: org } = await supabase
        .from("organizations")
        .select("slug")
        .eq("id", organizationId)
        .maybeSingle();
      if (org?.slug) {
        revalidatePath(`/vendors/${org.slug}`);
      }
    } catch {
      // non-fatal
    }
  }

  safeInvalidateTag("reviews");
  safeInvalidateTag("testimonials");
  safeInvalidateTag("vendors");
  safeInvalidateTag("public");
}

async function verifyBookingReference(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
  bookingReference: string | null | undefined,
): Promise<{ isVerified: boolean; leadId: string | null }> {
  const ref = bookingReference?.trim();
  if (!ref) {
    return { isVerified: false, leadId: null };
  }

  // Only mark verified when an actual lead/booking UUID matches this organization server-side.
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(ref)) {
    return { isVerified: false, leadId: null };
  }

  const { data: lead } = await supabase
    .from("leads")
    .select("id")
    .eq("id", ref)
    .eq("vendor_id", organizationId)
    .maybeSingle();

  if (lead?.id) {
    return { isVerified: true, leadId: lead.id };
  }

  const { data: booking } = await supabase
    .from("bookings")
    .select("id, lead_id")
    .eq("id", ref)
    .eq("vendor_id", organizationId)
    .maybeSingle();

  if (booking?.id) {
    return { isVerified: true, leadId: (booking as { lead_id?: string | null }).lead_id ?? null };
  }

  return { isVerified: false, leadId: null };
}

async function writeReviewAuditLog(
  supabase: ReturnType<typeof createAdminClient>,
  params: {
    adminUserId: string;
    reviewId: string;
    action:
      | "review_create"
      | "review_edit"
      | "review_publish"
      | "review_unpublish"
      | "review_delete"
      | "review_restore";
    previousState: Record<string, unknown>;
    newState: Record<string, unknown>;
    reason?: string;
  },
) {
  await Promise.allSettled([
    supabase.from("admin_action_logs").insert({
      admin_user_id: params.adminUserId,
      target_type: "review",
      target_id: params.reviewId,
      action: params.action,
      previous_state: params.previousState,
      new_state: params.newState,
    }),
    supabase.from("audit_logs").insert({
      actor_user_id: params.adminUserId,
      action: params.action,
      resource_type: "review",
      resource_id: params.reviewId,
      metadata: {
        reason: params.reason ?? null,
        previous_state: params.previousState,
        new_state: params.newState,
      },
    }),
  ]);
}

export async function createAdminReviewAction(input: z.input<typeof createAdminReviewSchema>) {
  try {
    const admin = await requireAdminRole(ADMIN_REVIEW_ROLES);
    const parsed = createAdminReviewSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid review payload",
      };
    }

    const data = parsed.data;
    const vehicleId = data.vehicleId ? data.vehicleId : null;
    const supabase = createAdminClient();

    // Verify organization exists
    const { data: org } = await supabase
      .from("organizations")
      .select("id")
      .eq("id", data.organizationId)
      .maybeSingle();
    if (!org) {
      return { success: false, error: "Selected vendor was not found." };
    }

    // If vehicleId supplied, verify it belongs to the selected organization
    if (vehicleId) {
      const { data: veh } = await supabase
        .from("vehicles")
        .select("id, organization_id")
        .eq("id", vehicleId)
        .maybeSingle();
      if (!veh || veh.organization_id !== data.organizationId) {
        return {
          success: false,
          error: "Selected vehicle does not belong to the chosen vendor.",
        };
      }
    }

    // Truthful verification: ONLY verified when backed by a real lead/booking record
    const verification = await verifyBookingReference(
      supabase,
      data.organizationId,
      data.bookingReference,
    );

    const reviewedAtIso = data.reviewedAt
      ? new Date(data.reviewedAt).toISOString()
      : new Date().toISOString();

    const insertPayload: Record<string, unknown> = {
      organization_id: data.organizationId,
      vehicle_id: vehicleId,
      lead_id: verification.leadId,
      customer_name: data.customerName,
      reviewer_avatar_url: data.reviewerAvatarUrl || null,
      rating: data.rating,
      body: data.body,
      status: data.status,
      reviewed_at: reviewedAtIso,
      review_source: data.reviewSource,
      booking_reference: data.bookingReference || null,
      is_verified: verification.isVerified,
      created_by_admin_id: admin.id,
      updated_by_admin_id: admin.id,
      updated_at: new Date().toISOString(),
      is_deleted: false,
      moderation_note: data.moderationNote || null,
    };

    let { data: inserted, error } = await supabase
      .from("reviews")
      .insert(insertPayload)
      .select("id, customer_name, rating, body, status, organization_id, vehicle_id, is_verified, review_source, reviewed_at")
      .single();

    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        error.message?.toLowerCase().includes("schema cache"))
    ) {
      console.warn("[admin/reviews] createAdminReviewAction retrying with core columns:", error.message);
      const fallbackInsert = await supabase
        .from("reviews")
        .insert({
          organization_id: data.organizationId,
          vehicle_id: vehicleId,
          lead_id: verification.leadId,
          customer_name: data.customerName,
          rating: data.rating,
          body: data.body,
          status: data.status,
        })
        .select("id, customer_name, rating, body, status, organization_id, vehicle_id")
        .single();
      inserted = fallbackInsert.data as typeof inserted;
      error = fallbackInsert.error;
    }

    if (error || !inserted) {
      return { success: false, error: error?.message || "Failed to create review." };
    }

    await writeReviewAuditLog(supabase, {
      adminUserId: admin.id,
      reviewId: inserted.id,
      action: "review_create",
      previousState: {},
      newState: {
        customer_name: inserted.customer_name,
        rating: inserted.rating,
        status: inserted.status,
        organization_id: inserted.organization_id,
        vehicle_id: inserted.vehicle_id,
        is_verified: inserted.is_verified,
        review_source: inserted.review_source,
      },
      reason: "Admin added genuine customer review",
    });

    await revalidateReviewSurfaces(data.organizationId);
    return { success: true, reviewId: inserted.id, isVerified: verification.isVerified };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unauthorized or unexpected error",
    };
  }
}

export async function updateAdminReviewAction(input: z.input<typeof updateAdminReviewSchema>) {
  try {
    const admin = await requireAdminRole(ADMIN_REVIEW_ROLES);
    const parsed = updateAdminReviewSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid review update payload",
      };
    }

    const data = parsed.data;
    const vehicleId = data.vehicleId ? data.vehicleId : null;
    const supabase = createAdminClient();

    const { data: existing } = await supabase
      .from("reviews")
      .select("*")
      .eq("id", data.reviewId)
      .maybeSingle();

    if (!existing) {
      return { success: false, error: "Review not found." };
    }

    if (vehicleId) {
      const { data: veh } = await supabase
        .from("vehicles")
        .select("id, organization_id")
        .eq("id", vehicleId)
        .maybeSingle();
      if (!veh || veh.organization_id !== data.organizationId) {
        return {
          success: false,
          error: "Selected vehicle does not belong to the chosen vendor.",
        };
      }
    }

    // Re-evaluate verification honestly: keep true if already lead-backed OR new reference validates
    const verification = await verifyBookingReference(
      supabase,
      data.organizationId,
      data.bookingReference,
    );
    const isVerified = Boolean(existing.lead_id || verification.isVerified);

    const reviewedAtIso = data.reviewedAt
      ? new Date(data.reviewedAt).toISOString()
      : existing.reviewed_at || existing.created_at;

    const updatePayload = {
      organization_id: data.organizationId,
      vehicle_id: vehicleId,
      customer_name: data.customerName,
      reviewer_avatar_url: data.reviewerAvatarUrl || null,
      rating: data.rating,
      body: data.body,
      status: data.status,
      reviewed_at: reviewedAtIso,
      review_source: data.reviewSource,
      booking_reference: data.bookingReference || null,
      is_verified: isVerified,
      updated_by_admin_id: admin.id,
      updated_at: new Date().toISOString(),
      moderation_note: data.moderationNote || null,
    };

    const { error } = await supabase
      .from("reviews")
      .update(updatePayload)
      .eq("id", data.reviewId);

    if (error) {
      return { success: false, error: `Failed to update review: ${error.message}` };
    }

    await writeReviewAuditLog(supabase, {
      adminUserId: admin.id,
      reviewId: data.reviewId,
      action: "review_edit",
      previousState: {
        customer_name: existing.customer_name,
        rating: existing.rating,
        body: existing.body,
        status: existing.status,
        organization_id: existing.organization_id,
        vehicle_id: existing.vehicle_id,
        reviewed_at: existing.reviewed_at,
        review_source: existing.review_source,
      },
      newState: {
        customer_name: updatePayload.customer_name,
        rating: updatePayload.rating,
        body: updatePayload.body,
        status: updatePayload.status,
        organization_id: updatePayload.organization_id,
        vehicle_id: updatePayload.vehicle_id,
        reviewed_at: updatePayload.reviewed_at,
        review_source: updatePayload.review_source,
      },
      reason: data.editReason,
    });

    await revalidateReviewSurfaces(data.organizationId);
    if (existing.organization_id && existing.organization_id !== data.organizationId) {
      await revalidateReviewSurfaces(existing.organization_id);
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update review",
    };
  }
}

export async function toggleReviewPublishAction(
  reviewId: string,
  publish: boolean,
  reason = "Status updated from admin reviews dashboard",
) {
  try {
    const admin = await requireAdminRole(ADMIN_REVIEW_ROLES);
    const idCheck = z.string().uuid().safeParse(reviewId);
    if (!idCheck.success) {
      return { success: false, error: "Invalid review ID" };
    }

    const supabase = createAdminClient();
    const { data: existing } = await supabase
      .from("reviews")
      .select("id, status, is_deleted, organization_id")
      .eq("id", reviewId)
      .maybeSingle();

    if (!existing) {
      return { success: false, error: "Review not found" };
    }

    const nextStatus = publish ? "approved" : "pending";
    const { error } = await supabase
      .from("reviews")
      .update({
        status: nextStatus,
        is_deleted: false,
        deleted_at: null,
        updated_by_admin_id: admin.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", reviewId);

    if (error) {
      return { success: false, error: error.message };
    }

    await writeReviewAuditLog(supabase, {
      adminUserId: admin.id,
      reviewId,
      action: publish ? "review_publish" : "review_unpublish",
      previousState: { status: existing.status, is_deleted: existing.is_deleted },
      newState: { status: nextStatus, is_deleted: false },
      reason,
    });

    await revalidateReviewSurfaces(existing.organization_id);
    return { success: true, status: nextStatus };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update publication status",
    };
  }
}

export async function softDeleteReviewAction(
  reviewId: string,
  reason = "Soft-deleted by admin from dashboard",
) {
  try {
    const admin = await requireAdminRole(ADMIN_REVIEW_ROLES);
    const idCheck = z.string().uuid().safeParse(reviewId);
    if (!idCheck.success) {
      return { success: false, error: "Invalid review ID" };
    }

    const supabase = createAdminClient();
    const { data: existing } = await supabase
      .from("reviews")
      .select("id, status, is_deleted, organization_id, customer_name, rating")
      .eq("id", reviewId)
      .maybeSingle();

    if (!existing) {
      return { success: false, error: "Review not found" };
    }

    const now = new Date().toISOString();
    const { error } = await supabase
      .from("reviews")
      .update({
        status: "deleted",
        is_deleted: true,
        deleted_at: now,
        updated_by_admin_id: admin.id,
        updated_at: now,
      })
      .eq("id", reviewId);

    if (error) {
      return { success: false, error: error.message };
    }

    await writeReviewAuditLog(supabase, {
      adminUserId: admin.id,
      reviewId,
      action: "review_delete",
      previousState: { status: existing.status, is_deleted: existing.is_deleted },
      newState: { status: "deleted", is_deleted: true, deleted_at: now },
      reason,
    });

    await revalidateReviewSurfaces(existing.organization_id);
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete review",
    };
  }
}

export async function restoreReviewAction(
  reviewId: string,
  restoreStatus: "pending" | "approved" = "pending",
  reason = "Restored by admin from dashboard",
) {
  try {
    const admin = await requireAdminRole(ADMIN_REVIEW_ROLES);
    const idCheck = z.string().uuid().safeParse(reviewId);
    if (!idCheck.success) {
      return { success: false, error: "Invalid review ID" };
    }

    const supabase = createAdminClient();
    const { data: existing } = await supabase
      .from("reviews")
      .select("id, status, is_deleted, organization_id")
      .eq("id", reviewId)
      .maybeSingle();

    if (!existing) {
      return { success: false, error: "Review not found" };
    }

    const now = new Date().toISOString();
    const { error } = await supabase
      .from("reviews")
      .update({
        status: restoreStatus,
        is_deleted: false,
        deleted_at: null,
        updated_by_admin_id: admin.id,
        updated_at: now,
      })
      .eq("id", reviewId);

    if (error) {
      return { success: false, error: error.message };
    }

    await writeReviewAuditLog(supabase, {
      adminUserId: admin.id,
      reviewId,
      action: "review_restore",
      previousState: { status: existing.status, is_deleted: existing.is_deleted },
      newState: { status: restoreStatus, is_deleted: false, deleted_at: null },
      reason,
    });

    await revalidateReviewSurfaces(existing.organization_id);
    return { success: true, status: restoreStatus };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to restore review",
    };
  }
}
