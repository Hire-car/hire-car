import Link from "next/link";
import { requireAdminRole } from "@/lib/security/auth";
import { Badge } from "@/components/ui/badge";
import { AdminReviewsTable } from "./reviews-table";
import { loadAdminReviewsData } from "./load-reviews";
import { Star, CheckCircle2, Clock, Sparkles, AlertTriangle } from "lucide-react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "Review Management",
};

interface AdminReviewsPageProps {
  searchParams: Promise<{ status?: string; page?: string }>;
}

const ADMIN_REVIEW_ROLES = ["support", "moderator", "admin", "owner", "super_admin"];

export default async function AdminReviewsPage({ searchParams }: AdminReviewsPageProps) {
  await requireAdminRole(ADMIN_REVIEW_ROLES);
  const params = await searchParams;

  const statusFilter = params.status || "all";
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const pageSize = 50;

  const {
    tableData,
    vendorOptions,
    vehicleOptions,
    counts,
    publishedCount,
    pendingCount,
    avgPublishedRating,
    recentCount,
    warningMessage,
  } = await loadAdminReviewsData({
    statusFilter,
    page,
    pageSize,
  });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-foreground">Review Management</h1>
        <p className="mt-2 text-muted-foreground">
          Add, edit, publish, unpublish, soft-delete, and restore genuine customer reviews. Every action is recorded in the admin audit trail.
        </p>
      </section>

      {warningMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{warningMessage}</span>
        </div>
      )}

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Published Reviews
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground" data-testid="kpi-published-count">
            {publishedCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Visible publicly across marketplace</p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Pending Review
            </span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground" data-testid="kpi-pending-count">
            {pendingCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Awaiting moderation decision</p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Average Published Rating
            </span>
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground" data-testid="kpi-average-rating">
            {avgPublishedRating !== null ? `${avgPublishedRating.toFixed(1)} / 5` : "—"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Calculated from active published rows</p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Added Last 7 Days
            </span>
            <Sparkles className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground" data-testid="kpi-recent-count">
            {recentCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">New customer &amp; admin entries</p>
        </div>
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border">
        {[
          { key: "all", label: "All Active", count: counts.all },
          { key: "approved", label: "Published", count: counts.approved },
          { key: "pending", label: "Pending", count: counts.pending },
          { key: "rejected", label: "Rejected", count: counts.rejected },
          { key: "deleted", label: "Deleted", count: counts.deleted },
        ].map((tab) => (
          <Link
            key={tab.key}
            href={`/admin/reviews?status=${tab.key}`}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              statusFilter === tab.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            <Badge
              variant={statusFilter === tab.key ? "default" : "outline"}
              className="ml-2"
            >
              {tab.count}
            </Badge>
          </Link>
        ))}
      </div>

      {/* Interactive Table + CRUD Modals */}
      <AdminReviewsTable
        data={tableData}
        statusFilter={statusFilter}
        vendors={vendorOptions}
        vehicles={vehicleOptions}
      />

      {/* Server Pagination Controls */}
      <div className="flex justify-between items-center py-4 text-sm text-muted-foreground">
        <div>Showing page {page}</div>
        <div className="flex gap-2">
          {page > 1 && (
            <Link
              href={`/admin/reviews?status=${statusFilter}&page=${page - 1}`}
              className="px-4 py-2 border rounded hover:bg-accent transition-colors"
            >
              Previous
            </Link>
          )}
          {tableData.length === pageSize && (
            <Link
              href={`/admin/reviews?status=${statusFilter}&page=${page + 1}`}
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
