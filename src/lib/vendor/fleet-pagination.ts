import { createAdminClient } from "@/lib/supabase/admin";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";
import { buildCanonicalUrl } from "@/lib/seo";
import type { Vehicle } from "@/lib/types";

/**
 * Central configurable page size for public vendor profile vehicle listings.
 * Matches the 2-column desktop/tablet vehicle grid (6 balanced rows per full page)
 * and divides cleanly across 1-, 2-, 3-, and 4-column responsive grids.
 */
export const VENDOR_FLEET_PAGE_SIZE = 12;

const MAX_SUPPORTED_PAGE = 100_000;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

export type ParsedPageParam =
  | { status: "default"; page: 1 }
  | { status: "redirect_to_base"; page: 1 }
  | { status: "valid"; page: number }
  | { status: "invalid" };

/**
 * Strictly parses the `?page=` URL query parameter.
 *
 * - Missing `page` param -> `{ status: "default", page: 1 }`
 * - `?page=1` -> `{ status: "redirect_to_base", page: 1 }` (avoid duplicate Page 1 URLs)
 * - `?page=2`, `?page=3`, ... -> `{ status: "valid", page: N }`
 * - Non-integers, zero, negatives, floats, leading zeros, empty strings, or
 *   duplicate `?page=` params -> `{ status: "invalid" }`
 */
export function parseVendorPageParam(
  rawPage: string | string[] | undefined,
): ParsedPageParam {
  if (rawPage === undefined) {
    return { status: "default", page: 1 };
  }

  if (Array.isArray(rawPage)) {
    return { status: "invalid" };
  }

  if (!POSITIVE_INT_PATTERN.test(rawPage)) {
    return { status: "invalid" };
  }

  const parsed = Number(rawPage);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_SUPPORTED_PAGE) {
    return { status: "invalid" };
  }

  if (parsed === 1) {
    return { status: "redirect_to_base", page: 1 };
  }

  return { status: "valid", page: parsed };
}

export interface VendorPaginationMeta {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  maxValidPage: number;
  isOutOfRange: boolean;
  from: number;
  to: number;
  rangeStart: number;
  rangeEnd: number;
  hasPrevious: boolean;
  hasNext: boolean;
  showPagination: boolean;
}

/**
 * Computes deterministic pagination bounds, display range, and navigation state.
 */
export function computeVendorPaginationMeta(
  totalCount: number,
  page: number,
  pageSize: number = VENDOR_FLEET_PAGE_SIZE,
): VendorPaginationMeta {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const safeTotal = Math.max(0, Math.floor(totalCount));
  const safePage = Math.max(1, Math.floor(page));
  const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / safePageSize);
  const maxValidPage = Math.max(1, totalPages);
  const isOutOfRange = safePage > maxValidPage;
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;
  const rangeStart = safeTotal === 0 || isOutOfRange ? 0 : from + 1;
  const rangeEnd =
    safeTotal === 0 || isOutOfRange ? 0 : Math.min(from + safePageSize, safeTotal);

  return {
    page: safePage,
    pageSize: safePageSize,
    totalCount: safeTotal,
    totalPages,
    maxValidPage,
    isOutOfRange,
    from,
    to,
    rangeStart,
    rangeEnd,
    hasPrevious: safePage > 1 && !isOutOfRange,
    hasNext: !isOutOfRange && safePage < totalPages,
    showPagination: totalPages > 1,
  };
}

export type PaginationSequenceItem = number | "ellipsis";

/**
 * Builds an ordered list of page numbers and ellipsis markers.
 *
 * - `compact = false` (desktop/tablet): shows up to 7 items with 1 sibling on each side.
 * - `compact = true` (small mobile): shows a tight sequence (max 5 items) to prevent overflow.
 */
