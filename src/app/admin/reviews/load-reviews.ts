import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminReviewRow, VendorOption, VehicleOption } from "./reviews-table";

export interface AdminReviewsLoadResult {
  tableData: AdminReviewRow[];
  vendorOptions: VendorOption[];
  vehicleOptions: VehicleOption[];
  counts: {
    all: number;
    approved: number;
    pending: number;
    rejected: number;
    deleted: number;
  };
  publishedCount: number;
  pendingCount: number;
  rejectedCount: number;
  deletedCount: number;
  avgPublishedRating: number | null;
  recentCount: number;
  warningMessage: string | null;
}

type PostgrestLikeError = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
} | null | undefined;

type RawReviewRecord = {
  id: string;
  customer_name?: string | null;
  reviewer_avatar_url?: string | null;
  rating?: number | null;
  body?: string | null;
  status?: string | null;
  created_at?: string | null;
  reviewed_at?: string | null;
  review_source?: string | null;
  booking_reference?: string | null;
  is_verified?: boolean | null;
  created_by_admin_id?: string | null;
  updated_by_admin_id?: string | null;
  updated_at?: string | null;
  is_deleted?: boolean | null;
  deleted_at?: string | null;
  moderation_note?: string | null;
  organization_id?: string | null;
  vehicle_id?: string | null;
  lead_id?: string | null;
};

type RawStatRow = {
  id: string;
  rating?: number | null;
  status?: string | null;
  is_deleted?: boolean | null;
  created_at?: string | null;
};

const FULL_REVIEW_COLUMNS = [
  "id",
  "customer_name",
  "reviewer_avatar_url",
  "rating",
  "body",
  "status",
  "created_at",
  "reviewed_at",
  "review_source",
  "booking_reference",
  "is_verified",
  "created_by_admin_id",
  "updated_by_admin_id",
  "updated_at",
  "is_deleted",
  "deleted_at",
  "moderation_note",
  "organization_id",
  "vehicle_id",
  "lead_id",
].join(", ");

const CORE_REVIEW_COLUMNS =
  "id, customer_name, rating, body, status, created_at, organization_id, vehicle_id, lead_id";

const MINIMAL_REVIEW_COLUMNS =
  "id, customer_name, rating, body, status, created_at, organization_id";

function isSchemaOrRelationshipError(error: PostgrestLikeError): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "42P01" ||
    code === "22P02" ||
    code === "PGRST200" ||
    code === "PGRST201" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache") ||
    msg.includes("could not find") ||
    msg.includes("invalid input value for enum")
  );
}

function isRangeNotSatisfiableError(error: PostgrestLikeError): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST103" ||
    (error.message ?? "").toLowerCase().includes("range not satisfiable")
  );
}

/**
 * Loads admin review management data using the service-role Supabase client
 * (bypassing RLS) without fragile PostgREST embedded relationship joins.
 * Falls back gracefully across schema versions and returns an empty state
 * instead of crashing when 0 reviews exist or schema cache lags behind a migration.
 */
