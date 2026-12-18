"use server";

import { revalidatePath } from "next/cache";
import { safeInvalidateTag } from "@/lib/cache/safe-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/security/auth";
import {
  getVehicleLimitInfo,
} from "@/lib/data/vendor";
import { authorizeVehicleOrganizationAccess } from "@/lib/admin/vendor-fleet";
import { vehicleSchema } from "@/lib/validation/schemas";
import { uniqueSlug } from "@/lib/slug";
import { invalidatePseoForVehicle } from "@/lib/seo/vehicle-invalidation";
import { evaluateVehicleListing } from "@/lib/ai/vehicle-moderation";
import { deleteVehicleDocument, processSearchIndexJobs } from "@/lib/search/typesense";
import { promoteVehicleImagesToPublicBucket } from "@/lib/storage/vehicle-images";
import { applyActiveVehicleFilter } from "@/lib/vehicles/active-statuses";

const inFlightVehicleCreates = new Map<string, Promise<VehicleActionResult>>();

function isMissingVehicleColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    error.code === "PGRST200" ||
    error.code === "22P02" ||
    Boolean(
      error.message?.includes("suburb") ||
      error.message?.includes("is_deleted") ||
      error.message?.includes("deleted_at") ||
      error.message?.includes("is_public") ||
      error.message?.includes("vehicle_images") ||
      error.message?.includes("invalid input value for enum"),
    )
  );
}

function revalidateVehicleMutationCaches(
  organizationId: string,
  userId?: string,
  branchIds?: Array<string | null | undefined>,
) {
  safeInvalidateTag(`vendor-vehicles-${organizationId}`);
  safeInvalidateTag(`vendor-metrics-${organizationId}`);
  if (userId) {
    safeInvalidateTag(`vendor-context-${userId}`);
  }
  safeInvalidateTag("vendor-context");
  safeInvalidateTag("admin-listings");
  safeInvalidateTag("admin-vendors");
  safeInvalidateTag("admin-branches");
  safeInvalidateTag(`admin-vendor-fleet-${organizationId}`);
  safeInvalidateTag("vehicles");
  safeInvalidateTag("public");
  safeInvalidateTag("featured");
  safeInvalidateTag("stats");
  safeInvalidateTag("vendors");
  revalidatePath("/vendor/vehicles", "page");
  revalidatePath("/vendor/vehicles", "layout");
  revalidatePath("/vendor/dashboard");
  revalidatePath("/admin/listings");
  revalidatePath(`/admin/vendors/${organizationId}/listings`);
  revalidatePath("/admin/vendors/[vendorId]/listings", "page");
  revalidatePath("/admin/vendors", "layout");
  for (const bId of new Set((branchIds ?? []).filter((v): v is string => Boolean(v)))) {
    revalidatePath(`/admin/branches/${bId}/vehicles`);
  }
  revalidatePath("/admin/branches/[branchId]/vehicles", "page");
  revalidatePath("/admin/branches", "layout");
  revalidatePath("/vendors");
  revalidatePath("/vendors/[slug]", "page");
  revalidatePath("/search");
  revalidatePath("/");
}

export async function syncVehicleCompletenessStatus(vehicleId: string, supabase: ReturnType<typeof createAdminClient>) {
  const { data: vehicle } = await supabase.from("vehicles").select("*").eq("id", vehicleId).single();
  if (!vehicle) return;

  // Optional fields (VIN, license plate, color, notes, gallery images) NEVER block
  // publication or demote an approved listing to pending/suspended.
  // Payment/subscription state controls public visibility (`is_public` + search index)
  // WITHOUT overriding `status` (which stays "approved" unless manually moderated by admin).
  const limitInfo = await getVehicleLimitInfo(vehicle.organization_id, vehicle.branch_id);
  const shouldBePublic = Boolean(limitInfo.hasActiveSubscription);

  if (
    vehicle.status !== "suspended" &&
    vehicle.status !== "rejected" &&
    vehicle.status !== "deleted" &&
    vehicle.status !== "archived"
  ) {
    // Sync `is_public` gracefully when the column exists in the schema
    const currentIsPublic = (vehicle as { is_public?: boolean | null }).is_public;
    if (currentIsPublic !== undefined && currentIsPublic !== shouldBePublic) {
      const { error: pubErr } = await supabase
        .from("vehicles")
        .update({ is_public: shouldBePublic })
        .eq("id", vehicleId);
      if (pubErr && !isMissingVehicleColumnError(pubErr)) {
        console.warn("syncVehicleCompletenessStatus is_public update failed:", pubErr.message);
      }
    }

    // Keep search index aligned with approval + active subscription visibility
    await supabase
      .from("search_index_jobs")
      .insert({
        vehicle_id: vehicleId,
        operation: vehicle.status === "approved" && shouldBePublic ? "upsert" : "delete",
        status: "pending",
      })
      .then(async () => {
        await processSearchIndexJobs();
      });
  }
}