export function buildPaginationSequence(
  currentPage: number,
  totalPages: number,
  options: { compact?: boolean } = {},
): PaginationSequenceItem[] {
  if (totalPages <= 1) return totalPages === 1 ? [1] : [];

  const compact = options.compact === true;
  const maxDirect = compact ? 5 : 7;

  if (totalPages <= maxDirect) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const page = Math.min(Math.max(1, currentPage), totalPages);

  if (compact) {
    if (page <= 2) {
      return [1, 2, 3, "ellipsis", totalPages];
    }
    if (page >= totalPages - 1) {
      return [1, "ellipsis", totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, "ellipsis", page, "ellipsis", totalPages];
  }

  if (page <= 3) {
    return [1, 2, 3, 4, "ellipsis", totalPages];
  }

  if (page >= totalPages - 2) {
    return [1, "ellipsis", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, "ellipsis", page - 1, page, page + 1, "ellipsis", totalPages];
}

/**
 * Supported non-pagination query parameters on `/vendors/[slug]`.
 * Extend this allowlist if in-page filtering or sorting is added in the future.
 */
export const SUPPORTED_VENDOR_QUERY_PARAMS: readonly string[] = [];

/**
 * Picks only explicitly supported non-pagination query parameters so internal
 * pagination links preserve real filters/sorts without propagating arbitrary noise.
 */
export function pickSupportedVendorSearchParams(
  searchParams: Record<string, string | string[] | undefined> | undefined,
  allowedKeys: readonly string[] = SUPPORTED_VENDOR_QUERY_PARAMS,
): Record<string, string | string[] | undefined> | undefined {
  if (!searchParams || allowedKeys.length === 0) {
    return undefined;
  }

  const picked: Record<string, string | string[] | undefined> = {};
  let hasAny = false;
  for (const key of allowedKeys) {
    if (key === "page") continue;
    const val = searchParams[key];
    if (val !== undefined) {
      picked[key] = val;
      hasAny = true;
    }
  }
  return hasAny ? picked : undefined;
}

/**
 * Builds clean relative URLs for vendor profile pages.
 * Page 1 omits `?page=1` to avoid duplicate URLs while preserving any other supported query parameters.
 */
export function buildVendorProfileHref(
  slug: string,
  page: number,
  extraSearchParams?: Record<string, string | string[] | undefined>,
): string {
  const basePath = `/vendors/${slug}`;
  const params = new URLSearchParams();

  if (extraSearchParams) {
    const keys = Object.keys(extraSearchParams).sort();
    for (const key of keys) {
      if (key === "page") continue;
      const val = extraSearchParams[key];
      if (typeof val === "string" && val.length > 0) {
        params.set(key, val);
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === "string" && item.length > 0) {
            params.append(key, item);
          }
        }
      }
    }
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/**
 * Builds the self-referencing canonical URL for a vendor profile page.
 *
 * - Page 1: `https://www.hirecarmarketplace.com.au/vendors/<slug>`
 * - Page 2+: `https://www.hirecarmarketplace.com.au/vendors/<slug>?page=N`
 */
export function buildVendorProfileCanonicalUrl(slug: string, page: number): string {
  const baseCanonical = buildCanonicalUrl(`/vendors/${slug}`);
  if (page <= 1) {
    return baseCanonical;
  }
  return `${baseCanonical}?page=${page}`;
}

/**
 * Builds the `<title>` string for a vendor profile page.
 * Preserves the exact existing title on Page 1 and uses a distinct, accurate title on Page 2+.
 */
export function buildVendorProfileTitle(
  vendorName: string,
  locationSuffix: string,
  page: number,
): string {
  if (page <= 1) {
    return `${vendorName} - Car Rental${locationSuffix}`;
  }
  return `${vendorName} - Vehicles - Page ${page}`;
}

export interface VendorVehiclesPageResult {
  vehicles: Vehicle[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  isOutOfRange: boolean;
}

const SELECT_FULL = `
  id, slug, title, make, model, year, seats, fuel, transmission, category,
  price_per_day_aud, offer_price_aud, weekly_rate_aud, status, is_deleted, is_public, instant_book, no_hidden_fees,
  organizations!inner(name, slug, status),
  branches!inner(name, city, state, suburb, status, is_deleted),
  vehicle_images(storage_path, approved, sort_order)
`;

const SELECT_LEGACY = `
  id, slug, title, make, model, year, seats, fuel, transmission, category,
  price_per_day_aud, status, no_hidden_fees,
  organizations!inner(name, slug, status),
  branches!inner(name, city, state, status),
  vehicle_images(storage_path, approved, sort_order)
`;

function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(
      error.message?.includes("suburb") ||
        error.message?.includes("is_deleted") ||
        error.message?.includes("is_public"),
    )
  );
}

function isRangeNotSatisfiableError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST103" ||
    Boolean(error.message?.toLowerCase().includes("range not satisfiable"))
  );
}