export async function loadAdminReviewsData(options: {
  statusFilter: string;
  page: number;
  pageSize?: number;
  supabase?: ReturnType<typeof createAdminClient>;
}): Promise<AdminReviewsLoadResult> {
  const supabase = options.supabase ?? createAdminClient();
  const statusFilter = options.statusFilter || "all";
  const page = Math.max(1, options.page || 1);
  const pageSize = options.pageSize ?? 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const buildReviewQuery = (columns: string, supportsIsDeleted: boolean) => {
    let q = supabase
      .from("reviews")
      .select(columns)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (statusFilter === "deleted") {
      if (supportsIsDeleted) {
        q = q.eq("is_deleted", true);
      } else {
        q = q.eq("status", "deleted");
      }
    } else if (
      statusFilter === "approved" ||
      statusFilter === "pending" ||
      statusFilter === "rejected"
    ) {
      q = q.eq("status", statusFilter);
      if (supportsIsDeleted) {
        q = q.or("is_deleted.is.null,is_deleted.eq.false");
      }
    } else if (supportsIsDeleted) {
      // "all" tab shows all active (non-deleted) reviews
      q = q.or("is_deleted.is.null,is_deleted.eq.false");
    }

    return q;
  };

  const [reviewsPrimaryRes, statsPrimaryRes, vendorsRes, vehiclesRes] = await Promise.all([
    buildReviewQuery(FULL_REVIEW_COLUMNS, true),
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

  let reviews: RawReviewRecord[] = (reviewsPrimaryRes.data ?? []) as unknown as RawReviewRecord[];
  let reviewsError: PostgrestLikeError = reviewsPrimaryRes.error;
  let warningMessage: string | null = null;

  // Tier 2 fallback: core columns without extended management columns / is_deleted
  if (reviewsError && isSchemaOrRelationshipError(reviewsError)) {
    console.warn("[admin/reviews] Primary reviews query fell back to core columns:", reviewsError);
    const coreRes = await buildReviewQuery(CORE_REVIEW_COLUMNS, false);
    reviews = (coreRes.data ?? []) as unknown as RawReviewRecord[];
    reviewsError = coreRes.error;
  }

  // Tier 3 fallback: minimal columns if lead_id or vehicle_id is unavailable
  if (reviewsError && isSchemaOrRelationshipError(reviewsError)) {
    console.warn("[admin/reviews] Core reviews query fell back to minimal columns:", reviewsError);
    const minimalRes = await buildReviewQuery(MINIMAL_REVIEW_COLUMNS, false);
    reviews = (minimalRes.data ?? []) as unknown as RawReviewRecord[];
    reviewsError = minimalRes.error;
  }

  // Tier 4: empty table / out-of-range page is a normal empty state, never a crash
  if (reviewsError && isRangeNotSatisfiableError(reviewsError)) {
    reviews = [];
    reviewsError = null;
  }

  // Tier 5: degrade gracefully with a logged diagnostic instead of hard-crashing to error.tsx
  if (reviewsError) {
    console.error("[admin/reviews] Unable to fetch reviews:", reviewsError);
    reviews = [];
    warningMessage =
      "Some review records could not be loaded right now. Please refresh or check database logs.";
  }

  // Stats query with legacy fallback if is_deleted is absent
  let statRows: RawStatRow[] = (statsPrimaryRes.data ?? []) as unknown as RawStatRow[];
  if (statsPrimaryRes.error) {
    if (isSchemaOrRelationshipError(statsPrimaryRes.error)) {
      const legacyStats = await supabase
        .from("reviews")
        .select("id, rating, status, created_at");
      statRows = (legacyStats.data ?? []) as unknown as RawStatRow[];
    } else {
      console.error("[admin/reviews] Stats query error:", statsPrimaryRes.error);
      statRows = reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        status: r.status,
        is_deleted: r.is_deleted,
        created_at: r.created_at,
      }));
    }
  }

  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let publishedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let deletedCount = 0;
  let publishedRatingSum = 0;
  let recentCount = 0;

  for (const row of statRows) {
    const isDel = row.is_deleted === true || row.status === "deleted";
    if (isDel) {
      deletedCount += 1;
      continue;
    }
    const createdMs = row.created_at ? new Date(row.created_at).getTime() : 0;
    if (createdMs >= sevenDaysAgo) {
      recentCount += 1;
    }
    if (row.status === "approved") {
      publishedCount += 1;
      publishedRatingSum += Number(row.rating ?? 0);
    } else if (row.status === "pending") {
      pendingCount += 1;
    } else if (row.status === "rejected") {
      rejectedCount += 1;
    }
  }

  const avgPublishedRating =
    publishedCount > 0 ? Math.round((publishedRatingSum / publishedCount) * 10) / 10 : null;

  // Build lookup maps for vendors & vehicles without relying on PostgREST embedded joins
  const vendorOptions: VendorOption[] = (vendorsRes.data ?? []).map((v) => ({
    id: v.id,
    name: v.name ?? "Unknown",
    slug: v.slug ?? "",
  }));
  const vehicleOptions: VehicleOption[] = (vehiclesRes.data ?? []).map((v) => ({
    id: v.id,
    title: v.title ?? "Vehicle",
    organizationId: v.organization_id ?? "",
  }));

  const orgMap = new Map<string, { name: string; slug: string }>();
  for (const v of vendorOptions) {
    orgMap.set(v.id, { name: v.name, slug: v.slug });
  }
  const vehicleMap = new Map<string, { title: string }>();
  for (const v of vehicleOptions) {
    vehicleMap.set(v.id, { title: v.title });
  }

  const missingOrgIds = Array.from(
    new Set(
      reviews
        .map((r) => r.organization_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0 && !orgMap.has(id)),
    ),
  );
  const missingVehicleIds = Array.from(
    new Set(
      reviews
        .map((r) => r.vehicle_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0 && !vehicleMap.has(id)),
    ),
  );
  const adminIds = Array.from(
    new Set(
      reviews
        .map((r) => r.created_by_admin_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [extraOrgsRes, extraVehiclesRes, profilesRes] = await Promise.all([
    missingOrgIds.length > 0
      ? supabase.from("organizations").select("id, name, slug").in("id", missingOrgIds)
      : Promise.resolve({ data: null, error: null }),
    missingVehicleIds.length > 0
      ? supabase.from("vehicles").select("id, title").in("id", missingVehicleIds)
      : Promise.resolve({ data: null, error: null }),
    adminIds.length > 0
      ? supabase.from("profiles").select("id, full_name, email").in("id", adminIds)
      : Promise.resolve({ data: null, error: null }),
  ]);

  for (const org of extraOrgsRes.data ?? []) {
    orgMap.set(org.id, { name: org.name ?? "Unknown", slug: org.slug ?? "" });
  }
  for (const veh of extraVehiclesRes.data ?? []) {
    vehicleMap.set(veh.id, { title: veh.title ?? "Vehicle" });
  }

  const adminNames = new Map<string, string>();
  for (const p of profilesRes.data ?? []) {
    adminNames.set(p.id, p.full_name || p.email || "Admin");
  }

  const fallbackIso = new Date().toISOString();
  const tableData: AdminReviewRow[] = reviews.map((review) => {
    const orgId = review.organization_id ?? "";
    const org = (orgId ? orgMap.get(orgId) : undefined) ?? { name: "Unknown", slug: "" };
    const vehicle = review.vehicle_id ? vehicleMap.get(review.vehicle_id) : undefined;
    const isDeleted = Boolean(review.is_deleted === true || review.status === "deleted");
    const createdAt = review.created_at || fallbackIso;

    return {
      id: review.id,
      customer_name: review.customer_name?.trim() || "Anonymous",
      reviewer_avatar_url: review.reviewer_avatar_url ?? null,
      rating: Number(review.rating ?? 5),
      body: review.body ?? "",
      status: isDeleted ? "deleted" : (review.status || "pending"),
      organization_id: orgId,
      vendor_name: org.name,
      vendor_slug: org.slug,
      vehicle_id: review.vehicle_id ?? null,
      vehicle_title: vehicle?.title ?? "General Vendor Review",
      review_date: review.reviewed_at || createdAt,
      created_at: createdAt,
      review_source: review.review_source || (review.lead_id ? "booking_enquiry" : "customer_web"),
      booking_reference: review.booking_reference ?? null,
      is_verified: Boolean(review.is_verified || review.lead_id),
      created_by_label: review.created_by_admin_id
        ? adminNames.get(review.created_by_admin_id) || "Admin"
        : "Customer",
      is_deleted: isDeleted,
      moderation_note: review.moderation_note ?? null,
    };
  });

  return {
    tableData,
    vendorOptions,
    vehicleOptions,
    counts: {
      all: publishedCount + pendingCount + rejectedCount,
      approved: publishedCount,
      pending: pendingCount,
      rejected: rejectedCount,
      deleted: deletedCount,
    },
    publishedCount,
    pendingCount,
    rejectedCount,
    deletedCount,
    avgPublishedRating,
    recentCount,
    warningMessage,
  };
}
