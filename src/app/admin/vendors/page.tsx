import Link from "next/link";
import { requireAdminRole } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { Badge } from "@/components/ui/badge";
import { AdminVendorsTable, type PlanOption, type VendorRow } from "./vendors-table";
import { CreateVendorBranchModal } from "./create-vendor-modal";
import { moderateVendor } from "../actions";

export const metadata = {
  title: "Vendor & Branch Management",
};

interface AdminVendorsPageProps {
  searchParams: Promise<{ status?: string; page?: string; email?: string }>;
}

export default async function AdminVendorsPage({ searchParams }: AdminVendorsPageProps) {
  await requireAdminRole(["moderator", "super_admin"]);
  const params = await searchParams;
  const supabase = createAdminClient();

  const statusFilter = params.status || "all";
  const emailQuery = params.email?.trim() || "";
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const pageSize = 20;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Build vendor query (supports filtering by status AND searching by email)
  let vendorsQuery = supabase
    .from("organizations")
    .select(
      `
      id, name, slug, abn, billing_email, website, phone, address, status, created_at, suspended_at,
      branches(id, name, city, state, status),
      organization_members(user_id, profiles(full_name, email)),
      subscriptions(plan_code, status)
    `,
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (statusFilter !== "all") {
    vendorsQuery = vendorsQuery.eq("status", statusFilter);
  }
  if (emailQuery) {
    vendorsQuery = vendorsQuery.ilike("billing_email", `%${emailQuery}%`);
  }

  const [
    vendorsRes,
    plansRes,
    branchSubsRes,
    pendingRes,
    approvedRes,
    suspendedRes,
    rejectedRes,
  ] = await Promise.all([
    vendorsQuery,
    supabase
      .from("plans")
      .select("code, name, vehicle_limit")
      .order("vehicle_limit", { ascending: true, nullsFirst: false }),
    supabase
      .from("branch_subscriptions")
      .select("branch_id, plan_code, status, payment_source")
      .eq("status", "active"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "approved"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "suspended"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "rejected"),
  ]);

  if (vendorsRes.error) {
    throw new Error(`Failed to fetch vendors: ${vendorsRes.error.message}`);
  }

  const plans: PlanOption[] = (plansRes.data ?? []).map((p) => ({
    code: p.code,
    name: p.name,
    vehicleLimit: p.vehicle_limit ?? null,
  }));

  const branchPlanMap = new Map<string, string>();
  const branchPaymentSourceMap = new Map<string, string>();
  if (!branchSubsRes.error && branchSubsRes.data) {
    for (const bs of branchSubsRes.data) {
      branchPlanMap.set(bs.branch_id, bs.plan_code);
      if ("payment_source" in bs && typeof bs.payment_source === "string") {
        branchPaymentSourceMap.set(bs.branch_id, bs.payment_source);
      }
    }
  } else if (branchSubsRes.error) {
    // Graceful fallback if payment_source column is not yet present
    const legacyBranchSubs = await supabase
      .from("branch_subscriptions")
      .select("branch_id, plan_code, status")
      .eq("status", "active");
    for (const bs of legacyBranchSubs.data ?? []) {
      branchPlanMap.set(bs.branch_id, bs.plan_code);
    }
  }

  // Count active vehicles per branch for visible vendors
  const visibleVendors = vendorsRes.data ?? [];
  const allBranchIds = visibleVendors.flatMap((v) =>
    ((v.branches as unknown as Array<{ id: string }>) ?? []).map((b) => b.id),
  );

  const vehicleCountByBranch = new Map<string, number>();
  if (allBranchIds.length > 0) {
    const { data: branchVehicles } = await supabase
      .from("vehicles")
      .select("branch_id, status")
      .in("branch_id", allBranchIds)
      .in("status", ["approved", "pending"]);

    for (const v of branchVehicles ?? []) {
      vehicleCountByBranch.set(
        v.branch_id,
        (vehicleCountByBranch.get(v.branch_id) ?? 0) + 1,
      );
    }
  }

  const counts = {
    all:
      (pendingRes.count ?? 0) +
      (approvedRes.count ?? 0) +
      (suspendedRes.count ?? 0) +
      (rejectedRes.count ?? 0),
    pending: pendingRes.count ?? 0,
    approved: approvedRes.count ?? 0,
    suspended: suspendedRes.count ?? 0,
    rejected: rejectedRes.count ?? 0,
  };

  const tableData: VendorRow[] = visibleVendors.map((vendor) => {
    const rawBranches =
      (vendor.branches as unknown as Array<{
        id: string;
        name: string;
        city: string;
        state: string;
        status: string;
      }>) ?? [];
    const members =
      (vendor.organization_members as unknown as Array<{
        user_id: string;
        profiles: { full_name?: string | null; email?: string | null } | null;
      }>) ?? [];
    const orgSubs =
      (vendor.subscriptions as unknown as Array<{
        plan_code: string;
        status: string;
      }>) ?? [];

    const activeOrgPlan =
      orgSubs.find((s) => s.status === "active")?.plan_code ??
      orgSubs[0]?.plan_code ??
      null;
    const owner = members[0]?.profiles?.full_name ?? "Unknown";
    const ownerEmail = members[0]?.profiles?.email ?? "";
    const email = vendor.billing_email || ownerEmail || "";

    return {
      id: vendor.id,
      name: vendor.name,
      slug: vendor.slug,
      abn: vendor.abn,
      billing_email: email,
      phone: vendor.phone ?? "",
      owner,
      branchCount: rawBranches.length,
      status: vendor.status as string,
      created_at: vendor.created_at,
      suspended_at: vendor.suspended_at as string | null,
      branches: rawBranches.map((b) => ({
        id: b.id,
        name: b.name,
        city: b.city,
        state: b.state,
        status: b.status,
        planCode: branchPlanMap.get(b.id) ?? activeOrgPlan,
        paymentSource: branchPaymentSourceMap.get(b.id) ?? null,
        activeVehicleCount: vehicleCountByBranch.get(b.id) ?? 0,
      })),
    };
  });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Vendor &amp; Branch Management</h1>
          <p className="mt-2 text-muted-foreground">
            Create vendors with their first branch, manage branch lifecycle statuses, and dynamically assign manual or subscription plans. All actions are recorded in the admin audit log.
          </p>
        </div>
        <CreateVendorBranchModal plans={plans} />
      </section>

      {/* Status Tabs */}
      <div className="flex gap-2 border-b border-border overflow-x-auto whitespace-nowrap no-scrollbar pb-px">
        {[
          { key: "all", label: "All Vendors", count: counts.all },
          { key: "pending", label: "Pending", count: counts.pending },
          { key: "approved", label: "Approved", count: counts.approved },
          { key: "suspended", label: "Suspended", count: counts.suspended },
          { key: "rejected", label: "Rejected", count: counts.rejected },
        ].map((tab) => (
          <Link
            key={tab.key}
            href={`/admin/vendors?status=${tab.key}${emailQuery ? `&email=${encodeURIComponent(emailQuery)}` : ""}`}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors shrink-0 flex items-center ${
              statusFilter === tab.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <Badge
                variant={statusFilter === tab.key ? "default" : "outline"}
                className="ml-2"
              >
                {tab.count}
              </Badge>
            )}
          </Link>
        ))}
      </div>

      {/* Vendors & Branch Lifecycle Table */}
      <AdminVendorsTable
        data={tableData}
        plans={plans}
        statusFilter={statusFilter}
        initialEmailQuery={emailQuery}
        moderateVendor={moderateVendor}
      />

      {/* Pagination Controls */}
      <div className="flex justify-between items-center py-4 text-sm text-muted-foreground">
        <div>Showing page {page}</div>
        <div className="flex gap-2">
          {page > 1 && (
            <Link
              href={`/admin/vendors?status=${statusFilter}&page=${page - 1}${emailQuery ? `&email=${encodeURIComponent(emailQuery)}` : ""}`}
              className="px-4 py-2 border rounded hover:bg-accent transition-colors"
            >
              Previous
            </Link>
          )}
          {tableData.length === pageSize && (
            <Link
              href={`/admin/vendors?status=${statusFilter}&page=${page + 1}${emailQuery ? `&email=${encodeURIComponent(emailQuery)}` : ""}`}
              className="px-4 py-2 border rounded hover:bg-accent transition-colors"
            >
              Next
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