export type RawVendorVehicleRow = {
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
  weekly_rate_aud?: number | null;
  instant_book?: boolean | null;
  no_hidden_fees?: boolean | null;
  is_deleted?: boolean | null;
  is_public?: boolean | null;
  organizations: { name: string; slug: string; status?: string } | unknown;
  branches:
    | {
        name: string;
        city: string;
        state: string;
        suburb?: string | null;
        status?: string;
        is_deleted?: boolean | null;
      }
    | unknown;
  vehicle_images?: unknown;
};

function mapRawVehicleRows(rows: RawVendorVehicleRow[], supabaseUrl: string): Vehicle[] {
  return rows
    .filter((v) => {
      const org = v.organizations as { status?: string } | null;
      const branch = v.branches as { status?: string; is_deleted?: boolean | null } | null;
      const vDeleted = v.is_deleted === true;
      const vHidden = v.is_public === false;
      const bDeleted = branch?.is_deleted === true;
      const orgBad = org?.status !== undefined && org.status !== "approved";
      const branchBad = branch?.status !== undefined && branch.status !== "approved";
      return !vDeleted && !vHidden && !bDeleted && !orgBad && !branchBad;
    })
    .map((v) => {
      const org = v.organizations as { name: string; slug: string };
      const branch = v.branches as {
        name: string;
        city: string;
        state: string;
        suburb?: string | null;
      };
      const imgs = (v.vehicle_images as VehicleImageRecord[] | null | undefined) ?? [];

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
        offerPriceAud: v.offer_price_aud ?? null,
        weeklyRateAud: v.weekly_rate_aud ?? null,
        instantBook: Boolean(v.instant_book),
        city: branch.city,
        state: branch.state,
        suburb: branch.suburb ?? null,
        imageUrl: resolveVehicleImage(supabaseUrl, imgs, v.category),
        vendorName: org.name,
        vendorSlug: org.slug,
        branchName: branch.name,
        verified: true,
        noHiddenFees: v.no_hidden_fees === true,
        imageCount: imgs.length || 1,
      };
    });
}

async function queryExactEligibleVehicleCount(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
): Promise<number> {
  const fullCount = await supabase
    .from("vehicles")
    .select(
      "id, organizations!inner(status), branches!inner(status, is_deleted)",
      { count: "exact", head: true },
    )
    .eq("organization_id", organizationId)
    .eq("status", "approved")
    .eq("is_deleted", false)
    .eq("is_public", true)
    .eq("organizations.status", "approved")
    .eq("branches.status", "approved")
    .eq("branches.is_deleted", false);

  if (!fullCount.error) {
    return Math.max(0, fullCount.count ?? 0);
  }

  if (isMissingColumnError(fullCount.error)) {
    const legacyCount = await supabase
      .from("vehicles")
      .select("id, organizations!inner(status), branches!inner(status)", {
        count: "exact",
        head: true,
      })
      .eq("organization_id", organizationId)
      .eq("status", "approved")
      .eq("organizations.status", "approved")
      .eq("branches.status", "approved");

    return Math.max(0, legacyCount.count ?? 0);
  }

  return 0;
}

/**
 * Queries a single deterministic server-side page of publicly eligible vehicles
 * for an organization whose subscription has ALREADY been verified active.
 *
 * Safe to wrap in Next.js Data Cache (`safeUnstableCache`) because subscription
 * entitlement is checked live before calling this function.
 */
