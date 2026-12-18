import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import type { Vehicle } from "@/lib/types";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";
import { computeSuperHost } from "@/lib/vehicle-badges";
import { getActiveSubscribedOrgIds } from "@/lib/billing/subscription-visibility";

export const FEATURED_VEHICLES_LIMIT = 8;

type RawVehicleRow = {
  id: string;
  slug: string;
  title: string;
  make: string;
  model: string;
  year: number;
  seats: number;
  fuel: string;
  transmission: string;
  category: string;
  price_per_day_aud: number;
  offer_price_aud?: number | null;
  weekly_rate_aud: number | null;
  monthly_rate_aud: number | null;
  daily_distance_limit_km: number | null;
  extra_distance_fee_aud: number | null;
  instant_book: boolean;
  free_delivery?: boolean | null;
  free_cancellation?: boolean | null;
  no_hidden_fees?: boolean | null;
  status?: string | null;
  is_deleted?: boolean | null;
  is_public?: boolean | null;
  organization_id?: string | null;
  created_at?: string | null;
  branches: {
    name: string;
    city: string;
    state: string;
    suburb?: string | null;
    status?: string | null;
    is_deleted?: boolean | null;
  };
  organizations: {
    name: string;
    slug: string;
    status?: string | null;
    logo_url: string | null;
    verified_at: string | null;
  };
  vehicle_images?: VehicleImageRecord[] | null;
  vehicle_features?: { feature: string }[] | null;
};

function passesTripleGate(row: RawVehicleRow | null | undefined): row is RawVehicleRow {
  if (!row || !row.id) return false;
  if (row.status && row.status !== "approved") return false;
  if (row.is_deleted === true) return false;
  if (row.is_public === false) return false;
  if (row.branches?.status && row.branches.status !== "approved") return false;
  if (row.branches?.is_deleted === true) return false;
  if (row.organizations?.status && row.organizations.status !== "approved") return false;
  return true;
}

function isSchemaColumnFallbackError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(
      error.message?.includes("suburb") ||
        error.message?.includes("offer_price_aud") ||
        error.message?.includes("is_deleted") ||
        error.message?.includes("is_public") ||
        error.message?.includes("no_hidden_fees") ||
        error.message?.includes("free_delivery") ||
        error.message?.includes("free_cancellation"),
    )
  );
}

function buildVehicleSelectClause(includeExtended: boolean): string {
  const branchCols = includeExtended
    ? "name, city, state, suburb, status, is_deleted"
    : "name, city, state, status";
  const vehicleCols = includeExtended
    ? `id, slug, title, make, model, year, seats, fuel, transmission, category,
       price_per_day_aud, offer_price_aud, weekly_rate_aud, monthly_rate_aud, daily_distance_limit_km,
       extra_distance_fee_aud, instant_book, free_delivery, free_cancellation, no_hidden_fees, status, is_deleted, is_public, organization_id, created_at`
    : `id, slug, title, make, model, year, seats, fuel, transmission, category,
       price_per_day_aud, weekly_rate_aud, monthly_rate_aud, daily_distance_limit_km,
       extra_distance_fee_aud, instant_book, status, organization_id, created_at`;

  return `
    ${vehicleCols},
    branches!inner(${branchCols}),
    organizations!inner(name, slug, status, logo_url, verified_at),
    vehicle_images(storage_path, approved, sort_order),
    vehicle_features(feature)
  `;
}

