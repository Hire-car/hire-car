import Typesense from "typesense";
import { optionalEnv } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { getActiveSubscribedOrgIds } from "@/lib/billing/subscription-visibility";
import type { Vehicle } from "@/lib/types";
import { buildStorageUrl, normalizeVehicleImageUrl, resolveVehicleImage, sortVehicleImages } from "@/lib/image-utils";
import type { VehicleImageRecord } from "@/lib/image-utils";
import { computeSuperHost } from "@/lib/vehicle-badges";
import {
  computeFacetCounts,
  dedupeVehiclesById,
  matchesVehicleFilters,
  normalizeFilters,
  type AdvancedSearchFilters,
  type SearchFacetCounts,
} from "@/lib/search/filter-engine";

const VEHICLE_COLLECTION_NAME = "vehicles";

function getCategoryPlaceholder(): string {
  return "/vehicle-placeholder.jpg";
}

export function createTypesenseClient() {
  const host = optionalEnv("TYPESENSE_HOST");
  const apiKey = optionalEnv("TYPESENSE_API_KEY");

  if (!host || !apiKey) {
    return null;
  }

  return new Typesense.Client({
    nodes: [
      {
        host,
        port: Number(process.env.TYPESENSE_PORT ?? 443),
        protocol: process.env.TYPESENSE_PROTOCOL ?? "https",
      },
    ],
    apiKey,
    connectionTimeoutSeconds: 5,
  });
}

