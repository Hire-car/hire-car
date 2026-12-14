import Link from "next/link";
import { requireAdminRole, userIsOwnerOrSuperAdmin } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import { AdminBranchesTable } from "./branches-table";

export const metadata = {
  title: "Branches Overview",
};

export const dynamic = "force-dynamic";

interface AdminBranchesPageProps {
  searchParams?: Promise<{ status?: string }>;
}

const VALID_BRANCH_FILTERS = new Set([
  "all",
  "approved",
  "pending",
  "suspended",
  "rejected",
  "deleted",
]);

const getCachedBranchesPageData = safeUnstableCache(
  async (statusFilter: string) => {
    const supabase = createAdminClient();

    let branchesQuery = supabase
      .from("branches")
      .select(
        `
        id, name, city, state, phone, status, created_at,
        organizations(id, name)
      `,
      )
      .order("created_at", { ascending: false })
      .limit(200);

    if (statusFilter === "all") {
      branchesQuery = branchesQuery.in("status", ["approved", "pending", "suspended", "rejected"]);
    } else {
      branchesQuery = branchesQuery.eq("status", statusFilter);
    }

    const [branchesRes, approvedRes, pendingRes, suspendedRes, rejectedRes] = await Promise.all([
      branchesQuery,
      supabase.from("branches").select("id", { count: "exact", head: true }).eq("status", "approved"),
      supabase.from("branches").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("branches").select("id", { count: "exact", head: true }).eq("status", "suspended"),
      supabase.from("branches").select("id", { count: "exact", head: true }).eq("status", "rejected"),
    ]);

    if (branchesRes.error) {
      throw new Error(`Failed to fetch branches: ${branchesRes.error.message}`);
    }

    const counts = {
      approved: approvedRes.count ?? 0,
      pending: pendingRes.count ?? 0,
      suspended: suspendedRes.count ?? 0,
      rejected: rejectedRes.count ?? 0,
      total:
        (approvedRes.count ?? 0) +
        (pendingRes.count ?? 0) +
        (suspendedRes.count ?? 0) +
        (rejectedRes.count ?? 0),
    };

    return {
      branches: branchesRes.data ?? [],
      counts,
    };
  },
  ["admin-branches-page-v1"],
  { revalidate: 60, tags: ["admin-branches", "branches"] },
);

export default async function AdminBranchesPage({ searchParams }: AdminBranchesPageProps) {
  const user = await requireAdminRole(["moderator", "finance", "super_admin"]);
  const [params, isSuperAdmin] = await Promise.all([
    searchParams ? searchParams : Promise.resolve<{ status?: string }>({}),
    userIsOwnerOrSuperAdmin(user),
  ]);
  const rawStatus = params?.status?.trim().toLowerCase() || "all";
  const statusFilter = VALID_BRANCH_FILTERS.has(rawStatus) ? rawStatus : "all";

  const { branches, counts } = await getCachedBranchesPageData(statusFilter);

  const tableData = branches.map((branch) => {
    const orgRaw = branch.organizations as unknown as
      | { name?: string | null }
      | Array<{ name?: string | null }>
      | null;
    const orgName = Array.isArray(orgRaw) ? orgRaw[0]?.name : orgRaw?.name;

    return {
      id: branch.id,
      name: branch.name,
      city: branch.city ?? "",
      state: branch.state ?? "",
      phone: branch.phone ?? "",
      status: branch.status ?? "pending",
      vendor_name: orgName ?? "Unknown",
      created_at: branch.created_at,
    };
  });

  const summaryCards = [
    {
      key: "all",
      label: "Total",
      count: counts.total,
      accent: "border-border bg-card text-foreground",
    },
    {
      key: "approved",
      label: `Approved: ${counts.approved}`,
      count: counts.approved,
      accent: "border-emerald-200 bg-emerald-50/60 text-emerald-800",
    },
    {
      key: "pending",
      label: `Pending: ${counts.pending}`,
      count: counts.pending,
      accent: "border-amber-200 bg-amber-50/60 text-amber-800",
    },
    {
      key: "suspended",
      label: `Suspended: ${counts.suspended}`,
      count: counts.suspended,
      accent: "border-red-200 bg-red-50/60 text-red-800",
    },
    {
      key: "rejected",
      label: `Rejected: ${counts.rejected}`,
      count: counts.rejected,
      accent: "border-rose-200 bg-rose-50/60 text-rose-800",
    },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-foreground">Branches</h1>
        <p className="mt-2 text-muted-foreground">
          Review branch status, service cities, contact numbers, and pickup locations. Click any status badge below to filter branches.
        </p>
      </section>

      {/* Dynamic Branch Status Filter Badges */}
      <div
        data-testid="branch-status-summary-cards"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
      >
        {summaryCards.map((card) => (
          <Link
            key={card.key}
            href={`/admin/branches?status=${card.key}`}
            data-testid={`branch-filter-badge-${card.key}`}
            className={`rounded-xl border p-4 shadow-xs transition-all hover:shadow-md ${card.accent} ${
              statusFilter === card.key ? "ring-2 ring-primary/40" : ""
            }`}
          >
            <div className="text-xs font-semibold uppercase tracking-wider opacity-80">
              {card.label}
            </div>
            <div className="mt-1.5 text-2xl font-extrabold tabular-nums">
              {card.count}
            </div>
          </Link>
        ))}
      </div>

      <AdminBranchesTable
        data={tableData}
        statusFilter={statusFilter}
        canManageVehicles={isSuperAdmin}
      />
    </div>
  );
}