function mapRawVehicleToCard(
  row: RawVehicleRow,
  supabaseUrl: string,
  ratingInfo: Record<string, { avg: number; count: number }>,
): Vehicle {
  const verified = row.organizations.verified_at != null;
  const rating = ratingInfo[row.id];
  const avgRating = rating?.avg ?? null;
  const reviewCount = rating?.count ?? 0;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    make: row.make,
    model: row.model,
    year: row.year,
    seats: row.seats,
    fuel: row.fuel,
    transmission: row.transmission,
    category: row.category,
    pricePerDayAud: row.price_per_day_aud,
    offerPriceAud: row.offer_price_aud ?? null,
    weeklyRateAud: row.weekly_rate_aud,
    monthlyRateAud: row.monthly_rate_aud,
    dailyDistanceLimitKm: row.daily_distance_limit_km,
    extraDistanceFeeAud: row.extra_distance_fee_aud,
    instantBook: row.instant_book,
    city: row.branches.city,
    state: row.branches.state,
    suburb: row.branches.suburb ?? null,
    imageUrl: resolveVehicleImage(supabaseUrl, row.vehicle_images ?? [], row.category),
    imageCount: row.vehicle_images?.length || 1,
    vendorName: row.organizations.name,
    vendorSlug: row.organizations.slug,
    branchName: row.branches.name,
    verified,
    vendorLogoUrl: row.organizations.logo_url,
    avgRating,
    reviewCount,
    features: (row.vehicle_features ?? []).map((f) => f.feature),
    freeDelivery: row.free_delivery === true,
    freeCancellation: row.free_cancellation === true,
    noHiddenFees: row.no_hidden_fees === true,
    superHost: computeSuperHost({ verified, avgRating, reviewCount }),
    featuredParagraph: `Experience exceptional performance and comfort with this ${row.year} ${row.make} ${row.model}. Featuring an efficient ${row.fuel.toLowerCase()} engine, smooth ${row.transmission.toLowerCase()} transmission, seating for ${row.seats}, and modern amenities, it offers a high-quality rental experience in ${row.branches.city}.`,
  } satisfies Vehicle;
}

/**
 * Fetches homepage vehicles ordered as:
 *   1. Active `featured_placements` first
 *   2. Remaining triple-gated approved vehicles (by rating, then recency)
 * up to `limit` (default 8 so the 4-column desktop grid fills two complete rows).
 */