export async function setupVehicleCollection() {
  const client = createTypesenseClient();
  if (!client) {
    return { skipped: true, error: "Typesense not configured" };
  }

  const schema = {
    name: VEHICLE_COLLECTION_NAME,
    fields: [
      { name: "id", type: "string" as const, facet: false },
      { name: "title", type: "string" as const, facet: false },
      { name: "make", type: "string" as const, facet: true },
      { name: "model", type: "string" as const, facet: false },
      { name: "year", type: "int32" as const, facet: true },
      { name: "seats", type: "int32" as const, facet: true },
      { name: "fuel", type: "string" as const, facet: true },
      { name: "transmission", type: "string" as const, facet: true },
      { name: "category", type: "string" as const, facet: true },
      { name: "price_per_day_aud", type: "int32" as const, facet: true },
      { name: "city", type: "string" as const, facet: true },
      { name: "state", type: "string" as const, facet: true },
      { name: "suburb", type: "string" as const, facet: true, optional: true },
      { name: "postcode", type: "string" as const, facet: true, optional: true },
      { name: "service_suburbs", type: "string[]" as const, facet: true, optional: true },
      { name: "vendor_name", type: "string" as const, facet: false },
      { name: "vendor_slug", type: "string" as const, facet: false },
      { name: "branch_name", type: "string" as const, facet: false },
      { name: "status", type: "string" as const, facet: true },
      { name: "organization_id", type: "string" as const, facet: false },
      { name: "avg_rating", type: "float" as const, facet: false, optional: true },
      { name: "review_count", type: "int32" as const, facet: false, optional: true },
      { name: "weekly_rate_aud", type: "int32" as const, facet: true, optional: true },
      { name: "monthly_rate_aud", type: "int32" as const, facet: false, optional: true },
      { name: "daily_distance_limit_km", type: "int32" as const, facet: false, optional: true },
      { name: "instant_book", type: "bool" as const, facet: true, optional: true },
      { name: "features", type: "string[]" as const, facet: true, optional: true },
      { name: "free_delivery", type: "bool" as const, facet: true, optional: true },
      { name: "free_cancellation", type: "bool" as const, facet: true, optional: true },
      { name: "no_hidden_fees", type: "bool" as const, facet: true, optional: true },
      { name: "vendor_logo_url", type: "string" as const, facet: false, optional: true },
      { name: "primary_image_url", type: "string" as const, facet: false, optional: true },
      { name: "image_count", type: "int32" as const, facet: false, optional: true },
      { name: "verified", type: "bool" as const, facet: true, optional: true },
      { name: "super_host", type: "bool" as const, facet: true, optional: true },
    ],
    default_sorting_field: "price_per_day_aud",
  };

  try {
    await client.collections().create(schema);
    return { created: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes("already exists")) {
      return { created: false, exists: true };
    }
    return { created: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

export async function upsertVehicleDocument(document: Record<string, unknown>) {
  const client = createTypesenseClient();

  if (!client) {
    return { skipped: true };
  }

  const normalizedDoc =
    typeof document.primary_image_url === "string" && document.primary_image_url.trim()
      ? {
          ...document,
          primary_image_url: normalizeVehicleImageUrl(document.primary_image_url),
        }
      : document;

  await client.collections(VEHICLE_COLLECTION_NAME).documents().upsert(normalizedDoc);
  return { skipped: false };
}

export async function deleteVehicleDocument(vehicleId: string) {
  const client = createTypesenseClient();

  if (!client) {
    return { skipped: true };
  }

  try {
    await client.collections(VEHICLE_COLLECTION_NAME).documents(vehicleId).delete();
    return { deleted: true };
  } catch (error) {
    return { deleted: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

export type SearchFilters = AdvancedSearchFilters;

/**
 * Determine if a query requires authoritative database filtering (e.g., strict
 * branch service-area suburb/postcode matching or disjunctive cross-facet counts).
 */
function requiresAuthoritativeDbFiltering(filters: AdvancedSearchFilters): boolean {
  const n = normalizeFilters(filters);
  return (
    n.locations.length > 0 ||
    n.states.length > 0 ||
    n.categories.length > 1 ||
    n.rentalPeriod !== "any" ||
    n.priceMode === "weekly" ||
    n.seatOptions.length > 0 ||
    n.seatRanges.length > 0 ||
    n.transmissions.length > 1 ||
    n.fuels.length > 1 ||
    n.features.length > 0 ||
    n.providerTypes.length > 0 ||
    n.inclusions.length > 0 ||
    n.availability.length > 0
  );
}

/**
 * Search vehicles with Typesense + authoritative Supabase database integration.
 * Guarantees consistent location/service-area matching, accurate cross-facet counts,
 * zero duplicate results, and automatic fallback resilience.
 */
export async function searchVehicles(
  query: string,
  filters: SearchFilters = {},
  options: { page?: number; perPage?: number; sortBy?: string; includeFacets?: boolean } = {},
): Promise<{
  vehicles: Vehicle[];
  total: number;
  page: number;
  facetCounts?: SearchFacetCounts;
}> {
  const client = createTypesenseClient();
  const includeFacets = options.includeFacets ?? true;

  // When Typesense is unconfigured, or when strict service-area / advanced multi-facet
  // filters are active, use the authoritative database query to guarantee exact service-area
  // matching and accurate disjunctive counts across all filter sections.
  if (!client || requiresAuthoritativeDbFiltering(filters) || includeFacets) {
    return fallbackDatabaseSearch(query, filters, options);
  }

  const { page = 1, perPage = 20, sortBy = "price_per_day_aud:asc" } = options;
  const n = normalizeFilters(filters);

  const filterParts: string[] = ["status:=approved"];

  if (n.locations.length === 1) {
    filterParts.push(`city:${escapeFilterValue(n.locations[0])}`);
  }
  if (n.states.length === 1) {
    filterParts.push(`state:=${escapeFilterValue(n.states[0])}`);
  }
  if (n.categories.length === 1) {
    filterParts.push(`category:=${escapeFilterValue(n.categories[0])}`);
  }
  if (n.make) {
    filterParts.push(`make:=${escapeFilterValue(n.make)}`);
  }
  if (n.transmissions.length === 1) {
    filterParts.push(`transmission:=${escapeFilterValue(n.transmissions[0])}`);
  }
  if (n.fuels.length === 1) {
    filterParts.push(`fuel:=${escapeFilterValue(n.fuels[0])}`);
  }
  if (n.minPrice !== undefined) {
    filterParts.push(`price_per_day_aud:>=${n.minPrice}`);
  }
  if (n.maxPrice !== undefined) {
    filterParts.push(`price_per_day_aud:<=${n.maxPrice}`);
  }

  const searchParameters = {
    q: query || "*",
    query_by: "title,make,model,vendor_name,branch_name,city,suburb",
    filter_by: filterParts.join(" && "),
    sort_by: sortBy ?? "price_per_day_aud:asc",
    page,
    per_page: perPage,
    facet_by: "state,category,make,transmission,fuel,seats",
    max_facet_values: 30,
  };

  try {
    const results = await client
      .collections<Vehicle>(VEHICLE_COLLECTION_NAME)
      .documents()
      .search(searchParameters);

    const vehicles: Vehicle[] = dedupeVehiclesById(
      (results.hits?.map((hit) => {
        const doc = hit.document as Record<string, string | number | boolean | string[] | null>;
        return {
          id: doc.id,
          slug: doc.slug,
          title: doc.title,
          make: doc.make,
          model: doc.model,
          year: doc.year,
          city: doc.city,
          state: doc.state,
          suburb: (doc.suburb as string | null) ?? null,
          postcode: (doc.postcode as string | null) ?? null,
          serviceSuburbs: (doc.service_suburbs as string[] | null) ?? [],
          pricePerDayAud: doc.price_per_day_aud,
          seats: doc.seats,
          fuel: doc.fuel,
          transmission: doc.transmission,
          category: doc.category,
          imageUrl:
            typeof doc.primary_image_url === "string" && doc.primary_image_url.trim()
              ? normalizeVehicleImageUrl(doc.primary_image_url)
              : "",
          vendorName: doc.vendor_name,
          vendorSlug: doc.vendor_slug,
          branchName: doc.branch_name,
          verified: doc.verified,
          dailyDistanceLimitKm: doc.daily_distance_limit_km,
          extraDistanceFeeAud: doc.extra_distance_fee_aud,
          instantBook: doc.instant_book,
          weeklyRateAud: doc.weekly_rate_aud,
          monthlyRateAud: doc.monthly_rate_aud,
          avgRating: doc.avg_rating,
          reviewCount: doc.review_count,
          features: doc.features,
          vendorLogoUrl: doc.vendor_logo_url,
          freeDelivery: doc.free_delivery,
          freeCancellation: doc.free_cancellation,
          noHiddenFees: doc.no_hidden_fees === true,
          superHost: doc.super_host,
          imageCount: (doc.image_count as number) || 1,
        };
      }) ?? []) as Vehicle[],
    );

    const vehiclesMissingImages = vehicles.filter((v) => !v.imageUrl);

    if (vehiclesMissingImages.length > 0) {
      try {
        const supabase = createAdminClient();
        const vehicleIds = vehiclesMissingImages.map((v) => v.id);

        const { data: imagesData } = await supabase
          .from("vehicle_images")
          .select("vehicle_id, storage_path, approved, sort_order")
          .in("vehicle_id", vehicleIds)
          .order("sort_order", { ascending: true });

        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

        if (imagesData && imagesData.length > 0) {
          vehiclesMissingImages.forEach((v) => {
            const matchingImgs = imagesData
              .filter((i) => i.vehicle_id === v.id)
              .map((i) => ({
                storage_path: i.storage_path,
                approved: i.approved,
                sort_order: i.sort_order,
              }));
            v.imageUrl = resolveVehicleImage(supabaseUrl, matchingImgs, v.category);
            v.imageCount = matchingImgs.length || 1;
          });
        } else {
          vehiclesMissingImages.forEach((v) => {
            v.imageUrl = getCategoryPlaceholder();
            v.imageCount = v.imageCount || 1;
          });
        }
      } catch {
        vehiclesMissingImages.forEach((v) => {
          v.imageUrl = getCategoryPlaceholder();
          v.imageCount = v.imageCount || 1;
        });
      }
    }

    const facetCounts: SearchFacetCounts = {};
    for (const facet of results.facet_counts ?? []) {
      const map: Record<string, number> = {};
      for (const count of facet.counts ?? []) {
        map[count.value] = count.count;
      }
      facetCounts[facet.field_name] = map;
    }

    return {
      vehicles,
      total: results.found ?? 0,
      page,
      facetCounts,
    };
  } catch (error) {
    console.error("Typesense search failed; falling back to database search:", error);
    return fallbackDatabaseSearch(query, filters, options);
  }
}

function escapeFilterValue(value: string): string {
  return value.replace(/[`'\\]/g, "\\$&");
}

/**
 * Authoritative Supabase database search with full support for branch service-area
 * suburbs, postcodes, multi-select advanced filters, real inclusion flags, and
 * disjunctive cross-category facet counts.
 */
async function fallbackDatabaseSearch(
  query: string,
  filters: SearchFilters,
  options: { page?: number; perPage?: number; sortBy?: string; includeFacets?: boolean },
): Promise<{
  vehicles: Vehicle[];
  total: number;
  page: number;
  facetCounts?: SearchFacetCounts;
}> {
  const supabase = createAdminClient();
  const { page = 1, perPage = 20, sortBy = "price_per_day_aud:asc" } = options;

  // Fetch approved eligible inventory with branch service areas and real inclusion flags.
  // If a pre-migration database does not yet have suburb/postcode/service_suburbs columns,
  // gracefully retry with legacy branch columns so existing environments never crash.
  const fullSelect = `
      id,
      slug,
      title,
      make,
      model,
      year,
      seats,
      fuel,
      transmission,
      category,
      price_per_day_aud,
      offer_price_aud,
      weekly_rate_aud,
      monthly_rate_aud,
      daily_distance_limit_km,
      extra_distance_fee_aud,
      instant_book,
      free_delivery,
      free_cancellation,
      no_hidden_fees,
      status,
      is_deleted,
      is_public,
      created_at,
      organizations!inner(id, name, slug, status, logo_url, verified_at),
      branches!inner(id, name, city, state, suburb, postcode, service_suburbs, status, is_deleted),
      vehicle_images(storage_path, approved, sort_order),
      vehicle_features(feature)
    `;

  const legacySelect = `
      id,
      slug,
      title,
      make,
      model,
      year,
      seats,
      fuel,
      transmission,
      category,
      price_per_day_aud,
      offer_price_aud,
      weekly_rate_aud,
      monthly_rate_aud,
      daily_distance_limit_km,
      extra_distance_fee_aud,
      instant_book,
      free_delivery,
      free_cancellation,
      no_hidden_fees,
      status,
      created_at,
      organizations!inner(id, name, slug, status, logo_url, verified_at),
      branches!inner(id, name, city, state, status),
      vehicle_images(storage_path, approved, sort_order),
      vehicle_features(feature)
    `;

  let primaryQ = supabase
    .from("vehicles")
    .select(fullSelect)
    .eq("status", "approved")
    .eq("organizations.status", "approved")
    .eq("branches.status", "approved");

  if (typeof (primaryQ as { order?: unknown }).order === "function") {
    primaryQ = primaryQ.order("created_at", { ascending: false });
  }
  let { data, error } = await primaryQ.limit(2000);

  if (
    error &&
    (error.code === "42703" ||
      error.code === "PGRST204" ||
      error.message.includes("suburb") ||
      error.message.includes("service_suburbs") ||
      error.message.includes("postcode") ||
      error.message.includes("is_deleted") ||
      error.message.includes("is_public"))
  ) {
    let legacyQ = supabase
      .from("vehicles")
      .select(legacySelect)
      .eq("status", "approved")
      .eq("organizations.status", "approved")
      .eq("branches.status", "approved");

    if (typeof (legacyQ as { order?: unknown }).order === "function") {
      legacyQ = legacyQ.order("created_at", { ascending: false });
    }
    const fallbackRes = await legacyQ.limit(2000);
    data = fallbackRes.data as typeof data;
    error = fallbackRes.error;
  }

  if (error) {
    console.error("Database search error:", error);
    return { vehicles: [], total: 0, page, facetCounts: {} };
  }

  const baseRows = (data ?? []).filter((v) => {
    const vDeleted = (v as { is_deleted?: boolean | null }).is_deleted === true;
    const vHidden = (v as { is_public?: boolean | null }).is_public === false;
    const bDeleted = (v.branches as unknown as { is_deleted?: boolean | null } | null)?.is_deleted === true;
    return !vDeleted && !vHidden && !bDeleted;
  });

  // Policy 1 & 2: Strict subscription visibility — hide vehicles belonging to unsubscribed/expired/canceled orgs
  const searchOrgIds = baseRows
    .map((v) => (v.organizations as unknown as { id?: string | null } | null)?.id)
    .filter((id): id is string => Boolean(id));
  const activeOrgIds =
    searchOrgIds.length > 0 ? await getActiveSubscribedOrgIds(supabase, searchOrgIds) : null;
  const rows = activeOrgIds
    ? baseRows.filter((v) => {
        const oid = (v.organizations as unknown as { id?: string | null } | null)?.id;
        return !oid || activeOrgIds.has(oid);
      })
    : baseRows;

  // Aggregate approved-review ratings across eligible vehicles in one batch query
  const ratingInfo: Record<string, { avg: number; count: number }> = {};
  if (rows.length > 0) {
    const ids = rows.map((v) => v.id);
    const { data: reviews } = await supabase
      .from("reviews")
      .select("vehicle_id, rating")
      .in("vehicle_id", ids)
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
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

  const allEligibleVehicles: Vehicle[] = dedupeVehiclesById(
    rows.map((v) => {
      const org = v.organizations as unknown as {
        name: string;
        slug: string;
        logo_url: string | null;
        verified_at: string | null;
      };
      const branch = v.branches as unknown as {
        name: string;
        city: string;
        state: string;
        suburb?: string | null;
        postcode?: string | null;
        service_suburbs?: string[] | null;
      };

      const images = (v.vehicle_images as unknown as VehicleImageRecord[]) ?? [];
      const imageUrl = resolveVehicleImage(supabaseUrl, images, v.category);
      const features = ((v.vehicle_features as unknown as { feature: string }[]) ?? []).map(
        (f) => f.feature,
      );
      const verified = org.verified_at != null;
      const rating = ratingInfo[v.id];
      const avgRating = rating?.avg ?? null;
      const reviewCount = rating?.count ?? 0;

      return {
        id: v.id,
        slug: v.slug,
        title: v.title,
        make: v.make,
        model: v.model,
        year: v.year,
        seats: v.seats,
        fuel: v.fuel,
        transmission: v.transmission,
        category: v.category,
        pricePerDayAud: v.price_per_day_aud,
        offerPriceAud: (v as { offer_price_aud?: number | null }).offer_price_aud ?? null,
        weeklyRateAud: v.weekly_rate_aud,
        monthlyRateAud: v.monthly_rate_aud,
        dailyDistanceLimitKm: v.daily_distance_limit_km,
        extraDistanceFeeAud: v.extra_distance_fee_aud,
        instantBook: Boolean(v.instant_book),
        city: branch.city,
        state: branch.state,
        suburb: branch.suburb ?? null,
        postcode: branch.postcode ?? null,
        serviceSuburbs: Array.isArray(branch.service_suburbs) ? branch.service_suburbs : [],
        imageUrl,
        vendorName: org.name,
        vendorSlug: org.slug,
        branchName: branch.name,
        verified,
        vendorLogoUrl: org.logo_url,
        avgRating,
        reviewCount,
        features,
        freeDelivery: Boolean((v as { free_delivery?: boolean | null }).free_delivery),
        freeCancellation: Boolean((v as { free_cancellation?: boolean | null }).free_cancellation),
        noHiddenFees: Boolean((v as { no_hidden_fees?: boolean | null }).no_hidden_fees),
        superHost: computeSuperHost({ verified, avgRating, reviewCount }),
        imageCount: images.length || 1,
      };
    }),
  );

  // Filter vehicles using authoritative engine
  const matched = allEligibleVehicles.filter((v) =>
    matchesVehicleFilters(v, filters, query),
  );

  // Sort matched vehicles
  const [sortField, sortDir] = sortBy.split(":");
  const dir = sortDir === "desc" ? -1 : 1;

  matched.sort((a, b) => {
    if (sortField === "year") {
      return (a.year - b.year) * dir || a.id.localeCompare(b.id);
    }
    if (sortField === "avg_rating") {
      return ((a.avgRating ?? 0) - (b.avgRating ?? 0)) * dir || a.id.localeCompare(b.id);
    }
    if (sortField === "weekly_rate_aud") {
      const wa = a.weeklyRateAud ?? Number.MAX_SAFE_INTEGER;
      const wb = b.weeklyRateAud ?? Number.MAX_SAFE_INTEGER;
      return (wa - wb) * dir || a.id.localeCompare(b.id);
    }
    return (a.pricePerDayAud - b.pricePerDayAud) * dir || a.id.localeCompare(b.id);
  });

  const total = matched.length;
  const from = (page - 1) * perPage;
  const pagedVehicles = matched.slice(from, from + perPage);
  const facetCounts = computeFacetCounts(allEligibleVehicles, filters, query);

  return {
    vehicles: pagedVehicles,
    total,
    page,
    facetCounts,
  };
}

async function computeVehicleRating(vehicleId: string): Promise<{ avg: number; count: number }> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("reviews")
    .select("rating")
    .eq("vehicle_id", vehicleId)
    .eq("status", "approved");
  if (!data?.length) return { avg: 0, count: 0 };
  const sum = data.reduce((acc, r) => acc + r.rating, 0);
  return { avg: sum / data.length, count: data.length };
}

type IndexableVehicleRow = {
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
  weekly_rate_aud?: number | null;
  monthly_rate_aud?: number | null;
  daily_distance_limit_km?: number | null;
  extra_distance_fee_aud?: number | null;
  instant_book?: boolean | null;
  free_delivery?: boolean | null;
  free_cancellation?: boolean | null;
  no_hidden_fees?: boolean | null;
  status: string;
  is_deleted?: boolean | null;
  is_public?: boolean | null;
  organization_id: string;
  organizations?: {
    name: string;
    slug: string;
    status: string;
    logo_url?: string | null;
    verified_at?: string | null;
  } | null;
  branches?: {
    name: string;
    city: string;
    state: string;
    suburb?: string | null;
    postcode?: string | null;
    service_suburbs?: string[] | null;
    status: string;
    is_deleted?: boolean | null;
  } | null;
  vehicle_features?: Array<{ feature: string }> | null;
};

/**
 * Builds a schema-safe Typesense document for an approved, non-deleted vehicle.
 * Approved vehicles without images are explicitly included (`image_count: 0`) so
 * they remain searchable and display placeholders on public pages.
 */
export function buildTypesenseVehicleDocument(
  vehicle: IndexableVehicleRow,
  images: Array<{ storage_path: string; approved: boolean; sort_order: number }>,
  rating: { avg: number; count: number },
): Record<string, unknown> {
  const org = vehicle.organizations!;
  const branch = vehicle.branches!;
  const verified = org.verified_at != null;
  const features = (vehicle.vehicle_features ?? []).map((f) => f.feature);

  const document: Record<string, unknown> = {
    id: vehicle.id,
    slug: vehicle.slug,
    title: vehicle.title,
    make: vehicle.make,
    model: vehicle.model,
    year: vehicle.year,
    seats: vehicle.seats,
    fuel: vehicle.fuel,
    transmission: vehicle.transmission,
    category: vehicle.category,
    price_per_day_aud: vehicle.price_per_day_aud,
    instant_book: Boolean(vehicle.instant_book),
    free_delivery: Boolean(vehicle.free_delivery),
    free_cancellation: Boolean(vehicle.free_cancellation),
    no_hidden_fees: Boolean(vehicle.no_hidden_fees),
    city: branch.city,
    state: branch.state,
    service_suburbs: Array.isArray(branch.service_suburbs) ? branch.service_suburbs : [],
    vendor_name: org.name,
    vendor_slug: org.slug,
    verified,
    super_host: computeSuperHost({ verified, avgRating: rating.avg, reviewCount: rating.count }),
    branch_name: branch.name,
    status: vehicle.status,
    organization_id: vehicle.organization_id,
    avg_rating: rating.avg,
    review_count: rating.count,
    features,
    image_count: images.length,
  };

  // Omit optional nullable fields instead of sending JSON `null` so strict Typesense schemas never reject upserts.
  if (vehicle.weekly_rate_aud != null) document.weekly_rate_aud = vehicle.weekly_rate_aud;
  if (vehicle.monthly_rate_aud != null) document.monthly_rate_aud = vehicle.monthly_rate_aud;
  if (vehicle.daily_distance_limit_km != null) {
    document.daily_distance_limit_km = vehicle.daily_distance_limit_km;
  }
  if (vehicle.extra_distance_fee_aud != null) {
    document.extra_distance_fee_aud = vehicle.extra_distance_fee_aud;
  }
  if (branch.suburb) document.suburb = branch.suburb;
  if (branch.postcode) document.postcode = branch.postcode;
  if (org.logo_url) document.vendor_logo_url = org.logo_url;

  if (images.length > 0) {
    const sorted = sortVehicleImages(images);
    const bestImage = sorted.find((img) => img.approved);
    if (bestImage) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
      document.primary_image_url = normalizeVehicleImageUrl(
        buildStorageUrl(supabaseUrl, bestImage),
      );
    }
  }

  return document;
}

async function fetchIndexableVehicleById(
  supabase: ReturnType<typeof createAdminClient>,
  vehicleId: string,
): Promise<IndexableVehicleRow | null> {
  const fullSelect = `
    id, slug, title, make, model, year, seats, fuel, transmission, category,
    price_per_day_aud, weekly_rate_aud, monthly_rate_aud, daily_distance_limit_km, extra_distance_fee_aud,
    instant_book, free_delivery, free_cancellation, no_hidden_fees, status, is_deleted, is_public, organization_id,
    organizations(name, slug, status, logo_url, verified_at),
    branches(name, city, state, suburb, postcode, service_suburbs, status, is_deleted),
    vehicle_features(feature)
  `;
  const legacySelect = `
    id, slug, title, make, model, year, seats, fuel, transmission, category,
    price_per_day_aud, weekly_rate_aud, monthly_rate_aud, daily_distance_limit_km, extra_distance_fee_aud,
    instant_book, free_delivery, free_cancellation, no_hidden_fees, status, organization_id,
    organizations(name, slug, status, logo_url, verified_at),
    branches(name, city, state, status),
    vehicle_features(feature)
  `;

  let res = await supabase
    .from("vehicles")
    .select(fullSelect)
    .eq("id", vehicleId)
    .eq("status", "approved")
    .maybeSingle();

  if (
    res.error &&
    (res.error.code === "42703" ||
      res.error.code === "PGRST204" ||
      res.error.message.includes("suburb") ||
      res.error.message.includes("service_suburbs") ||
      res.error.message.includes("postcode") ||
      res.error.message.includes("is_deleted") ||
      res.error.message.includes("is_public"))
  ) {
    res = (await supabase
      .from("vehicles")
      .select(legacySelect)
      .eq("id", vehicleId)
      .eq("status", "approved")
      .maybeSingle()) as typeof res;
  }

  return (res.data as unknown as IndexableVehicleRow | null) ?? null;
}

/**
 * Process pending search index jobs from the queue.
 */
export async function processSearchIndexJobs(limit = 50): Promise<{
  processed: number;
  errors: string[];
}> {
  const client = createTypesenseClient();
  if (!client) {
    return { processed: 0, errors: ["Typesense not configured"] };
  }

  const supabase = createAdminClient();
  const errors: string[] = [];

  const { data: jobs, error: jobsError } = await supabase
    .from("search_index_jobs")
    .select("id, vehicle_id, operation, attempts")
    .or("status.eq.pending,and(status.eq.failed,attempts.lt.5)")
    .order("created_at", { ascending: true })
    .limit(limit);

  if (jobsError || !jobs || jobs.length === 0) {
    return { processed: 0, errors: jobsError ? [jobsError.message] : [] };
  }

  for (const job of jobs) {
    try {
      if (job.operation === "delete") {
        const result = await deleteVehicleDocument(job.vehicle_id);
        if (result.error) {
          errors.push(`Delete failed for ${job.vehicle_id}: ${result.error}`);
        }
      } else if (job.operation === "upsert") {
        const vehicle = await fetchIndexableVehicleById(supabase, job.vehicle_id);
        const activeOrgIds = vehicle?.organization_id
          ? await getActiveSubscribedOrgIds(supabase, [vehicle.organization_id])
          : null;
        const orgHasActiveSubscription =
          !activeOrgIds || !vehicle?.organization_id || activeOrgIds.has(vehicle.organization_id);

        if (
          vehicle &&
          vehicle.is_deleted !== true &&
          vehicle.is_public !== false &&
          orgHasActiveSubscription &&
          vehicle.organizations?.status === "approved" &&
          vehicle.branches?.status === "approved" &&
          vehicle.branches?.is_deleted !== true
        ) {
          const [rating, imagesRes] = await Promise.all([
            computeVehicleRating(vehicle.id),
            supabase
              .from("vehicle_images")
              .select("storage_path, approved, sort_order")
              .eq("vehicle_id", vehicle.id)
              .order("sort_order", { ascending: true }),
          ]);

          const images = (imagesRes.data ?? []) as Array<{
            storage_path: string;
            approved: boolean;
            sort_order: number;
          }>;

          const document = buildTypesenseVehicleDocument(vehicle, images, rating);
          await upsertVehicleDocument(document);
        } else {
          await deleteVehicleDocument(job.vehicle_id);
        }
      }

      await supabase
        .from("search_index_jobs")
        .update({ status: "complete", processed_at: new Date().toISOString() })
        .eq("id", job.id);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Unknown error";
      errors.push(`Job ${job.id} failed: ${errorMsg}`);

      const nextAttempts = ((job as { attempts?: number | null }).attempts ?? 0) + 1;
      const willRetry = nextAttempts < 5;

      await supabase
        .from("search_index_jobs")
        .update({
          status: willRetry ? "pending" : "failed",
          attempts: nextAttempts,
          error: errorMsg,
          last_error: errorMsg,
          processed_at: new Date().toISOString(),
        })
        .eq("id", job.id);
    }
  }

  return { processed: jobs.length, errors };
}

/**
 * Non-destructively reconciles all triple-gated approved vehicles (including 0-image
 * vehicles) into Typesense and drains any pending index queue jobs. Never wipes
 * existing approved documents or deletes approved image-less listings.
 */
export async function syncAllApprovedVehiclesToIndex(): Promise<{
  skipped?: boolean;
  upserted: number;
  evicted: number;
  queueProcessed: number;
  errors: string[];
}> {
  const client = createTypesenseClient();
  if (!client) {
    return { skipped: true, upserted: 0, evicted: 0, queueProcessed: 0, errors: ["Typesense not configured"] };
  }

  await setupVehicleCollection();
  const queueResult = await processSearchIndexJobs(200);
  const supabase = createAdminClient();
  const errors: string[] = [...queueResult.errors];

  const fullSelect = `
    id, slug, title, make, model, year, seats, fuel, transmission, category,
    price_per_day_aud, weekly_rate_aud, monthly_rate_aud, daily_distance_limit_km, extra_distance_fee_aud,
    instant_book, free_delivery, free_cancellation, no_hidden_fees, status, is_deleted, is_public, organization_id,
    organizations!inner(name, slug, status, logo_url, verified_at),
    branches!inner(name, city, state, suburb, postcode, service_suburbs, status, is_deleted),
    vehicle_images(storage_path, approved, sort_order),
    vehicle_features(feature)
  `;
  const legacySelect = `
    id, slug, title, make, model, year, seats, fuel, transmission, category,
    price_per_day_aud, weekly_rate_aud, monthly_rate_aud, daily_distance_limit_km, extra_distance_fee_aud,
    instant_book, free_delivery, free_cancellation, no_hidden_fees, status, organization_id,
    organizations!inner(name, slug, status, logo_url, verified_at),
    branches!inner(name, city, state, status),
    vehicle_images(storage_path, approved, sort_order),
    vehicle_features(feature)
  `;

  let res = await supabase
    .from("vehicles")
    .select(fullSelect)
    .eq("status", "approved")
    .eq("organizations.status", "approved")
    .eq("branches.status", "approved")
    .limit(2000);

  if (
    res.error &&
    (res.error.code === "42703" ||
      res.error.code === "PGRST204" ||
      res.error.message.includes("suburb") ||
      res.error.message.includes("service_suburbs") ||
      res.error.message.includes("postcode") ||
      res.error.message.includes("is_deleted") ||
      res.error.message.includes("is_public"))
  ) {
    res = (await supabase
      .from("vehicles")
      .select(legacySelect)
      .eq("status", "approved")
      .eq("organizations.status", "approved")
      .eq("branches.status", "approved")
      .limit(2000)) as typeof res;
  }

  if (res.error) {
    return {
      upserted: 0,
      evicted: 0,
      queueProcessed: queueResult.processed,
      errors: [...errors, res.error.message],
    };
  }

  const allApprovedRows = (res.data ?? []) as unknown as Array<
    IndexableVehicleRow & {
      is_public?: boolean | null;
      vehicle_images?: Array<{ storage_path: string; approved: boolean; sort_order: number }> | null;
    }
  >;
  const allOrgIds = allApprovedRows.map((r) => r.organization_id).filter(Boolean);
  const activeOrgIds = allOrgIds.length > 0 ? await getActiveSubscribedOrgIds(supabase, allOrgIds) : null;

  const eligibleRows: typeof allApprovedRows = [];
  const ineligibleIds: string[] = [];

  for (const row of allApprovedRows) {
    const isEligible =
      row.is_deleted !== true &&
      row.is_public !== false &&
      row.branches?.is_deleted !== true &&
      (!activeOrgIds || activeOrgIds.has(row.organization_id));
    if (isEligible) {
      eligibleRows.push(row);
    } else {
      ineligibleIds.push(row.id);
    }
  }

  let upserted = 0;
  for (const row of eligibleRows) {
    try {
      const rating = await computeVehicleRating(row.id);
      const doc = buildTypesenseVehicleDocument(row, row.vehicle_images ?? [], rating);
      await upsertVehicleDocument(doc);
      upserted += 1;
    } catch (err) {
      errors.push(`Upsert failed for ${row.id}: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  }

  let evicted = 0;
  for (const vehicleId of ineligibleIds) {
    const delRes = await deleteVehicleDocument(vehicleId).catch(() => ({ error: undefined }));
    if (!delRes?.error) {
      evicted += 1;
    }
  }

  // Clean up dummy healthcheck doc if a previous run created it
  await deleteVehicleDocument("healthcheck").catch(() => {});

  return {
    upserted,
    evicted,
    queueProcessed: queueResult.processed,
    errors,
  };
}
