import { requireAdmin } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { AdminLeadsTable } from "./leads-table";
import { WhatsAppLeadsTable } from "./whatsapp-leads-table";
import {
  getEligibleVendorsForSharing,
  getAllLeadSharingHistory,
} from "@/lib/leads/lead-sharing";

export const metadata = {
  title: "Leads Overview",
};

export default async function AdminLeadsPage() {
  await requireAdmin();
  const supabase = createAdminClient();

  // Fetch form/enquiry leads, WhatsApp leads, eligible vendors, and recent share history in parallel
  const richLeadsPromise = supabase
    .from("leads")
    .select(
      `
      id, vendor_id, vehicle_id, customer_name, customer_email, customer_phone, phone_verified,
      pickup_city, start_date, end_date, message, status, created_at,
      snapshot_price_per_day_aud, snapshot_offer_price_aud,
      organizations(id, name),
      vehicles(id, title),
      lead_vendor_assignments(organization_id, assignment_source, status, organizations(name))
    `,
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .limit(200);

  const [
    richLeadsRes,
    { data: waLeads, count: totalWaLeads, error: waError },
    eligibleVendors,
    initialSharesByLeadId,
  ] = await Promise.all([
    richLeadsPromise,
    supabase
      .from("whatsapp_leads")
      .select(
        "id, sender_phone, sender_name, message_body, message_type, reply_variant, notified_status, created_at",
        { count: "exact" },
      )
      .order("created_at", { ascending: false })
      .limit(100),
    getEligibleVendorsForSharing(),
    getAllLeadSharingHistory(500),
  ]);

  let leads = richLeadsRes.data as Array<Record<string, unknown>> | null;
  let totalLeads = richLeadsRes.count;
  const error = richLeadsRes.error;

  if (error) {
    console.error("Failed to fetch full leads join, falling back to base query:", error.message);
    const fallbackRes = await supabase
      .from("leads")
      .select(
        `
        id, vendor_id, vehicle_id, customer_name, customer_email, customer_phone,
        pickup_city, start_date, end_date, message, status, created_at,
        organizations(id, name),
        vehicles(id, title)
      `,
        { count: "exact" },
      )
      .order("created_at", { ascending: false })
      .limit(200);
    leads = (fallbackRes.data as Array<Record<string, unknown>> | null) ?? [];
    totalLeads = fallbackRes.count ?? leads.length;
    if (fallbackRes.error) {
      console.error("Failed to fetch leads:", fallbackRes.error.message);
    }
  }

  if (waError) {
    console.error("Failed to fetch WhatsApp leads:", waError.message);
  }

  const tableData = (leads ?? []).map((lead) => {
    const vehicleTitle = (lead.vehicles as unknown as { title?: string } | null)?.title;
    const rawAssignments = Array.isArray(lead.lead_vendor_assignments)
      ? (lead.lead_vendor_assignments as Array<{
          organization_id?: string;
          assignment_source?: string;
          status?: string;
          organizations?: { name?: string } | null;
        }>)
      : [];

    const assignedVendors = rawAssignments.map((a) => ({
      organizationId: String(a.organization_id ?? ""),
      vendorName: a.organizations?.name ?? "Vendor",
      assignmentSource: a.assignment_source ?? "primary",
      status: a.status ?? "new",
    }));

    const hasVehicle = Boolean(lead.vehicle_id || vehicleTitle);

    return {
      id: String(lead.id),
      vendor_id: (lead.vendor_id as string | null) ?? null,
      customer_name: (lead.customer_name as string | null) ?? "Anonymous",
      customer_email: (lead.customer_email as string | null) ?? "",
      customer_phone: (lead.customer_phone as string | null) ?? "",
      phone_verified: Boolean(lead.phone_verified),
      pickup_city: (lead.pickup_city as string | null) ?? "",
      return_location: null as string | null,
      start_date: (lead.start_date as string | null) ?? null,
      end_date: (lead.end_date as string | null) ?? null,
      message: (lead.message as string | null) ?? null,
      lead_type: hasVehicle ? "enquiry" : "general",
      lead_source: hasVehicle ? "Vehicle Enquiry" : "General Location Lead",
      status: (lead.status as string | null) ?? "new",
      vendor_name: (lead.organizations as unknown as { name?: string } | null)?.name ?? "Unknown",
      vehicle_title: vehicleTitle ?? "N/A",
      snapshot_price_per_day_aud:
        typeof lead.snapshot_price_per_day_aud === "number" ? lead.snapshot_price_per_day_aud : null,
      snapshot_offer_price_aud:
        typeof lead.snapshot_offer_price_aud === "number" ? lead.snapshot_offer_price_aud : null,
      assigned_vendors: assignedVendors,
      created_at: String(lead.created_at),
    };
  });

  const waTableData = (waLeads ?? []).map((lead) => ({
    id: lead.id,
    sender_name: lead.sender_name ?? "Unknown",
    sender_phone: lead.sender_phone,
    message_preview: lead.message_body
      ? lead.message_body.length > 80
        ? lead.message_body.slice(0, 80) + "…"
        : lead.message_body
      : "",
    reply_variant: lead.reply_variant as "in_hours" | "away",
    notified_status: lead.notified_status ?? "pending",
    created_at: lead.created_at,
  }));

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-foreground">Leads</h1>
          <span className="text-sm font-medium text-muted-foreground bg-muted px-3 py-1 rounded-full">
            {totalLeads ?? tableData.length} total
          </span>
        </div>
        <p className="mt-2 text-muted-foreground">
          Review lead delivery health, share enquiries with additional eligible vendors, and audit sharing history.
        </p>
      </section>

      <AdminLeadsTable
        data={tableData}
        eligibleVendors={eligibleVendors}
        initialSharesByLeadId={initialSharesByLeadId}
      />

      {/* WhatsApp Leads Section */}
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 text-emerald-600"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
            </svg>
            <h2 className="text-lg font-semibold text-foreground">WhatsApp Leads</h2>
          </div>
          <span className="text-sm font-medium text-muted-foreground bg-muted px-3 py-1 rounded-full">
            {totalWaLeads ?? waTableData.length} total
          </span>
        </div>
        <p className="text-sm text-muted-foreground mb-4">
          Inbound messages received via WhatsApp Business.
        </p>
        <WhatsAppLeadsTable data={waTableData} />
      </section>
    </div>
  );
}