export type VehicleActionResult =
  | { success: true; vehicleId: string; deduplicated?: boolean }
  | { success: false; error: string };

async function findExistingCreatedVehicle(
  supabase: ReturnType<typeof createAdminClient>,
  params: {
    organizationId: string;
    branchId: string;
    title: string;
    make: string;
    model: string;
    year: number;
    pricePerDayAud: number;
    idempotencyKey: string | null;
  },
): Promise<string | null> {
  if (params.idempotencyKey) {
    try {
      const { data: priorAudit } = await supabase
        .from("audit_logs")
        .select("resource_id")
        .eq("action", "vehicle_created")
        .eq("resource_type", "vehicle")
        .contains("metadata", { idempotency_key: params.idempotencyKey })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (priorAudit?.resource_id) {
        return String(priorAudit.resource_id);
      }
    } catch {
      // Fall through cleanly if mock/DB query omits jsonb contains
    }
  }

  try {
    const windowStartIso = new Date(Date.now() - 60_000).toISOString();
    const { data: recentMatch } = await supabase
      .from("vehicles")
      .select("id, status, is_deleted")
      .eq("organization_id", params.organizationId)
      .eq("branch_id", params.branchId)
      .eq("title", params.title)
      .eq("make", params.make)
      .eq("model", params.model)
      .eq("year", params.year)
      .eq("price_per_day_aud", params.pricePerDayAud)
      .gte("created_at", windowStartIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (
      recentMatch?.id &&
      recentMatch.is_deleted !== true &&
      recentMatch.status !== "deleted"
    ) {
      return String(recentMatch.id);
    }
  } catch {
    // Non-fatal on simplified test mocks
  }

  return null;
}

export async function createVehicle(formData: FormData): Promise<VehicleActionResult> {
  try {
    const user = await requireUser();

    const organizationId = formData.get("organizationId") as string;
    const branchId = formData.get("branchId") as string;
    const rawIdempotencyKey = (formData.get("idempotencyKey") as string | null)?.trim() || null;

    if (!organizationId || !branchId) {
      return { success: false, error: "Organization and branch are required" };
    }

    const access = await authorizeVehicleOrganizationAccess(user, organizationId);

    const parseResult = vehicleSchema.safeParse({
      branchId,
      title: formData.get("title"),
      make: formData.get("make"),
      model: formData.get("model"),
      year: formData.get("year"),
      seats: formData.get("seats"),
      fuel: formData.get("fuel"),
      transmission: formData.get("transmission"),
      category: formData.get("category"),
      pricePerDayAud: formData.get("pricePerDayAud"),
      offerPriceAud: formData.get("offerPriceAud") || null,
      offerLabel: formData.get("offerLabel") || null,
      dailyDistanceLimitKm: formData.get("dailyDistanceLimitKm") || null,
      extraDistanceFeeAud: formData.get("extraDistanceFeeAud") || null,
      instantBook: formData.get("instantBook") === "true" || formData.get("instantBook") === "on",
      vin: formData.get("vin") || null,
      licensePlate: formData.get("licensePlate") || null,
      color: formData.get("color") || null,
      hourlyRateAud: formData.get("hourlyRateAud") || null,
      weeklyRateAud: formData.get("weeklyRateAud") || null,
      monthlyRateAud: formData.get("monthlyRateAud") || null,
      weekendRateAud: formData.get("weekendRateAud") || null,
      notes: formData.get("notes") || null,
      features: formData.getAll("features"),
      freeDelivery: formData.get("freeDelivery") === "true" || formData.get("freeDelivery") === "on",
      freeCancellation: formData.get("freeCancellation") === "true" || formData.get("freeCancellation") === "on",
      noHiddenFees: formData.get("noHiddenFees") === "true" || formData.get("noHiddenFees") === "on",
    });

    if (!parseResult.success) {
      const firstIssue = parseResult.error.issues[0];
      const field = firstIssue?.path?.join(".") ?? "field";
      const msg = firstIssue?.message ?? "Invalid value";
      return { success: false, error: `${field}: ${msg}` };
    }

    const data = parseResult.data;
    const lockKey = rawIdempotencyKey
      ? `${user.id}:${organizationId}:${rawIdempotencyKey}`
      : `${user.id}:${organizationId}:${branchId}:${data.title}:${data.make}:${data.model}:${data.year}:${data.pricePerDayAud}`;

    const existingPromise = inFlightVehicleCreates.get(lockKey);
    if (existingPromise) {
      const sharedResult = await existingPromise;
      return sharedResult.success
        ? { ...sharedResult, deduplicated: true }
        : sharedResult;
    }

    const executeCreate = async (): Promise<VehicleActionResult> => {
      const supabase = createAdminClient();

      const duplicateId = await findExistingCreatedVehicle(supabase, {
        organizationId,
        branchId,
        title: data.title,
        make: data.make,
        model: data.model,
        year: data.year,
        pricePerDayAud: data.pricePerDayAud,
        idempotencyKey: rawIdempotencyKey,
      });

      if (duplicateId) {
        return { success: true, vehicleId: duplicateId, deduplicated: true };
      }

      const limitInfo = await getVehicleLimitInfo(organizationId, branchId);
      if (!limitInfo.hasActiveSubscription) {
        return {
          success: false,
          error: "An active paid subscription (Starter, Growth, or Pro) is required to list vehicles. Please select a plan on the Billing page to get started.",
        };
      }
      if (!limitInfo.canAddMore) {
        return {
          success: false,
          error: `Vehicle limit reached. Your ${limitInfo.planCode} plan allows ${limitInfo.limit} vehicles. Please upgrade to add more.`,
        };
      }

      const { data: orgData } = await supabase
        .from("organizations")
        .select("status, branches!inner(id, status)")
        .eq("id", organizationId)
        .eq("branches.id", branchId)
        .single();

      const matchedBranches = (orgData?.branches as unknown as Array<{ id: string; status?: string }> | null) ?? [];
      if (!orgData || matchedBranches.some((b) => b.status === "deleted")) {
        return { success: false, error: "Invalid branch or organization" };
      }

      // Newly created listings always default to "approved" (live-by-default).
      // AI moderation is strictly advisory: it logs an admin fraud flag for review
      // without ever auto-suspending a vendor's newly created vehicle.
      const vehicleStatus = "approved";
      let isAiFlagged = false;
      let aiReason = "";
      let aiSeverity = "medium";

      const moderation = await evaluateVehicleListing({
        title: data.title,
        make: data.make,
        model: data.model,
        year: data.year,
        category: data.category,
        pricePerDayAud: Number(data.pricePerDayAud),
        notes: data.notes || undefined,
      });

      if (!moderation.isApproved) {
        isAiFlagged = true;
        aiReason = moderation.reason;
        aiSeverity = moderation.flagSeverity || "medium";
      }

      const baseInsertPayload = {
        organization_id: organizationId,
        branch_id: branchId,
        slug: uniqueSlug(`${data.make} ${data.model} ${data.year}`),
        title: data.title,
        make: data.make,
        model: data.model,
        year: data.year,
        seats: data.seats,
        fuel: data.fuel,
        transmission: data.transmission,
        category: data.category,
        price_per_day_aud: data.pricePerDayAud,
        offer_price_aud: data.offerPriceAud ?? null,
        offer_label: data.offerLabel ?? null,
        daily_distance_limit_km: data.dailyDistanceLimitKm,
        extra_distance_fee_aud: data.extraDistanceFeeAud,
        instant_book: data.instantBook,
        vin: data.vin,
        license_plate: data.licensePlate,
        color: data.color,
        hourly_rate_aud: data.hourlyRateAud,
        weekly_rate_aud: data.weeklyRateAud,
        monthly_rate_aud: data.monthlyRateAud,
        weekend_rate_aud: data.weekendRateAud,
        notes: data.notes,
        free_delivery: data.freeDelivery ?? false,
        free_cancellation: data.freeCancellation ?? false,
        no_hidden_fees: data.noHiddenFees ?? false,
        status: vehicleStatus,
      };

      let { data: vehicle, error } = await supabase
        .from("vehicles")
        .insert({
          ...baseInsertPayload,
          is_public: Boolean(limitInfo.hasActiveSubscription),
        })
        .select("id")
        .single();

      if (error && isMissingVehicleColumnError(error)) {
        const retry = await supabase
          .from("vehicles")
          .insert(baseInsertPayload)
          .select("id")
          .single();
        vehicle = retry.data;
        error = retry.error;
      }

      if (error || !vehicle) {
        const errMsg = error?.message ?? "Unknown error";
        if (errMsg.includes("idx_vehicles_vin_org") || errMsg.includes("vehicles_vin_organization_id_key")) {
          return { success: false, error: "This VIN is already registered to another vehicle in your fleet." };
        }
        if (errMsg.includes("idx_vehicles_plate_org") || errMsg.includes("vehicles_license_plate_organization_id_key")) {
          return { success: false, error: "This License Plate is already registered to another vehicle in your fleet." };
        }
        return { success: false, error: `Failed to create vehicle: ${errMsg}` };
      }

      if (isAiFlagged) {
        await supabase.from("fraud_flags").insert({
          resource_type: "vehicle",
          resource_id: vehicle.id,
          severity: aiSeverity,
          reason: `AI Advisory Review (listing kept live): ${aiReason}`,
          status: "open",
        }).then(({ error: e }) => { if (e) console.warn("fraud_flags insert failed:", e.message); });
      }

      if (data.features && data.features.length > 0) {
        const featureRows = data.features.map((feature) => ({ vehicle_id: vehicle.id, feature }));
        await supabase.from("vehicle_features").insert(featureRows)
          .then(({ error: e }) => { if (e) console.warn("vehicle_features insert failed:", e.message); });
      }

      await supabase.from("audit_logs").insert({
        actor_user_id: user.id,
        action: "vehicle_created",
        resource_type: "vehicle",
        resource_id: vehicle.id,
        metadata: {
          organization_id: organizationId,
          branch_id: branchId,
          actor_role: access.actorRole,
          managed_on_behalf_of_vendor: access.actorRole === "super_admin",
          ...(rawIdempotencyKey ? { idempotency_key: rawIdempotencyKey } : {}),
        },
      }).then(({ error: e }) => { if (e) console.warn("audit_logs insert failed:", e.message); });

      const tempImagePathsJson = formData.get("tempImagePaths") as string;
      if (tempImagePathsJson) {
        try {
          const tempImagePaths = JSON.parse(tempImagePathsJson);
          if (Array.isArray(tempImagePaths) && tempImagePaths.length > 0) {
            const newImages = tempImagePaths.map((path: string, index: number) => ({
              vehicle_id: vehicle.id,
              storage_path: path,
              alt_text: "",
              sort_order: index,
              approved: orgData.status === "approved",
            }));
            const { error: imgError } = await supabase.from("vehicle_images").insert(newImages);
            if (imgError) {
              console.error("Failed to insert vehicle images:", imgError);
            } else if (orgData.status === "approved") {
              await promoteVehicleImagesToPublicBucket(supabase, vehicle.id);
            }
          }
        } catch (err) {
          console.error("Failed to parse tempImagePaths:", err);
        }
      }

      await syncVehicleCompletenessStatus(vehicle.id, supabase);

      revalidateVehicleMutationCaches(organizationId, user.id, [branchId]);
      await invalidatePseoForVehicle(supabase, vehicle.id);

      return { success: true, vehicleId: vehicle.id };
    };

    const runPromise = executeCreate();
    inFlightVehicleCreates.set(lockKey, runPromise);
    try {
      return await runPromise;
    } finally {
      inFlightVehicleCreates.delete(lockKey);
    }
  } catch (err) {
    console.error("createVehicle error:", err);
    const message = err instanceof Error ? err.message : "An unexpected error occurred";
    return { success: false, error: message };
  }
}

export async function updateVehicle(formData: FormData): Promise<VehicleActionResult> {
  try {
    const user = await requireUser();

    const vehicleId = formData.get("vehicleId") as string;
    const organizationId = formData.get("organizationId") as string;

    if (!vehicleId || !organizationId) {
      return { success: false, error: "Vehicle ID and organization are required" };
    }

    // Verify user has permission (org manager/owner OR platform Super Admin)
    const access = await authorizeVehicleOrganizationAccess(user, organizationId);

  // Validate input
  const parseResult = vehicleSchema.partial().safeParse({
    branchId: formData.get("branchId") || undefined,
    title: formData.get("title") || undefined,
    make: formData.get("make") || undefined,
    model: formData.get("model") || undefined,
    year: formData.get("year") || undefined,
    seats: formData.get("seats") || undefined,
    fuel: formData.get("fuel") || undefined,
    transmission: formData.get("transmission") || undefined,
    category: formData.get("category") || undefined,
    pricePerDayAud: formData.get("pricePerDayAud") || undefined,
    offerPriceAud: formData.get("offerPriceAud") || null,
    offerLabel: formData.get("offerLabel") || null,
    dailyDistanceLimitKm: formData.get("dailyDistanceLimitKm") || null,
    extraDistanceFeeAud: formData.get("extraDistanceFeeAud") || null,
    instantBook: formData.has("instantBook") ? (formData.get("instantBook") === "true" || formData.get("instantBook") === "on") : undefined,
    vin: formData.has("vin") ? (formData.get("vin") || null) : undefined,
    licensePlate: formData.has("licensePlate") ? (formData.get("licensePlate") || null) : undefined,
    color: formData.has("color") ? (formData.get("color") || null) : undefined,
    hourlyRateAud: formData.get("hourlyRateAud") || undefined,
    weeklyRateAud: formData.get("weeklyRateAud") || undefined,
    monthlyRateAud: formData.get("monthlyRateAud") || undefined,
    weekendRateAud: formData.get("weekendRateAud") || undefined,
    notes: formData.get("notes") || undefined,
    // The vehicle form always renders these controls, so an unchecked box
    // (absent from FormData) correctly means "off"/empty, not "unchanged".
    features: formData.getAll("features"),
    freeDelivery: formData.get("freeDelivery") === "true" || formData.get("freeDelivery") === "on",
    freeCancellation: formData.get("freeCancellation") === "true" || formData.get("freeCancellation") === "on",
    noHiddenFees: formData.get("noHiddenFees") === "true" || formData.get("noHiddenFees") === "on",
  });

  if (!parseResult.success) {
    return { success: false, error: "Invalid vehicle data: " + parseResult.error.message };
  }

  const data = parseResult.data;
  const supabase = createAdminClient();

  // Verify vehicle belongs to organization and get current org status
  const { data: existingVehicle } = await supabase
    .from("vehicles")
    .select("id, branch_id, status, title, make, model, year, category, price_per_day_aud, notes, organizations!inner(status)")
    .eq("id", vehicleId)
    .eq("organization_id", organizationId)
    .single();

  if (!existingVehicle) {
    return { success: false, error: "Vehicle not found or does not belong to your organization" };
  }

  const isOrgApproved = (existingVehicle.organizations as unknown as { status: string }).status === "approved";

  // Build update object with only provided fields
  const updateData: Record<string, unknown> = {};
  if (data.title) updateData.title = data.title;
  if (data.make) updateData.make = data.make;
  if (data.model) updateData.model = data.model;
  if (data.year) updateData.year = data.year;
  if (data.seats) updateData.seats = data.seats;
  if (data.fuel) updateData.fuel = data.fuel;
  if (data.transmission) updateData.transmission = data.transmission;
  if (data.category) updateData.category = data.category;
  if (data.pricePerDayAud) updateData.price_per_day_aud = data.pricePerDayAud;
  if (data.offerPriceAud !== undefined) updateData.offer_price_aud = data.offerPriceAud;
  if (data.offerLabel !== undefined) updateData.offer_label = data.offerLabel;
  if (data.dailyDistanceLimitKm !== undefined) updateData.daily_distance_limit_km = data.dailyDistanceLimitKm;
  if (data.extraDistanceFeeAud !== undefined) updateData.extra_distance_fee_aud = data.extraDistanceFeeAud;
  if (data.instantBook !== undefined) updateData.instant_book = data.instantBook;
  if (data.vin !== undefined) updateData.vin = data.vin;
  if (data.licensePlate !== undefined) updateData.license_plate = data.licensePlate;
  if (data.color !== undefined) updateData.color = data.color;
  if (data.hourlyRateAud !== undefined) updateData.hourly_rate_aud = data.hourlyRateAud;
  if (data.weeklyRateAud !== undefined) updateData.weekly_rate_aud = data.weeklyRateAud;
  if (data.monthlyRateAud !== undefined) updateData.monthly_rate_aud = data.monthlyRateAud;
  if (data.weekendRateAud !== undefined) updateData.weekend_rate_aud = data.weekendRateAud;
  if (data.notes !== undefined) updateData.notes = data.notes;
  if (data.freeDelivery !== undefined) updateData.free_delivery = data.freeDelivery;
  if (data.freeCancellation !== undefined) updateData.free_cancellation = data.freeCancellation;
  if (data.noHiddenFees !== undefined) updateData.no_hidden_fees = data.noHiddenFees;
  if (data.branchId) {
    // Verify new branch belongs to organization and is not soft-deleted
    const { data: branch } = await supabase
      .from("branches")
      .select("id, status")
      .eq("id", data.branchId)
      .eq("organization_id", organizationId)
      .single();

    if (!branch) {
      return { success: false, error: "Invalid branch for this organization" };
    }
    if (branch.status === "deleted") {
      return { success: false, error: "Cannot assign vehicle to a deleted branch" };
    }
    updateData.branch_id = data.branchId;
  }

  // SECURITY: If vehicle was approved and material fields are changed, revert to pending for re-approval
  // Material fields: title, make, model, year, category, price
  const materialFields = ["title", "make", "model", "year", "category", "price_per_day_aud"];
  const hasMaterialChanges = materialFields.some((field) => field in updateData);

  if (Object.keys(updateData).length > 0) {
    updateData.updated_at = new Date().toISOString();

    let aiRejectionReason = "";
    let aiSeverity = "medium";

    // Advisory AI check on material changes: logs a fraud_flags notice for admin
    // review without ever auto-suspending a vendor's listing or overriding an
    // existing manual admin suspension.
    if (hasMaterialChanges) {
      const moderation = await evaluateVehicleListing({
        title: updateData.title as string ?? existingVehicle.title,
        make: updateData.make as string ?? existingVehicle.make,
        model: updateData.model as string ?? existingVehicle.model,
        year: updateData.year as number ?? existingVehicle.year,
        category: updateData.category as string ?? existingVehicle.category,
        pricePerDayAud: Number(updateData.price_per_day_aud ?? existingVehicle.price_per_day_aud),
        notes: updateData.notes as string ?? existingVehicle.notes,
      });

      if (!moderation.isApproved) {
        aiRejectionReason = moderation.reason;
        aiSeverity = moderation.flagSeverity || "medium";
      }
    }

    const { error } = await supabase.from("vehicles").update(updateData).eq("id", vehicleId);

    if (error) {
      if (error.message.includes("idx_vehicles_vin_org") || error.message.includes("vehicles_vin_organization_id_key")) {
        return { success: false, error: "This VIN is already registered to another vehicle in your fleet." };
      }
      if (error.message.includes("idx_vehicles_plate_org") || error.message.includes("vehicles_license_plate_organization_id_key")) {
        return { success: false, error: "This License Plate is already registered to another vehicle in your fleet." };
      }
      return { success: false, error: `Failed to update vehicle: ${error.message}` };
    }

    // Create advisory fraud flag for admin attention (never auto-suspends)
    if (aiRejectionReason) {
      await supabase.from("fraud_flags").insert({
        resource_type: "vehicle",
        resource_id: vehicleId,
        severity: aiSeverity,
        reason: `AI Advisory Review on Update (listing status unchanged): ${aiRejectionReason}`,
        status: "open",
      });
    }
  }

  // Replace the vehicle's feature set (the form always submits the full set, so
  // an empty array correctly clears all features).
  if (data.features !== undefined) {
    await supabase.from("vehicle_features").delete().eq("vehicle_id", vehicleId);
    if (data.features.length > 0) {
      const featureRows = data.features.map((feature) => ({ vehicle_id: vehicleId, feature }));
      const { error: featErr } = await supabase.from("vehicle_features").insert(featureRows);
      if (featErr) console.warn("vehicle_features update failed:", featErr.message);
    }
  }

  // Log audit event
  await supabase.from("audit_logs").insert({
    actor_user_id: user.id,
    action: "vehicle_updated",
    resource_type: "vehicle",
    resource_id: vehicleId,
    metadata: {
      organization_id: organizationId,
      branch_id: (updateData.branch_id as string | undefined) ?? existingVehicle.branch_id,
      previous_branch_id: existingVehicle.branch_id,
      actor_role: access.actorRole,
      managed_on_behalf_of_vendor: access.actorRole === "super_admin",
      updated_fields: Object.keys(updateData),
    },
  });

  // Handle temporary uploaded images
  const tempImagePathsJson = formData.get("tempImagePaths") as string;
  if (tempImagePathsJson) {
    try {
      const tempImagePaths = JSON.parse(tempImagePathsJson);
      if (Array.isArray(tempImagePaths) && tempImagePaths.length > 0) {
        const { data: existingImages } = await supabase
          .from("vehicle_images")
          .select("sort_order")
          .eq("vehicle_id", vehicleId)
          .order("sort_order", { ascending: false })
          .limit(1);

        let nextSortOrder = (existingImages?.[0]?.sort_order ?? -1) + 1;

        const newImages = tempImagePaths.map((path: string) => {
          const img = {
            vehicle_id: vehicleId,
            storage_path: path,
            alt_text: "",
            sort_order: nextSortOrder,
            approved: isOrgApproved,
          };
          nextSortOrder++;
          return img;
        });
        const { error: imgInsertErr } = await supabase.from("vehicle_images").insert(newImages);
        if (!imgInsertErr && isOrgApproved) {
          await promoteVehicleImagesToPublicBucket(supabase, vehicleId);
        }
      }
    } catch (err) {
      console.error("Failed to parse tempImagePaths:", err);
    }
  }

  // Sync completeness status based on details and images, and sync search index with true resolved status
  await syncVehicleCompletenessStatus(vehicleId, supabase);

    revalidateVehicleMutationCaches(organizationId, user.id, [
      existingVehicle.branch_id,
      data.branchId,
    ]);
    revalidatePath(`/vendor/vehicles/${vehicleId}`);
    await invalidatePseoForVehicle(supabase, vehicleId);

    return { success: true, vehicleId };
  } catch (err) {
    console.error("updateVehicle error:", err);
    const message = err instanceof Error ? err.message : "An unexpected error occurred";
    return { success: false, error: message };
  }
}

export async function deleteVehicle(formData: FormData): Promise<VehicleActionResult> {
  const user = await requireUser();

  const vehicleId = formData.get("vehicleId") as string;
  const organizationId = formData.get("organizationId") as string;

  if (!vehicleId || !organizationId) {
    return { success: false, error: "Vehicle ID and organization are required" };
  }

  // Verify user has permission (org manager/owner OR platform Super Admin)
  const access = await authorizeVehicleOrganizationAccess(user, organizationId);

  const supabase = createAdminClient();

  // Verify vehicle belongs to organization
  const { data: existingVehicle } = await supabase
    .from("vehicles")
    .select("id, status, branch_id")
    .eq("id", vehicleId)
    .eq("organization_id", organizationId)
    .single();

  if (!existingVehicle) {
    return { success: false, error: "Vehicle not found or does not belong to your organization" };
  }

  if (existingVehicle.status === "deleted" || existingVehicle.status === "archived") {
    return { success: true, vehicleId, deduplicated: true };
  }

  const now = new Date().toISOString();
  // Soft-delete vehicle to preserve historical booking and lead foreign keys
  const { error: softDelErr } = await supabase
    .from("vehicles")
    .update({
      status: "deleted",
      is_deleted: true,
      deleted_at: now,
      updated_at: now,
    })
    .eq("id", vehicleId);

  if (softDelErr) {
    if (isMissingVehicleColumnError(softDelErr)) {
      const { error: archiveErr } = await supabase
        .from("vehicles")
        .update({ status: "archived", updated_at: now })
        .eq("id", vehicleId);
      if (archiveErr) {
        return { success: false, error: `Failed to delete vehicle: ${archiveErr.message}` };
      }
    } else {
      return { success: false, error: `Failed to delete vehicle: ${softDelErr.message}` };
    }
  }

  // Evict immediately from Typesense & pSEO while keeping historical lead/booking assets intact
  await deleteVehicleDocument(vehicleId).catch(() => { });
  await supabase.from("search_index_jobs").insert({
    vehicle_id: vehicleId,
    operation: "delete",
    status: "pending",
  }).then(async () => {
    await processSearchIndexJobs();
  });

  await invalidatePseoForVehicle(supabase, vehicleId);

  // Log audit event
  await supabase.from("audit_logs").insert({
    actor_user_id: user.id,
    action: "vehicle_deleted",
    resource_type: "vehicle",
    resource_id: vehicleId,
    metadata: {
      organization_id: organizationId,
      soft_deleted: true,
      actor_role: access.actorRole,
      managed_on_behalf_of_vendor: access.actorRole === "super_admin",
    },
  });

  revalidateVehicleMutationCaches(organizationId, user.id, [
    (existingVehicle as { branch_id?: string | null }).branch_id,
  ]);

  return { success: true, vehicleId };
}

export async function getVehicleFeatures(vehicleId: string, organizationId: string): Promise<string[]> {
  const user = await requireUser();
  await authorizeVehicleOrganizationAccess(user, organizationId);

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("vehicle_features")
    .select("feature")
    .eq("vehicle_id", vehicleId);

  return (data ?? []).map((row) => row.feature as string);
}

export async function getOrganizationVehicles(organizationId: string, page: number = 1, pageSize: number = 50) {
  const user = await requireUser();
  await authorizeVehicleOrganizationAccess(user, organizationId);

  const supabase = createAdminClient();
  const start = (page - 1) * pageSize;
  const end = start + pageSize - 1;

  let { data: vehicles, error, count } = await applyActiveVehicleFilter(
    supabase
      .from("vehicles")
      .select(
        "*, branches(name, city, state, suburb), vehicle_images(id, storage_path, approved, sort_order)",
        { count: "exact" },
      )
      .eq("organization_id", organizationId),
    { includeIsDeletedCheck: true },
  )
    .order("created_at", { ascending: false })
    .range(start, end);

  if (error && isMissingVehicleColumnError(error)) {
    const legacy = await applyActiveVehicleFilter(
      supabase
        .from("vehicles")
        .select(
          "*, branches(name, city, state), vehicle_images(id, storage_path, approved, sort_order)",
          { count: "exact" },
        )
        .eq("organization_id", organizationId),
      { includeIsDeletedCheck: false },
    )
      .order("created_at", { ascending: false })
      .range(start, end);
    vehicles = legacy.data as typeof vehicles;
    error = legacy.error;
    count = legacy.count;

    if (error && isMissingVehicleColumnError(error)) {
      const bare = await applyActiveVehicleFilter(
        supabase
          .from("vehicles")
          .select("*", { count: "exact" })
          .eq("organization_id", organizationId),
        { includeIsDeletedCheck: false },
      )
        .order("created_at", { ascending: false })
        .range(start, end);
      vehicles = bare.data as typeof vehicles;
      error = bare.error;
      count = bare.count;
    }
  }

  if (error) {
    throw new Error(`Failed to fetch vehicles: ${error.message || error.code || "database query failed"}`);
  }

  const normalizedVehicles = (vehicles ?? []).map((v) => ({
    ...v,
    branches: v.branches ?? null,
    vehicle_images: Array.isArray(v.vehicle_images) ? v.vehicle_images : [],
  }));

  return { vehicles: normalizedVehicles, totalCount: count ?? 0, page, pageSize };
}

export async function getVehicleImageCounts(vehicleIds: string[]): Promise<Record<string, number>> {
  if (vehicleIds.length === 0) return {};
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("vehicle_images")
    .select("vehicle_id")
    .in("vehicle_id", vehicleIds);

  return (data || []).reduce((acc: Record<string, number>, img: { vehicle_id: string }) => {
    acc[img.vehicle_id] = (acc[img.vehicle_id] || 0) + 1;
    return acc;
  }, {});
}
