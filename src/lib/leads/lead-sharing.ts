import { createAdminClient } from "@/lib/supabase/admin";
import { sendLeadAlert } from "@/lib/email/ses";

export interface EligibleVendorOption {
  id: string;
  name: string;
  abn: string;
  billingEmail: string | null;
  phone: string | null;
  locations: string[];
}

export interface LeadShareHistoryRecord {
  id: string;
  leadId: string;
  sourceOrganizationId: string | null;
  recipientOrganizationId: string;
  vendorName: string;
  vendorContact: string;
  sharedByUserId: string;
  sharedByName: string;
  sharedAt: string;
  status: "shared" | "viewed" | "contacted" | "converted" | "closed" | "revoked";
  notes: string | null;
}

export interface ShareLeadResult {
  leadId: string;
  shared: Array<{
    shareId: string;
    organizationId: string;
    vendorName: string;
  }>;
  skippedDuplicates: string[];
  skippedPrimary: boolean;
  skippedIneligible: string[];
}

/**
 * Fetch active/approved organizations eligible to receive shared leads.
 * Excludes pending, rejected, and suspended vendors.
 */
export async function getEligibleVendorsForSharing(): Promise<EligibleVendorOption[]> {
  const supabase = createAdminClient();
  let { data, error } = await supabase
    .from("organizations")
    .select(
      `
      id,
      name,
      abn,
      billing_email,
      phone,
      status,
      branches(city, state, suburb, status)
    `,
    )
    .eq("status", "approved")
    .order("name", { ascending: true });

  if (
    error &&
    (error.code === "42703" || error.code === "PGRST204" || error.message.includes("suburb"))
  ) {
    const legacyRes = await supabase
      .from("organizations")
      .select(
        `
        id,
        name,
        abn,
        billing_email,
        phone,
        status,
        branches(city, state, status)
      `,
      )
      .eq("status", "approved")
      .order("name", { ascending: true });
    data = legacyRes.data as typeof data;
    error = legacyRes.error;
  }

  if (error || !data) {
    if (error) {
      console.error("[Lead Sharing] Failed to fetch eligible vendors:", error.message);
    }
    return [];
  }

  return data.map((org) => {
    const branches = (org.branches as unknown as Array<{
      city?: string | null;
      state?: string | null;
      suburb?: string | null;
      status?: string | null;
    }>) ?? [];

    const locations = Array.from(
      new Set(
        branches
          .filter((b) => !b.status || b.status === "approved")
          .map((b) => [b.suburb || b.city, b.state].filter(Boolean).join(", "))
          .filter(Boolean),
      ),
    );

    return {
      id: org.id,
      name: org.name,
      abn: org.abn,
      billingEmail: org.billing_email ?? null,
      phone: org.phone ?? null,
      locations,
    };
  });
}

/**
 * Fetch complete sharing history for a specific lead.
 */
export async function getLeadSharingHistory(
  leadId: string,
): Promise<LeadShareHistoryRecord[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("lead_shares")
    .select(
      `
      id,
      lead_id,
      source_organization_id,
      recipient_organization_id,
      shared_by_user_id,
      shared_at,
      status,
      notes,
      recipient:organizations!lead_shares_recipient_organization_id_fkey(id, name, billing_email, phone),
      admin_profile:profiles!lead_shares_shared_by_user_id_fkey(id, full_name, email)
    `,
    )
    .eq("lead_id", leadId)
    .order("shared_at", { ascending: false });

  if (error || !data) {
    if (error && !error.message.includes("lead_shares")) {
      console.error("[Lead Sharing] Failed to load sharing history:", error.message);
    }
    return [];
  }

  return data.map((row) => {
    const recipient = row.recipient as unknown as {
      id: string;
      name: string;
      billing_email?: string | null;
      phone?: string | null;
    } | null;
    const adminProfile = row.admin_profile as unknown as {
      id: string;
      full_name?: string | null;
      email?: string | null;
    } | null;

    const contactParts = [recipient?.billing_email, recipient?.phone].filter(Boolean);

    return {
      id: row.id,
      leadId: row.lead_id,
      sourceOrganizationId: row.source_organization_id ?? null,
      recipientOrganizationId: row.recipient_organization_id,
      vendorName: recipient?.name ?? "Unknown Vendor",
      vendorContact: contactParts.join(" · ") || "Not provided",
      sharedByUserId: row.shared_by_user_id,
      sharedByName:
        adminProfile?.full_name?.trim() ||
        adminProfile?.email?.trim() ||
        "Platform Admin",
      sharedAt: row.shared_at,
      status: row.status as LeadShareHistoryRecord["status"],
      notes: row.notes ?? null,
    };
  });
}