export async function fetchHomepageFeaturedVehicles(
  city?: string | null,
  limit = FEATURED_VEHICLES_LIMIT,
): Promise<Vehicle[]> {
  const supabase = createAdminClient();
  const now = new Date().toISOString();

  const runFeaturedQuery = (includeExtended: boolean) => {
    let q = supabase
      .from("featured_placements")
      .select(`id, city, vehicle_id, vehicles!inner(${buildVehicleSelectClause(includeExtended)})`)
      .lte("starts_at", now)
      .gte("ends_at", now)
      .eq("vehicles.status", "approved")
      .eq("vehicles.branches.status", "approved")
      .eq("vehicles.organizations.status", "approved");

    if (includeExtended) {
      q = q.eq("vehicles.is_deleted", false).eq("vehicles.branches.is_deleted", false);
    }

    if (city) {
      q = q.or(`city.is.null,city.ilike.${city}`);
    }
    return q.limit(limit);
  };

  let { data: featuredData, error: featuredError } = await runFeaturedQuery(true);
  if (isSchemaColumnFallbackError(featuredError)) {
    const fallbackRes = await runFeaturedQuery(false);
    featuredData = fallbackRes.data as typeof featuredData;
    featuredError = fallbackRes.error;
  }

  const featuredRows: RawVehicleRow[] = [];
  const seenIds = new Set<string>();
  if (!featuredError && Array.isArray(featuredData)) {
    for (const item of featuredData) {
      const v = (item as unknown as { vehicles?: RawVehicleRow | null }).vehicles;
      if (!passesTripleGate(v) || seenIds.has(v.id)) continue;
      seenIds.add(v.id);
      featuredRows.push(v);
      if (featuredRows.length >= limit) break;
    }
  }

  // Graceful backfill from approved triple-gated vehicles so 4-col rows stay balanced (4 + 4)
  let backfillCandidates: RawVehicleRow[] = [];
  if (featuredRows.length < limit) {
    const runBackfillQuery = (includeExtended: boolean) => {
      let q = supabase
        .from("vehicles")
        .select(buildVehicleSelectClause(includeExtended))
        .eq("status", "approved")
        .eq("branches.status", "approved")
        .eq("organizations.status", "approved");

      if (includeExtended) {
        q = q.eq("is_deleted", false).eq("branches.is_deleted", false);
      }
      if (city) {
        q = q.ilike("branches.city", city);
      }
      return q.order("created_at", { ascending: false }).limit(limit * 3);
    };

    let { data: backfillData, error: backfillError } = await runBackfillQuery(true);
    if (isSchemaColumnFallbackError(backfillError)) {
      const fallbackRes = await runBackfillQuery(false);
      backfillData = fallbackRes.data as typeof backfillData;
      backfillError = fallbackRes.error;
    }

    if (!backfillError && Array.isArray(backfillData)) {
      for (const raw of backfillData as unknown as RawVehicleRow[]) {
        if (!passesTripleGate(raw) || seenIds.has(raw.id)) continue;
        seenIds.add(raw.id);
        backfillCandidates.push(raw);
      }
    }
  }

  // Enforce strict subscription visibility: hide vehicles whose organization has no active unexpired subscription
  const candidateOrgIds = [...featuredRows, ...backfillCandidates]
    .map((v) => v.organization_id)
    .filter((id): id is string => Boolean(id));
  const activeOrgIds =
    candidateOrgIds.length > 0
      ? await getActiveSubscribedOrgIds(supabase, candidateOrgIds)
      : null;

  const liveFeaturedRows = activeOrgIds
    ? featuredRows.filter((v) => !v.organization_id || activeOrgIds.has(v.organization_id))
    : featuredRows;
  backfillCandidates = activeOrgIds
    ? backfillCandidates.filter((v) => !v.organization_id || activeOrgIds.has(v.organization_id))
    : backfillCandidates;

  const allCandidateRows = [...liveFeaturedRows, ...backfillCandidates];
  if (allCandidateRows.length === 0) {
    return [];
  }

  // Batch-load approved-review aggregates across both featured and backfill vehicles
  const ratingInfo: Record<string, { avg: number; count: number }> = {};
  const { data: reviews } = await supabase
    .from("reviews")
    .select("vehicle_id, rating")
    .in(
      "vehicle_id",
      allCandidateRows.map((v) => v.id),
    )
    .eq("status", "approved");

  const sums: Record<string, { total: number; count: number }> = {};
  for (const r of reviews ?? []) {
    if (!r.vehicle_id) continue;
    if (!sums[r.vehicle_id]) sums[r.vehicle_id] = { total: 0, count: 0 };
    sums[r.vehicle_id].total += r.rating;
    sums[r.vehicle_id].count += 1;
  }
  for (const [id, s] of Object.entries(sums)) {
    ratingInfo[id] = { avg: s.total / s.count, count: s.count };
  }

  // Sort backfill candidates by rating first, then review count, then recency
  if (backfillCandidates.length > 1) {
    backfillCandidates = [...backfillCandidates].sort((a, b) => {
      const ra = ratingInfo[a.id];
      const rb = ratingInfo[b.id];
      const avgDiff = (rb?.avg ?? 0) - (ra?.avg ?? 0);
      if (avgDiff !== 0) return avgDiff;
      const countDiff = (rb?.count ?? 0) - (ra?.count ?? 0);
      if (countDiff !== 0) return countDiff;
      return (b.created_at ?? "").localeCompare(a.created_at ?? "");
    });
  }

  const orderedRows = [
    ...liveFeaturedRows,
    ...backfillCandidates.slice(0, Math.max(0, limit - liveFeaturedRows.length)),
  ].slice(0, limit);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return orderedRows.map((row) => mapRawVehicleToCard(row, supabaseUrl, ratingInfo));
}

/**
 * Cached homepage featured-vehicles loader (`revalidate = 3600`, tags `featured` & `vehicles`).
 * Returns up to 8 vehicles (active featured placements first, then triple-gated approved backfill).
 */
