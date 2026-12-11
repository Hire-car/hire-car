import { createAdminClient } from "@/lib/supabase/admin";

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

export interface VendorSharedLeadInfo {
  leadId: string;
  organizationId: string;
  status: string;
  sharedAt: string;
  shareId?: string;
}

const AUDIT_SHARE_ACTION = "lead_shared_with_vendor";

function isMissingLeadSharesTableError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message?.includes("lead_shares"))
  );
}

function mapAssignmentStatusToShareStatus(
  status?: string | null,
): LeadShareHistoryRecord["status"] {
  switch (status) {
    case "viewed":
      return "viewed";
    case "contacted":
      return "contacted";
    case "converted":
      return "converted";
    case "closed":
      return "closed";
    case "revoked":
      return "revoked";
    default:
      return "shared";
  }
}

/**
 * Reconstructs admin lead sharing history from existing schema tables
 * (`public.audit_logs` + `public.lead_vendor_assignments` + `public.organizations` + `public.profiles`)
 * when the optional `public.lead_shares` table is not present.
 */
async function loadAuditBackedShareHistory(options: {
  leadId?: string;
  limit?: number;
}): Promise<LeadShareHistoryRecord[]> {
  const supabase = createAdminClient();
  let query = supabase
    .from("audit_logs")
    .select("id, actor_user_id, resource_id, metadata, created_at")
    .eq("action", AUDIT_SHARE_ACTION)
    .eq("resource_type", "lead")
    .order("created_at", { ascending: false });

  if (options.leadId) {
    query = query.eq("resource_id", options.leadId);
  }
  if (options.limit) {
    query = query.limit(options.limit);
  }

  const { data: logs, error } = await query;
  if (error || !logs || logs.length === 0) {
    if (error) {
      console.error("[Lead Sharing] Failed to read audit-backed sharing history:", error.message);
    }
    return [];
  }

  const leadIds = Array.from(
    new Set(logs.map((l) => l.resource_id).filter((id): id is string => Boolean(id))),
  );
  const recipientOrgIds = Array.from(
    new Set(
      logs
        .map((l) => {
          const meta = l.metadata as Record<string, unknown> | null;
          return typeof meta?.recipient_organization_id === "string"
            ? meta.recipient_organization_id
            : null;
        })
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const adminUserIds = Array.from(
    new Set(logs.map((l) => l.actor_user_id).filter((id): id is string => Boolean(id))),
  );

  const [orgsRes, profilesRes, assignmentsRes] = await Promise.all([
    recipientOrgIds.length > 0
      ? supabase
          .from("organizations")
          .select("id, name, billing_email, phone")
          .in("id", recipientOrgIds)
      : Promise.resolve({ data: [] }),
    adminUserIds.length > 0
      ? supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", adminUserIds)
      : Promise.resolve({ data: [] }),
    leadIds.length > 0
      ? supabase
          .from("lead_vendor_assignments")
          .select("lead_id, organization_id, status, assigned_at")
          .in("lead_id", leadIds)
      : Promise.resolve({ data: [] }),
  ]);

  const orgMap = new Map(
    (orgsRes.data ?? []).map((o) => [
      o.id,
      o as { id: string; name: string; billing_email?: string | null; phone?: string | null },
    ]),
  );
  const profileMap = new Map(
    (profilesRes.data ?? []).map((p) => [
      p.id,
      p as { id: string; full_name?: string | null; email?: string | null },
    ]),
  );
  const assignmentMap = new Map(
    (assignmentsRes.data ?? []).map((a) => [
      `${a.lead_id}:${a.organization_id}`,
      a as { lead_id: string; organization_id: string; status: string; assigned_at: string },
    ]),
  );

  const seen = new Set<string>();
  const records: LeadShareHistoryRecord[] = [];

  for (const log of logs) {
    if (!log.resource_id) continue;
    const meta = (log.metadata as Record<string, unknown> | null) ?? {};
    const recipientOrgId =
      typeof meta.recipient_organization_id === "string"
        ? meta.recipient_organization_id
        : null;
    if (!recipientOrgId) continue;

    const dedupeKey = `${log.resource_id}:${recipientOrgId}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const org = orgMap.get(recipientOrgId);
    const adminProfile = log.actor_user_id ? profileMap.get(log.actor_user_id) : undefined;
    const assignment = assignmentMap.get(dedupeKey);

    const contactParts = [org?.billing_email, org?.phone].filter(Boolean);
    const fallbackContact =
      typeof meta.vendor_contact === "string" && meta.vendor_contact.trim()
        ? meta.vendor_contact.trim()
        : "Not provided";
    const fallbackVendorName =
      typeof meta.vendor_name === "string" && meta.vendor_name.trim()
        ? meta.vendor_name.trim()
        : "Unknown Vendor";
    const fallbackAdminEmail =
      typeof meta.shared_by_email === "string" && meta.shared_by_email.trim()
        ? meta.shared_by_email.trim()
        : null;

    records.push({
      id: log.id,
      leadId: log.resource_id,
      sourceOrganizationId:
        typeof meta.source_organization_id === "string" ? meta.source_organization_id : null,
      recipientOrganizationId: recipientOrgId,
      vendorName: org?.name ?? fallbackVendorName,
      vendorContact: contactParts.join(" · ") || fallbackContact,
      sharedByUserId: log.actor_user_id ?? "",
      sharedByName:
        adminProfile?.full_name?.trim() ||
        adminProfile?.email?.trim() ||
        fallbackAdminEmail ||
        "Platform Admin",
      sharedAt: assignment?.assigned_at || log.created_at,
      status: mapAssignmentStatusToShareStatus(assignment?.status),
      notes: typeof meta.notes === "string" ? meta.notes : null,
    });
  }

  return records;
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
 * Uses `public.lead_shares` when available, and seamlessly falls back to existing
 * `public.audit_logs` + `public.lead_vendor_assignments` when `public.lead_shares` is absent.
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

  if (isMissingLeadSharesTableError(error)) {
    return loadAuditBackedShareHistory({ leadId });
  }

  if (error || !data) {
    if (error) {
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
 * Batch-loads recent sharing history grouped by leadId for the Admin Leads overview table.
 */
export async function getAllLeadSharingHistory(
  limit = 500,
): Promise<Record<string, LeadShareHistoryRecord[]>> {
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
    .order("shared_at", { ascending: false })
    .limit(limit);

  const grouped: Record<string, LeadShareHistoryRecord[]> = {};

  if (isMissingLeadSharesTableError(error)) {
    const records = await loadAuditBackedShareHistory({ limit });
    for (const record of records) {
      if (!grouped[record.leadId]) {
        grouped[record.leadId] = [];
      }
      grouped[record.leadId].push(record);
    }
    return grouped;
  }

  if (error || !data) {
    if (error) {
      console.error("[Lead Sharing] Failed to fetch lead shares:", error.message);
    }
    return grouped;
  }

  for (const row of data) {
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
    const record: LeadShareHistoryRecord = {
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

    if (!grouped[row.lead_id]) {
      grouped[row.lead_id] = [];
    }
    grouped[row.lead_id].push(record);
  }

  return grouped;
}

/**
 * Server-side helper returning ONLY the admin-shared leads belonging to the given vendor
 * organization(s). Never exposes other vendors' shares, admin notes, or unrelated leads.
 */
export async function getAdminSharedLeadsForOrganizations(
  organizationIds: string[],
  leadIdFilter?: string,
): Promise<Map<string, VendorSharedLeadInfo>> {
  const result = new Map<string, VendorSharedLeadInfo>();
  if (organizationIds.length === 0) return result;

  const supabase = createAdminClient();
  let sharesQuery = supabase
    .from("lead_shares")
    .select("id, lead_id, recipient_organization_id, status, shared_at")
    .in("recipient_organization_id", organizationIds)
    .neq("status", "revoked");

  if (leadIdFilter) {
    sharesQuery = sharesQuery.eq("lead_id", leadIdFilter);
  }

  const { data: shareRows, error } = await sharesQuery;

  if (!error && shareRows) {
    for (const s of shareRows) {
      result.set(s.lead_id, {
        leadId: s.lead_id,
        organizationId: s.recipient_organization_id,
        status: s.status,
        sharedAt: s.shared_at,
        shareId: s.id,
      });
    }
    return result;
  }

  if (!isMissingLeadSharesTableError(error)) {
    return result;
  }

  // Existing-schema fallback: identify admin-shared leads strictly for these orgs
  // by intersecting `lead_vendor_assignments` (RLS-enforced recipient access) with
  // admin share records in `audit_logs`.
  let assignQuery = supabase
    .from("lead_vendor_assignments")
    .select("lead_id, organization_id, status, assigned_at")
    .in("organization_id", organizationIds);
  if (leadIdFilter) {
    assignQuery = assignQuery.eq("lead_id", leadIdFilter);
  }

  const { data: assignments } = await assignQuery;
  if (!assignments || assignments.length === 0) return result;

  const candidateLeadIds = Array.from(new Set(assignments.map((a) => a.lead_id)));
  const orgIdSet = new Set(organizationIds);

  const { data: logs } = await supabase
    .from("audit_logs")
    .select("resource_id, metadata, created_at")
    .eq("action", AUDIT_SHARE_ACTION)
    .eq("resource_type", "lead")
    .in("resource_id", candidateLeadIds);

  if (!logs || logs.length === 0) return result;

  const assignByKey = new Map(
    assignments.map((a) => [`${a.lead_id}:${a.organization_id}`, a]),
  );

  for (const log of logs) {
    if (!log.resource_id) continue;
    const meta = (log.metadata as Record<string, unknown> | null) ?? {};
    const recipientOrgId =
      typeof meta.recipient_organization_id === "string"
        ? meta.recipient_organization_id
        : null;
    if (!recipientOrgId || !orgIdSet.has(recipientOrgId)) continue;

    const assignment = assignByKey.get(`${log.resource_id}:${recipientOrgId}`);
    if (!assignment) continue;

    result.set(log.resource_id, {
      leadId: log.resource_id,
      organizationId: recipientOrgId,
      status: mapAssignmentStatusToShareStatus(assignment.status),
      sharedAt: assignment.assigned_at || log.created_at,
    });
  }

  return result;
}

/**
 * Core server-side admin operation to share an existing lead with one or more
 * additional approved vendors.
 *
 * Supports BOTH:
 * 1. Dedicated `public.lead_shares` table when present.
 * 2. Existing production/local schema (`public.lead_vendor_assignments` with DB-enforced
 *    `UNIQUE (lead_id, organization_id)` + existing RLS on `public.leads`/`public.messages`,
 *    paired with admin-only `public.audit_logs` for complete sharing history & audit trail).
 *
 * Guarantees:
 * - Original lead record (`vendor_id`, `status`, timestamps, customer data) is NEVER modified.
 * - Never creates duplicate customer enquiries.
 * - Rejects ineligible (non-approved / suspended) organizations.
 * - Prevents duplicate shares for the same `(lead_id, recipient_organization_id)`.
 * - Never leaks other recipient vendors' names/IDs into vendor-readable `lead_events`.
 * - Notifies selected recipient vendors via existing `notifications` + vendor email alert ONLY
 *   (never sends customer-facing emails).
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
    .select("id, name, status, billing_email, phone")
    .in("id", uniqueRecipientIds);

  if (orgsErr) {
    throw new Error(`Failed to verify recipient vendors: ${orgsErr.message}`);
  }

  const orgMap = new Map(
    (orgs ?? []).map((o) => [
      o.id,
      o as {
        id: string;
        name: string;
        status: string;
        billing_email: string | null;
        phone?: string | null;
      },
    ]),
  );

  // 3. Check existing active shares to prevent duplicate shares
  //    Automatically uses `lead_shares` when present, or `lead_vendor_assignments` on existing schema.
  const { data: existingShares, error: existingSharesErr } = await supabase
    .from("lead_shares")
    .select("recipient_organization_id, status")
    .eq("lead_id", leadId)
    .neq("status", "revoked");

  const useExistingSchemaFallback = isMissingLeadSharesTableError(existingSharesErr);

  if (existingSharesErr && !useExistingSchemaFallback) {
    throw new Error(`Failed to check existing shares: ${existingSharesErr.message}`);
  }

  const alreadySharedIds = new Set<string>();
  if (useExistingSchemaFallback) {
    const { data: existingAssignments, error: existingAssignErr } = await supabase
      .from("lead_vendor_assignments")
      .select("organization_id")
      .eq("lead_id", leadId);

    if (existingAssignErr) {
      throw new Error(`Failed to check existing lead assignments: ${existingAssignErr.message}`);
    }
    for (const a of existingAssignments ?? []) {
      alreadySharedIds.add(a.organization_id);
    }
  } else {
    for (const s of existingShares ?? []) {
      alreadySharedIds.add(s.recipient_organization_id);
    }
  }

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
    const vendorContact =
      [org.billing_email, org.phone].filter(Boolean).join(" · ") || "Not provided";
    let shareId: string;

    if (useExistingSchemaFallback) {
      // 4a (Existing Schema). Insert into lead_vendor_assignments (DB UNIQUE(lead_id, organization_id))
      const { data: assignRow, error: assignInsertErr } = await supabase
        .from("lead_vendor_assignments")
        .insert({
          lead_id: leadId,
          organization_id: recipientOrgId,
          status: "new",
          assigned_at: sharedAt,
        })
        .select("id")
        .single();

      if (assignInsertErr) {
        if (assignInsertErr.code === "23505") {
          skippedDuplicates.push(org.name);
          continue;
        }
        throw new Error(`Failed to share lead with ${org.name}: ${assignInsertErr.message}`);
      }

      // 4b (Existing Schema). Persist per-recipient admin-only sharing history in audit_logs
      const { data: auditRow, error: auditErr } = await supabase
        .from("audit_logs")
        .insert({
          actor_user_id: adminUserId,
          action: AUDIT_SHARE_ACTION,
          resource_type: "lead",
          resource_id: leadId,
          metadata: {
            assignment_id: assignRow.id,
            source_organization_id: lead.vendor_id ?? null,
            recipient_organization_id: recipientOrgId,
            vendor_name: org.name,
            vendor_contact: vendorContact,
            shared_by_email: adminEmail ?? null,
            pickup_city: lead.pickup_city,
            notes: trimmedNotes,
          },
        })
        .select("id")
        .single();

      if (auditErr) {
        console.warn("[Lead Sharing] Audit log insert warning:", auditErr.message);
      }

      shareId = auditRow?.id ?? assignRow.id;
    } else {
      // 4a (Dedicated Table). Insert into lead_shares audit table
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
        throw new Error(`Failed to share lead with ${org.name}: ${shareErr.message}`);
      }

      shareId = shareRow.id;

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
        // Fallback if assignment_source column is not yet present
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
    }

    alreadySharedIds.add(recipientOrgId);
    shared.push({
      shareId,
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
      const { sendLeadAlert } = await import("@/lib/email/ses");
      await sendLeadAlert({
        to: org.billing_email,
        vehicleTitle: `${vehicleTitle} (Shared Lead)`,
        customerName: lead.customer_name,
      }).catch((err) => {
        console.warn("[Lead Sharing] Vendor email notification failed:", err);
      });
    }
  }

  // 5. Record summary audit trail without leaking recipient vendor identities into
  //    vendor-readable `lead_events` (RLS allows primary vendor to read `lead_events`).
  if (shared.length > 0) {
    const summaryTasks: PromiseLike<unknown>[] = [
      supabase.from("lead_events").insert({
        lead_id: leadId,
        actor_user_id: adminUserId,
        event_type: "shared_with_vendor",
        metadata: {
          recipient_count: shared.length,
        },
      }),
    ];

    if (!useExistingSchemaFallback) {
      summaryTasks.push(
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
      );
    }

    await Promise.allSettled(summaryTasks);
  }

  return {
    leadId,
    shared,
    skippedDuplicates,
    skippedPrimary,
    skippedIneligible,
  };
}