export async function fetchEligibleVendorVehiclesPageFromDb({
  organizationId,
  page,
  pageSize = VENDOR_FLEET_PAGE_SIZE,
  supabase: providedClient,
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  selectFull = SELECT_FULL,
  selectLegacy = SELECT_LEGACY,
  mapRows = mapRawVehicleRows,
}: {
  organizationId: string;
  page: number;
  pageSize?: number;
  supabase?: ReturnType<typeof createAdminClient>;
  supabaseUrl?: string;
  selectFull?: string;
  selectLegacy?: string;
  mapRows?: (rows: RawVendorVehicleRow[], supabaseUrl: string) => Vehicle[];
}): Promise<VendorVehiclesPageResult> {
  const supabase = providedClient ?? createAdminClient();
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  let { data, count, error } = await supabase
    .from("vehicles")
    .select(selectFull, { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("status", "approved")
    .eq("is_deleted", false)
    .eq("is_public", true)
    .eq("organizations.status", "approved")
    .eq("branches.status", "approved")
    .eq("branches.is_deleted", false)
    .order("price_per_day_aud", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to);

  if (error && isMissingColumnError(error)) {
    const fallback = await supabase
      .from("vehicles")
      .select(selectLegacy, { count: "exact" })
      .eq("organization_id", organizationId)
      .eq("status", "approved")
      .eq("organizations.status", "approved")
      .eq("branches.status", "approved")
      .order("price_per_day_aud", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

    data = fallback.data as typeof data;
    count = fallback.count;
    error = fallback.error;
  }

  if (error) {
    if (isRangeNotSatisfiableError(error)) {
      const exactTotal =
        typeof count === "number"
          ? Math.max(0, count)
          : await queryExactEligibleVehicleCount(supabase, organizationId);
      const meta = computeVendorPaginationMeta(exactTotal, safePage, safePageSize);
      return {
        vehicles: [],
        totalCount: meta.totalCount,
        page: meta.page,
        pageSize: meta.pageSize,
        totalPages: meta.totalPages,
        isOutOfRange: meta.isOutOfRange,
      };
    }

    return {
      vehicles: [],
      totalCount: 0,
      page: safePage,
      pageSize: safePageSize,
      totalPages: 0,
      isOutOfRange: safePage > 1,
    };
  }

  const mappedVehicles = mapRows(
    ((data ?? []) as unknown) as RawVendorVehicleRow[],
    supabaseUrl,
  );
  const totalCount =
    typeof count === "number" ? Math.max(0, count) : mappedVehicles.length;
  const meta = computeVendorPaginationMeta(totalCount, safePage, safePageSize);

  return {
    vehicles: meta.isOutOfRange ? [] : mappedVehicles,
    totalCount: meta.totalCount,
    page: meta.page,
    pageSize: meta.pageSize,
    totalPages: meta.totalPages,
    isOutOfRange: meta.isOutOfRange,
  };
}

/**
 * Authoritative vendor storefront fleet page loader:
 *   1. Live-checks `getEffectiveVendorPlan()` (Stripe Single Source of Truth, zero grace period).
 *      Expired / canceled / unpaid vendors immediately return 0 vehicles on every page.
 *   2. Fetches only the requested server-side range with identical SQL visibility filters
 *      for both vehicle rows and exact total count.
 */
export async function fetchVendorVehiclesPage({
  organizationId,
  page,
  pageSize = VENDOR_FLEET_PAGE_SIZE,
  supabase: providedClient,
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "",
}: {
  organizationId: string;
  page: number;
  pageSize?: number;
  supabase?: ReturnType<typeof createAdminClient>;
  supabaseUrl?: string;
}): Promise<VendorVehiclesPageResult> {
  const supabase = providedClient ?? createAdminClient();
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.max(1, Math.floor(pageSize));

  // Policy 1 & 2: Live check ensures expired/canceled subscriptions hide listings immediately
  // and can never be served from a stale 1-hour vehicle cache.
  const effectivePlan = await getEffectiveVendorPlan({ organizationId, supabase });
  if (effectivePlan.requiresPayment || !effectivePlan.planCode) {
    return {
      vehicles: [],
      totalCount: 0,
      page: safePage,
      pageSize: safePageSize,
      totalPages: 0,
      isOutOfRange: safePage > 1,
    };
  }

  return fetchEligibleVendorVehiclesPageFromDb({
    organizationId,
    page: safePage,
    pageSize: safePageSize,
    supabase,
    supabaseUrl,
  });
}
