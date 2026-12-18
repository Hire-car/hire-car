import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";

/**
 * Strictly public-safe review shape rendered in public carousels and vendor/location pages.
 * Never includes private emails, admin IDs, or internal moderation_note.
 */
export interface PublicReviewItem {
  id: string;
  customerName: string;
  reviewerAvatarUrl: string | null;
  rating: number;
  body: string;
  reviewDate: string;
  isVerified: boolean;
  vendorName: string;
  vendorSlug: string;
  vehicleTitle: string | null;
  vehicleSlug: string | null;
  locationCity: string | null;
}

export interface PublishedReviewsSummary {
  reviews: PublicReviewItem[];
  count: number;
  averageRating: number | null;
}

function isMissingReviewColumnError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(
      error.message?.includes("is_deleted") ||
        error.message?.includes("reviewer_avatar_url") ||
        error.message?.includes("reviewed_at") ||
        error.message?.includes("is_verified"),
    )
  );
}

type RawPublicReviewRow = {
  id: string;
  lead_id?: string | null;
  customer_name: string | null;
  reviewer_avatar_url?: string | null;
  rating: number;
  body: string | null;
  reviewed_at?: string | null;
  created_at: string;
  is_verified?: boolean | null;
  is_deleted?: boolean | null;
  organizations: {
    id: string;
    name: string;
    slug: string;
    status: string;
    branches?: { city: string | null; suburb?: string | null; status: string; is_deleted?: boolean | null }[] | null;
  } | null;
  vehicles?: {
    id: string;
    title: string;
    slug: string;
  } | null;
};

async function fetchPublishedReviewsRaw(options: {
  organizationId?: string;
  city?: string;
  limit?: number;
}): Promise<PublishedReviewsSummary> {
  const supabase = createAdminClient();
  const limit = options.limit ?? 18;

  const fullSelect = `
    id, lead_id, customer_name, reviewer_avatar_url, rating, body, reviewed_at, created_at, is_verified, is_deleted,
    organizations!inner(id, name, slug, status, branches(city, suburb, status, is_deleted)),
    vehicles(id, title, slug)
  `;

  const legacySelect = `
    id, lead_id, customer_name, rating, body, created_at,
    organizations!inner(id, name, slug, status, branches(city, status)),
    vehicles(id, title, slug)
  `;

  let query = supabase
    .from("reviews")
    .select(fullSelect)
    .eq("status", "approved")
    .neq("is_deleted", true)
    .eq("organizations.status", "approved")
    .order("reviewed_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(options.city ? Math.max(limit * 4, 60) : limit);

  if (options.organizationId) {
    query = query.eq("organization_id", options.organizationId);
  }

  let { data, error } = await query;

  if (isMissingReviewColumnError(error)) {
    let legacyQuery = supabase
      .from("reviews")
      .select(legacySelect)
      .eq("status", "approved")
      .eq("organizations.status", "approved")
      .order("created_at", { ascending: false })
      .limit(options.city ? Math.max(limit * 4, 60) : limit);

    if (options.organizationId) {
      legacyQuery = legacyQuery.eq("organization_id", options.organizationId);
    }

    const legacyRes = await legacyQuery;
    data = legacyRes.data as unknown as typeof data;
    error = legacyRes.error;
  }

  if (error || !data) {
    return { reviews: [], count: 0, averageRating: null };
  }

  const cityFilter = options.city?.trim().toLowerCase();
  const mapped: PublicReviewItem[] = [];

  for (const row of data as unknown as RawPublicReviewRow[]) {
    if (!row.body || !row.customer_name) continue;
    if (row.is_deleted === true) continue;
    const org = row.organizations;
    if (!org || org.status !== "approved") continue;

    const approvedBranches = (org.branches ?? []).filter(
      (b) => b.status === "approved" && b.is_deleted !== true,
    );

    if (cityFilter) {
      const matchesCity = approvedBranches.some(
        (b) =>
          (b.city || "").toLowerCase() === cityFilter ||
          (b.suburb || "").toLowerCase() === cityFilter,
      );
      if (!matchesCity) continue;
    }

    const primaryCity = approvedBranches.find((b) => b.city)?.city ?? null;
    const vehicle = row.vehicles ?? null;

    mapped.push({
      id: row.id,
      customerName: row.customer_name,
      reviewerAvatarUrl: row.reviewer_avatar_url ?? null,
      rating: row.rating,
      body: row.body,
      reviewDate: row.reviewed_at || row.created_at,
      // Truthful verification: only verified when backed by DB is_verified or lead_id
      isVerified: Boolean(row.is_verified || row.lead_id),
      vendorName: org.name,
      vendorSlug: org.slug,
      vehicleTitle: vehicle?.title ?? null,
      vehicleSlug: vehicle?.slug ?? null,
      locationCity: primaryCity,
    });
  }

  const totalCount = mapped.length;
  const averageRating =
    totalCount > 0
      ? Math.round((mapped.reduce((sum, item) => sum + item.rating, 0) / totalCount) * 10) / 10
      : null;

  return {
    reviews: mapped.slice(0, limit),
    count: totalCount,
    averageRating,
  };
}

export const getPublishedReviews = safeUnstableCache(
  fetchPublishedReviewsRaw,
  ["published-reviews-v1"],
  { revalidate: 1800, tags: ["reviews", "testimonials", "vendors"] },
);
