import type { Metadata } from "next";
import {
  normalizeTransmissionValue,
  parseSeatRangeBucket,
  type SeatRangeBucket,
} from "@/lib/search/filter-engine";

export type LocationTransmissionParam = "auto" | "manual";

export interface LocationFilterState {
  minPrice?: number;
  maxPrice?: number;
  /** Canonical vehicle category name (e.g. "SUV", "People mover") or lowercase URL token */
  type?: string;
  seats?: SeatRangeBucket;
  transmission?: LocationTransmissionParam;
}

const LOCATION_FILTER_QUERY_KEYS = [
  "minPrice",
  "maxPrice",
  "type",
  "category",
  "categories",
  "seats",
  "seatRanges",
  "seatOptions",
  "transmission",
  "transmissions",
] as const;

export function toLocationTypeQueryValue(category: string): string {
  return category.trim().toLowerCase().replace(/\s+/g, "-");
}

export function resolveKnownCategory(
  rawType: string | null | undefined,
  knownCategories: string[] = [],
): string | undefined {
  if (!rawType) return undefined;
  const cleaned = rawType.trim();
  if (!cleaned) return undefined;

  const normalizedTarget = cleaned.toLowerCase().replace(/[-_]+/g, " ");
  const matched = knownCategories.find(
    (c) => c.trim().toLowerCase().replace(/[-_]+/g, " ") === normalizedTarget,
  );
  if (matched) return matched;
  return cleaned;
}

export function normalizeLocationTransmissionParam(
  raw: string | null | undefined,
): LocationTransmissionParam | undefined {
  if (!raw) return undefined;
  const normalized = normalizeTransmissionValue(raw);
  if (normalized === "Automatic") return "auto";
  if (normalized === "Manual") return "manual";
  return undefined;
}

export function parseLocationFiltersFromSearchParams(
  getParam: (key: string) => string | null | undefined,
  knownCategories: string[] = [],
): LocationFilterState {
  const minRaw = getParam("minPrice");
  const maxRaw = getParam("maxPrice");

  const minParsed =
    minRaw != null && minRaw.trim() !== "" ? Number(minRaw) : undefined;
  const maxParsed =
    maxRaw != null && maxRaw.trim() !== "" ? Number(maxRaw) : undefined;

  let minPrice =
    minParsed !== undefined && Number.isFinite(minParsed) && minParsed >= 0
      ? Math.floor(minParsed)
      : undefined;
  let maxPrice =
    maxParsed !== undefined && Number.isFinite(maxParsed) && maxParsed >= 0
      ? Math.floor(maxParsed)
      : undefined;

  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    const tmp = minPrice;
    minPrice = maxPrice;
    maxPrice = tmp;
  }

  const rawType =
    getParam("type") ??
    getParam("category") ??
    getParam("categories")?.split(",")[0];
  const type = resolveKnownCategory(rawType, knownCategories);

  const seats =
    parseSeatRangeBucket(getParam("seats")) ??
    parseSeatRangeBucket(getParam("seatRanges")?.split(",")[0]);

  const transmission =
    normalizeLocationTransmissionParam(getParam("transmission")) ??
    normalizeLocationTransmissionParam(getParam("transmissions")?.split(",")[0]);

  return {
    ...(minPrice !== undefined && minPrice > 0 ? { minPrice } : {}),
    ...(maxPrice !== undefined ? { maxPrice } : {}),
    ...(type ? { type } : {}),
    ...(seats ? { seats } : {}),
    ...(transmission ? { transmission } : {}),
  };
}

export function serializeLocationFiltersToSearchParams(
  filters: LocationFilterState,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.minPrice !== undefined && filters.minPrice > 0) {
    params.set("minPrice", String(Math.floor(filters.minPrice)));
  }
  if (filters.maxPrice !== undefined && filters.maxPrice >= 0) {
    params.set("maxPrice", String(Math.floor(filters.maxPrice)));
  }
  if (filters.type) {
    params.set("type", toLocationTypeQueryValue(filters.type));
  }
  if (filters.seats) {
    params.set("seats", filters.seats);
  }
  if (filters.transmission) {
    params.set("transmission", filters.transmission);
  }
  return params;
}

export function hasActiveLocationFilters(filters: LocationFilterState): boolean {
  return Boolean(
    (filters.minPrice !== undefined && filters.minPrice > 0) ||
      filters.maxPrice !== undefined ||
      filters.type ||
      filters.seats ||
      filters.transmission,
  );
}

export function hasLocationFilterQueryParams(
  getParam: (key: string) => string | null | undefined,
): boolean {
  return LOCATION_FILTER_QUERY_KEYS.some((key) => {
    const val = getParam(key);
    return val != null && val.trim() !== "";
  });
}

/**
 * Build `/api/search` query params strictly scoped to the current location.
 * Keeps `city` (and optional suburb query) locked so filters can never leak out-of-location vehicles.
 */
export function buildLocationSearchApiParams(args: {
  city: string;
  suburbQuery?: string;
  filters: LocationFilterState;
  perPage?: number;
  page?: number;
}): URLSearchParams {
  const params = serializeLocationFiltersToSearchParams(args.filters);
  params.set("city", args.city);
  params.set("locationMode", "specific");
  params.set("locations", args.city);
  if (args.suburbQuery?.trim()) {
    params.set("q", args.suburbQuery.trim());
  }
  params.set("page", String(args.page ?? 1));
  params.set("perPage", String(args.perPage ?? 24));
  return params;
}

/**
 * Pure SEO robots metadata guard for location pages:
 * Base unfiltered URL preserves `baseRobots` (canonical & indexable),
 * while filtered query-param views return `noindex, follow` to prevent duplicate-content bloat.
 */
export function buildLocationRobotsMetadata(
  baseRobots: Metadata["robots"],
  hasFilters: boolean,
): Metadata["robots"] {
  if (!hasFilters) return baseRobots;
  return { index: false, follow: true };
}

/**
 * Format Metadata["robots"] into a standard `<meta name="robots" content="...">` string.
 */
export function formatRobotsContent(robots: Metadata["robots"]): string {
  if (!robots) return "index, follow";
  if (typeof robots === "string") return robots;
  const indexPart = robots.index === false ? "noindex" : "index";
  const followPart = robots.follow === false ? "nofollow" : "follow";
  return `${indexPart}, ${followPart}`;
}

/**
 * Client-side SEO safeguard for static/ISR location shells:
 * Updates `<meta name="robots">` to `noindex, follow` whenever filter query params are active,
 * and restores `defaultRobotsContent` when all filters are cleared.
 * `<link rel="canonical">` is untouched and stays pointing to the base location URL.
 */
export function syncDocumentLocationRobotsMeta(
  hasFilters: boolean,
  defaultRobotsContent = "index, follow",
): void {
  if (typeof document === "undefined") return;
  const desired = hasFilters ? "noindex, follow" : defaultRobotsContent;
  let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "robots";
    document.head.appendChild(meta);
  }
  meta.content = desired;
}