export const getActiveFeaturedVehicles = safeUnstableCache(
  fetchHomepageFeaturedVehicles,
  ["featured-vehicles-v3"],
  { revalidate: 3600, tags: ["featured", "vehicles", "public"] },
);

export type HomeTestimonial = {
  id: string;
  author: string;
  location: string;
  quote: string;
  rating: number;
};

/**
 * Returns genuine, approved customer reviews for use as homepage testimonials.
 * Only reviews that passed moderation (status = "approved") on approved
 * organizations are eligible, and only ratings of 4-5. Never fabricates data:
 * if there are no qualifying reviews the homepage simply hides the section.
 */
export const getApprovedTestimonials = unstable_cache(
  async function getApprovedTestimonials(limit = 4): Promise<HomeTestimonial[]> {
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("reviews")
    .select(`
      id, customer_name, rating, body, created_at,
      organizations!inner(name, status, branches(city, status))
    `)
    .eq("status", "approved")
    .gte("rating", 4)
    .eq("organizations.status", "approved")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !data) {
    return [];
  }

  type ReviewRow = {
    id: string;
    customer_name: string | null;
    rating: number;
    body: string | null;
    organizations: {
      name: string;
      branches?: { city: string | null; status: string }[] | null;
    } | null;
  };

  const results: HomeTestimonial[] = [];

  for (const row of data as unknown as ReviewRow[]) {
    if (!row.body || !row.customer_name) continue;

    const org = row.organizations;
    const approvedBranch = org?.branches?.find((b) => b.status === "approved" && b.city);
    const location = approvedBranch?.city ?? org?.name ?? "Australia";

    results.push({
      id: row.id,
      author: row.customer_name,
      location,
      quote: row.body,
      rating: row.rating,
    });
  }

  return results;
}, ["approved-testimonials"], { revalidate: 3600, tags: ["testimonials", "reviews"] });

export type MarketplaceStats = {
  operatorCount: number;
  cityCount: number;
  vehicleCount: number;
};

/**
 * Returns live, provable marketplace counts derived only from approved records.
 * Used to render honest homepage stats. Returns zeros on error so the caller
 * can decide whether to show a stat or fall back to a qualitative claim.
 */
export const getMarketplaceStats = unstable_cache(
  async function getMarketplaceStats(): Promise<MarketplaceStats> {
  const supabase = createAdminClient();

  const { data, error } = await supabase.rpc("get_marketplace_stats_optimized").single();

  if (error || !data) {
    return {
      operatorCount: 0,
      cityCount: 0,
      vehicleCount: 0,
    };
  }

  const stats = data as { operator_count: number; city_count: number; vehicle_count: number };

  return {
    operatorCount: stats.operator_count,
    cityCount: stats.city_count,
    vehicleCount: stats.vehicle_count,
  };
}, ["marketplace-stats"], { revalidate: 3600, tags: ["stats", "vehicles", "organizations"] });


export type CityStatRow = { city: string; vehicle_count: number; min_price: number };

/**
 * Returns cached city aggregates for the homepage location cards.
 * Avoids executing an uncached RPC query on every homepage hit.
 */
export const getCachedHomepageCityStats = unstable_cache(
  async function getCachedHomepageCityStats(): Promise<Record<string, { count: number; minPrice: number }>> {
    const supabase = createAdminClient();
    const cityStatsRes = await supabase.rpc("get_homepage_city_stats");
    const cityDataMap: Record<string, { count: number; minPrice: number }> = {};
    (cityStatsRes.data as CityStatRow[] | null)?.forEach((row) => {
      if (row.city) {
        cityDataMap[row.city] = { count: row.vehicle_count, minPrice: row.min_price };
      }
    });
    return cityDataMap;
  },
  ["homepage-city-stats"],
  { revalidate: 3600, tags: ["stats", "vehicles", "public"] }
);