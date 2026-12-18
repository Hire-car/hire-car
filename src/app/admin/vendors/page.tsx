import Link from "next/link";
import { requireAdminRole, userIsOwnerOrSuperAdmin } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import { Badge } from "@/components/ui/badge";
import { resolveCanonicalVendorIdentity } from "@/lib/admin/vendor-identity";
import { fetchAdminVendorsPageData } from "@/lib/admin/vendors-query";
import { AdminVendorsTable } from "./vendors-table";
import { moderateVendor } from "../actions";

export const metadata = {
  title: "Vendor Moderation",
};

interface AdminVendorsPageProps {
  searchParams: Promise<{ status?: string; page?: string; q?: string }>;
}

const getCachedVendorsPageData = safeUnstableCache(
  async (statusFilter: string, page: number, pageSize: number, searchQuery: string) => {
    const supabase = createAdminClient();
    return fetchAdminVendorsPageData({
      supabase,
      statusFilter,
      page,
      pageSize,
      searchQuery,
    });
  },
  ["admin-vendors-page-v2"],
  { revalidate: 60, tags: ["admin-vendors", "vendors"] },
);

function buildVendorsHref(params: { status: string; page?: number; q?: string }): string {
  const sp = new URLSearchParams();
  sp.set("status", params.status);
  if (params.page && params.page > 1) {
    sp.set("page", String(params.page));
  }
  if (params.q && params.q.trim()) {
    sp.set("q", params.q.trim());
  }
  return `/admin/vendors?${sp.toString()}`;
}

export default async function AdminVendorsPage({ searchParams }: AdminVendorsPageProps) {
  const user = await requireAdminRole(["moderator", "super_admin"]);
  const [params, isSuperAdmin] = await Promise.all([
    searchParams,
    userIsOwnerOrSuperAdmin(user),
  ]);

  const statusFilter = params.status || "pending";
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const searchQuery = (params.q ?? "").trim();
  const pageSize = 20;

  const { vendors, filteredTotal, counts } = await getCachedVendorsPageData(
    statusFilter,
    page,
    pageSize,
    searchQuery,
  );

  // Transform vendors for the DataTable using the shared canonical vendor identity helper
  const tableData = vendors.map((vendor) => {
    const branchesRaw = (vendor.branches as unknown as Array<{ count?: number; id?: string }>) ?? [];
    const branchCount =
      branchesRaw.length > 0 && typeof branchesRaw[0]?.count === "number"
        ? branchesRaw[0].count
        : branchesRaw.length;
    const members =
      (vendor.organization_members as unknown as {
        user_id: string;
        profiles: { full_name: string };
      }[]) ?? [];
    const owner = members[0]?.profiles?.full_name ?? "Unknown";
    const identity = resolveCanonicalVendorIdentity(vendor);

    return {
      id: vendor.id,
      name: identity.vendorName,
      slug: vendor.slug,
      abn: vendor.abn,
      billing_email: vendor.billing_email ?? "",
      phone: vendor.phone ?? "",
      owner,
      branchCount,
      status: identity.vendorStatus === "unknown" ? (vendor.status as string) : identity.vendorStatus,
      created_at: vendor.created_at,
      suspended_at: vendor.suspended_at as string | null,
    };
  });

  const activeTabTotal = searchQuery
    ? filteredTotal
    : (counts[statusFilter as keyof typeof counts] ?? filteredTotal);
  const totalPages = Math.max(1, Math.ceil(activeTabTotal / pageSize));
  const rangeStart = tableData.length > 0 ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = (page - 1) * pageSize + tableData.length;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-foreground">Vendor Moderation</h1>
        <p className="mt-2 text-muted-foreground">
          Approve, reject, suspend, and manage vendor organizations. All actions are logged to the audit trail.
        </p>
      </section>

      {/* Status Tabs */}
      <div className="flex gap-2 border-b border-border overflow-x-auto whitespace-nowrap no-scrollbar pb-px">
        {[
          { key: "pending", label: "Pending", count: counts.pending },
          { key: "approved", label: "Approved", count: counts.approved },
          { key: "suspended", label: "Suspended", count: counts.suspended },
          { key: "rejected", label: "Rejected", count: counts.rejected },
        ].map((tab) => (
          <Link
            key={tab.key}
            href={buildVendorsHref({ status: tab.key, q: searchQuery })}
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

      {/* Vendors Table */}
      <AdminVendorsTable
        data={tableData}
        statusFilter={statusFilter}
        initialSearch={searchQuery}
        moderateVendor={moderateVendor}
        canManageListings={isSuperAdmin}
      />

      {/* Pagination Controls */}
      <div className="flex justify-between items-center py-4 text-sm text-muted-foreground">
        <div>
          {activeTabTotal > 0
            ? `Showing ${rangeStart}–${rangeEnd} of ${activeTabTotal}${searchQuery ? " matching" : ""} ${statusFilter} vendors (Page ${page} of ${totalPages})`
            : `Showing 0 of 0${searchQuery ? " matching" : ""} ${statusFilter} vendors (Page 1 of 1)`}
        </div>
        <div className="flex gap-2">
          {page > 1 && (
            <Link
              href={buildVendorsHref({ status: statusFilter, page: page - 1, q: searchQuery })}
              className="px-4 py-2 border rounded hover:bg-accent transition-colors"
            >
              Previous
            </Link>
          )}
          {page < totalPages && (
            <Link
              href={buildVendorsHref({ status: statusFilter, page: page + 1, q: searchQuery })}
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
