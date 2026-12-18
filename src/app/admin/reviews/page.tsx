import Link from "next/link";
import { requireAdminRole } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { Badge } from "@/components/ui/badge";
import { AdminReviewsTable, type AdminReviewRow, type VendorOption, type VehicleOption } from "./reviews-table";
import { Star, CheckCircle2, Clock, Sparkles } from "lucide-react";

export const metadata = {
  title: "Review Management",
};

interface AdminReviewsPageProps {
  searchParams: Promise<{ status?: string; page?: string }>;
}

const ADMIN_REVIEW_ROLES = ["support", "moderator", "admin", "owner", "super_admin"];

function computeSevenDaysAgoMs(): number {
  return Date.now() - 7 * 24 * 60 * 60 * 1000;
}

export default async function AdminReviewsPage({ searchParams }: AdminReviewsPageProps) {
  await requireAdminRole(ADMIN_REVIEW_ROLES);
  const params = await searchParams;
  const supabase = createAdminClient();

  const statusFilter = params.status || "all";
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const pageSize = 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Fetch all reviews metadata for accurate KPI summary cards + vendor/vehicle options in parallel
  const fullSelect = `
    id, customer_name, reviewer_avatar_url, rating, body, status, created_at, reviewed_at,
    review_source, booking_reference, is_verified, created_by_admin_id, updated_by_admin_id,
    updated_at, is_deleted, deleted_at, moderation_note, organization_id, vehicle_id, lead_id,
    organizations(id, name, slug),
    vehicles(id, title, slug)
  `;

  const legacySelect = `
    id, customer_name, rating, body, status, created_at,
    organization_id, vehicle_id, lead_id,
    organizations(id, name, slug),
    vehicles(id, title, slug)
  `;

  let reviewQuery = supabase
    .from("reviews")
    .select(fullSelect)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (statusFilter === "deleted") {
    reviewQuery = reviewQuery.eq("is_deleted", true);
  } else if (statusFilter === "approved" || statusFilter === "pending" || statusFilter === "rejected") {
    reviewQuery = reviewQuery.eq("status", statusFilter).neq("is_deleted", true);
  }

  const [reviewsRes, allStatsRes, vendorsRes, vehiclesRes] = await Promise.all([
    reviewQuery,
    supabase.from("reviews").select("id, rating, status, is_deleted, created_at"),
    supabase
      .from("organizations")
      .select("id, name, slug")
      .eq("status", "approved")
      .order("name", { ascending: true })
      .limit(500),
    supabase
      .from("vehicles")
      .select("id, title, organization_id")
      .eq("status", "approved")
      .order("title", { ascending: true })
      .limit(1000),
  ]);

  let reviews = reviewsRes.data as unknown[] | null;
  let reviewsError = reviewsRes.error;

  if (
    reviewsError &&
    (reviewsError.code === "42703" || reviewsError.code === "PGRST204")
  ) {
    let legacyQuery = supabase
      .from("reviews")
      .select(legacySelect)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (statusFilter === "approved" || statusFilter === "pending" || statusFilter === "rejected") {
      legacyQuery = legacyQuery.eq("status", statusFilter);
    }

    const fallbackRes = await legacyQuery;
    reviews = fallbackRes.data as unknown[] | null;
    reviewsError = fallbackRes.error;
  }

  if (reviewsError) {
    throw new Error(`Failed to fetch reviews: ${reviewsError.message}`);
  }

  // Fallback for stats query if is_deleted missing
  let statRows = allStatsRes.data as
    | { id: string; rating: number; status: string; is_deleted?: boolean | null; created_at: string }[]
    | null;
  if (allStatsRes.error && (allStatsRes.error.code === "42703" || allStatsRes.error.code === "PGRST204")) {
    const legacyStats = await supabase.from("reviews").select("id, rating, status, created_at");
    statRows = (legacyStats.data ?? []) as typeof statRows;
  }

  const statsList = statRows ?? [];
  const sevenDaysAgo = computeSevenDaysAgoMs();

  let publishedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let deletedCount = 0;
  let publishedRatingSum = 0;
  let recentCount = 0;

  for (const row of statsList) {
    const isDel = row.is_deleted === true || row.status === "deleted";
    if (isDel) {
      deletedCount += 1;
      continue;
    }
    if (new Date(row.created_at).getTime() >= sevenDaysAgo) {
      recentCount += 1;
    }
    if (row.status === "approved") {
      publishedCount += 1;
      publishedRatingSum += row.rating;
    } else if (row.status === "pending") {
      pendingCount += 1;
    } else if (row.status === "rejected") {
      rejectedCount += 1;
    }
  }

  const avgPublishedRating =
    publishedCount > 0 ? Math.round((publishedRatingSum / publishedCount) * 10) / 10 : null;

  // Resolve admin profile display labels for created_by_admin_id
  const adminIds = Array.from(
    new Set(
      (reviews ?? [])
        .map((r) => (r as { created_by_admin_id?: string | null }).created_by_admin_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const adminNames = new Map<string, string>();
  if (adminIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", adminIds);
    for (const p of profiles ?? []) {
      adminNames.set(p.id, p.full_name || p.email || "Admin");
    }
  }

  const tableData: AdminReviewRow[] = (reviews ?? []).map((raw) => {
    const review = raw as {
      id: string;
      customer_name: string;
      reviewer_avatar_url?: string | null;
      rating: number;
      body: string;
      status: string;
      created_at: string;
      reviewed_at?: string | null;
      review_source?: string | null;
      booking_reference?: string | null;
      is_verified?: boolean | null;
      created_by_admin_id?: string | null;
      is_deleted?: boolean | null;
      moderation_note?: string | null;
      organization_id: string;
      vehicle_id?: string | null;
      lead_id?: string | null;
      organizations?: { id: string; name: string; slug: string } | null;
      vehicles?: { id: string; title: string; slug?: string } | null;
    };

    const org = review.organizations ?? { id: review.organization_id, name: "Unknown", slug: "" };
    const vehicle = review.vehicles ?? null;

    return {
      id: review.id,
      customer_name: review.customer_name,
      reviewer_avatar_url: review.reviewer_avatar_url ?? null,
      rating: review.rating,
      body: review.body,
      status: review.is_deleted ? "deleted" : (review.status as string),
      organization_id: review.organization_id,
      vendor_name: org.name,
      vendor_slug: org.slug,
      vehicle_id: review.vehicle_id ?? null,
      vehicle_title: vehicle?.title ?? "General Vendor Review",
      review_date: review.reviewed_at || review.created_at,
      created_at: review.created_at,
      review_source: review.review_source || (review.lead_id ? "booking_enquiry" : "customer_web"),
      booking_reference: review.booking_reference ?? null,
      is_verified: Boolean(review.is_verified || review.lead_id),
      created_by_label: review.created_by_admin_id
        ? adminNames.get(review.created_by_admin_id) || "Admin"
        : "Customer",
      is_deleted: Boolean(review.is_deleted || review.status === "deleted"),
      moderation_note: review.moderation_note ?? null,
    };
  });

  const vendorOptions: VendorOption[] = (vendorsRes.data ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
  }));

  const vehicleOptions: VehicleOption[] = (vehiclesRes.data ?? []).map((v) => ({
    id: v.id,
    title: v.title,
    organizationId: v.organization_id,
  }));

  const counts = {
    all: publishedCount + pendingCount + rejectedCount,
    approved: publishedCount,
    pending: pendingCount,
    rejected: rejectedCount,
    deleted: deletedCount,
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-foreground">Review Management</h1>
        <p className="mt-2 text-muted-foreground">
          Add, edit, publish, unpublish, soft-delete, and restore genuine customer reviews. Every action is recorded in the admin audit trail.
        </p>
      </section>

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
          <p className="mt-1 text-xs text-muted-foreground">New customer & admin entries</p>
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