/**
 * Core server-side admin operation to share an existing lead with one or more
 * additional approved vendors.
 *
 * Guarantees:
 * - Original lead record (vendor_id, status, timestamps, customer data) is NEVER modified.
 * - Never creates duplicate customer enquiries.
 * - Rejects ineligible (non-approved / suspended) organizations.
 * - Prevents duplicate active sharing records for the same (lead_id, recipient_organization_id).
 * - Records audit trail in `lead_shares`, `lead_events`, and `audit_logs`.
 * - Notifies selected recipient vendors via existing `notifications` + vendor email alert ONLY (never emails customer).
 */
export async function shareLeadWithVendorsCore(params: {
  leadId: string;
  recipientOrganizationIds: string[];
  adminUserId: string;
  adminEmail?: string | null;
  notes?: string;
}): Promise<ShareLeadResult> {
  const { leadId, adminUserId, adminEmail, notes } = params;
  const uniqueRecipientIds = Array.from(
    new Set(params.recipientOrganizationIds.map((id) => id.trim()).filter(Boolean)),
  );

  if (uniqueRecipientIds.length === 0) {
    throw new Error("Please select at least one recipient vendor.");
  }

  const supabase = createAdminClient();

  // 1. Load existing lead (read-only; we NEVER mutate leads.vendor_id or leads.status)
  const { data: lead, error: leadErr } = await supabase
    .from("leads")
    .select(
      `
      id,
      vendor_id,
      vehicle_id,
      customer_name,
      pickup_city,
      start_date,
      end_date,
      status,
      vehicles(title)
    `,
    )
    .eq("id", leadId)
    .maybeSingle();

  if (leadErr || !lead) {
    throw new Error("Lead not found.");
  }

  // 2. Verify recipient vendors exist and are approved (eligible)
  const { data: orgs, error: orgsErr } = await supabase
    .from("organizations")
    .select("id, name, status, billing_email")
    .in("id", uniqueRecipientIds);

  if (orgsErr) {
    throw new Error(`Failed to verify recipient vendors: ${orgsErr.message}`);
  }

  const orgMap = new Map(
    (orgs ?? []).map((o) => [
      o.id,
      o as { id: string; name: string; status: string; billing_email: string | null },
    ]),
  );

  // 3. Check existing active shares to prevent duplicate shares
  const { data: existingShares, error: existingSharesErr } = await supabase
    .from("lead_shares")
    .select("recipient_organization_id, status")
    .eq("lead_id", leadId)
    .neq("status", "revoked");

  if (
    existingSharesErr &&
    (existingSharesErr.code === "42P01" ||
      existingSharesErr.code === "PGRST205" ||
      existingSharesErr.message.includes("lead_shares"))
  ) {
    throw new Error(
      "Lead sharing requires the public.lead_shares database table, which is not yet present in the current database schema.",
    );
  }

  const alreadySharedIds = new Set(
    (existingShares ?? []).map((s) => s.recipient_organization_id),
  );

  const shared: ShareLeadResult["shared"] = [];
  const skippedDuplicates: string[] = [];
  const skippedIneligible: string[] = [];
  let skippedPrimary = false;

  const vehicleTitle =
    (lead.vehicles as unknown as { title?: string } | null)?.title ||
    `Car Hire in ${lead.pickup_city}`;
  const trimmedNotes = notes?.trim() || null;

  for (const recipientOrgId of uniqueRecipientIds) {
    if (lead.vendor_id && recipientOrgId === lead.vendor_id) {
      skippedPrimary = true;
      continue;
    }

    const org = orgMap.get(recipientOrgId);
    if (!org || org.status !== "approved") {
      skippedIneligible.push(recipientOrgId);
      continue;
    }

    if (alreadySharedIds.has(recipientOrgId)) {
      skippedDuplicates.push(org.name);
      continue;
    }

    const sharedAt = new Date().toISOString();

    // 4a. Insert into lead_shares audit table
    const { data: shareRow, error: shareErr } = await supabase
      .from("lead_shares")
      .insert({
        lead_id: leadId,
        source_organization_id: lead.vendor_id ?? null,
        recipient_organization_id: recipientOrgId,
        shared_by_user_id: adminUserId,
        shared_at: sharedAt,
        status: "shared",
        notes: trimmedNotes,
        metadata: {
          shared_by_email: adminEmail ?? null,
          pickup_city: lead.pickup_city,
          original_vendor_id: lead.vendor_id ?? null,
        },
      })
      .select("id")
      .single();

    if (shareErr) {
      // Unique index violation (23505) => duplicate active share prevented at DB level
      if (shareErr.code === "23505") {
        skippedDuplicates.push(org.name);
        continue;
      }
      if (
        shareErr.code === "42P01" ||
        shareErr.code === "PGRST205" ||
        shareErr.message.includes("lead_shares")
      ) {
        throw new Error(
          "Lead sharing requires the public.lead_shares database table, which is not yet present in the current database schema.",
        );
      }
      throw new Error(`Failed to share lead with ${org.name}: ${shareErr.message}`);
    }

    // 4b. Upsert into lead_vendor_assignments for seamless vendor dashboard & chat access
    const { error: assignErr } = await supabase
      .from("lead_vendor_assignments")
      .upsert(
        {
          lead_id: leadId,
          organization_id: recipientOrgId,
          status: "new",
          assignment_source: "admin_share",
        },
        { onConflict: "lead_id,organization_id" },
      );

    if (assignErr) {
      // Fallback if assignment_source column is not yet present in an older DB
      await supabase
        .from("lead_vendor_assignments")
        .upsert(
          {
            lead_id: leadId,
            organization_id: recipientOrgId,
            status: "new",
          },
          { onConflict: "lead_id,organization_id" },
        );
    }

    shared.push({
      shareId: shareRow.id,
      organizationId: recipientOrgId,
      vendorName: org.name,
    });

    // 4c. Dashboard notification for recipient vendor (never notifies customer)
    const dateRange =
      lead.start_date && lead.end_date ? ` (${lead.start_date} to ${lead.end_date})` : "";
    await supabase
      .from("notifications")
      .insert({
        organization_id: recipientOrgId,
        title: "Shared Lead Opportunity",
        message: `Admin shared a rental enquiry from ${lead.customer_name} for ${lead.pickup_city}${dateRange}.`,
        type: "info",
        link: `/vendor/leads/${leadId}`,
      })
      .then(({ error: notifErr }) => {
        if (notifErr) {
          console.warn("[Lead Sharing] Vendor notification insert failed:", notifErr.message);
        }
      });

    // 4d. Existing vendor email notification (never sends customer-facing email)
    if (org.billing_email) {
      await sendLeadAlert({
        to: org.billing_email,
        vehicleTitle: `${vehicleTitle} (Shared Lead)`,
        customerName: lead.customer_name,
      }).catch((err) => {
        console.warn("[Lead Sharing] Vendor email notification failed:", err);
      });
    }
  }

  // 5. Record audit trail in lead_events and audit_logs
  if (shared.length > 0) {
    await Promise.allSettled([
      supabase.from("lead_events").insert({
        lead_id: leadId,
        actor_user_id: adminUserId,
        event_type: "shared_with_vendor",
        metadata: {
          recipient_organization_ids: shared.map((s) => s.organizationId),
          recipient_names: shared.map((s) => s.vendorName),
          notes: trimmedNotes,
        },
      }),
      supabase.from("audit_logs").insert({
        actor_user_id: adminUserId,
        action: "lead_shared_by_admin",
        resource_type: "lead",
        resource_id: leadId,
        metadata: {
          source_organization_id: lead.vendor_id ?? null,
          shared_recipients: shared.map((s) => ({
            share_id: s.shareId,
            organization_id: s.organizationId,
            vendor_name: s.vendorName,
          })),
          notes: trimmedNotes,
        },
      }),
    ]);
  }

  return {
    leadId,
    shared,
    skippedDuplicates,
    skippedPrimary,
    skippedIneligible,
  };
}
