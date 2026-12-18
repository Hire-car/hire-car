import {
  VEHICLE_CATEGORIES,
  categoryToSlug,
  isCategorySlug,
  type VehicleCategory,
} from "@/lib/seo/categories";
import { cityToSlug } from "@/lib/seo/slugs";

export interface LocationVehicleTypeItem {
  category: VehicleCategory;
  categorySlug: string;
  href: string;
  label: string;
  count: number;
}

const NORMALIZED_CANONICAL_LOOKUP = new Map<string, VehicleCategory>(
  VEHICLE_CATEGORIES.map((category) => [normalizeCategoryKey(category), category]),
);

/**
 * Generic non-canonical labels that must ALWAYS be excluded from the Vehicle Types
 * directory and NEVER mapped to Sedan, SUV, or any other specific category.
 */
const EXCLUDED_GENERIC_CATEGORIES = new Set<string>([
  "car",
  "cars",
  "generic car",
  "standard car",
  "vehicle",
  "vehicles",
]);

function normalizeCategoryKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Resolves a raw database/facet category string to a canonical `VehicleCategory`
 * from `src/lib/seo/categories.ts`.
 *
 * Mirrors `categoryMatches()` in `src/lib/search/filter-engine.ts` for legacy
 * aliases (notably `"Sports"` -> `"Sports car"`, producing `/sports-car`).
 * Explicitly excludes generic `"Car"` / `"Cars"` and rejects any unrecognized
 * value by returning `null` so invalid or unsupported categories are never emitted.
 */
export function resolveCanonicalVehicleCategory(rawCategory: string): VehicleCategory | null {
  if (!rawCategory || typeof rawCategory !== "string") {
    return null;
  }

  const normalized = normalizeCategoryKey(rawCategory);
  if (!normalized || EXCLUDED_GENERIC_CATEGORIES.has(normalized)) {
    return null;
  }

  if (normalized === "sports" || normalized === "sports car") {
    return "Sports car";
  }

  return NORMALIZED_CANONICAL_LOOKUP.get(normalized) ?? null;
}

/**
 * Natural Australian English ("hire", never "rental") anchor text for a
 * city-scoped vehicle type link.
 */
export function formatLocationVehicleTypeLabel(
  category: VehicleCategory,
  displayCity: string,
): string {
  const cleanCity = displayCity.trim();
  if (category === "Luxury") {
    return `Luxury car hire in ${cleanCity}`;
  }
  return `${category} hire in ${cleanCity}`;
}

/**
 * Builds the sorted, deduplicated, inventory-gated list of canonical Vehicle Types
 * for a city location page directly from `searchVehicles().facetCounts.category`.
 *
 * - Excludes zero-inventory and unrecognized non-canonical categories.
 * - Merges case variants and known legacy aliases (e.g. "Sports" + "Sports car").
 * - Sorts descending by eligible vehicle count (deterministic alphabetical tie-break).
 * - Uses canonical `cityToSlug()` and `categoryToSlug()` helpers exclusively.
 */
export function buildLocationVehicleTypeItems(input: {
  citySlug: string;
  displayCity: string;
  facetCategoryCounts?: Record<string, number> | null;
}): LocationVehicleTypeItem[] {
  const { citySlug, displayCity, facetCategoryCounts } = input;
  if (!facetCategoryCounts) {
    return [];
  }

  const normalizedCitySlug = cityToSlug(citySlug || displayCity);
  const cleanDisplayCity = displayCity.trim();
  if (!normalizedCitySlug || !cleanDisplayCity) {
    return [];
  }

  const aggregated = new Map<VehicleCategory, number>();

  for (const [rawCategory, rawCount] of Object.entries(facetCategoryCounts)) {
    if (typeof rawCount !== "number" || !Number.isFinite(rawCount) || rawCount <= 0) {
      continue;
    }

    const canonical = resolveCanonicalVehicleCategory(rawCategory);
    if (!canonical) {
      continue;
    }

    const slug = categoryToSlug(canonical);
    if (!isCategorySlug(slug)) {
      continue;
    }

    aggregated.set(canonical, (aggregated.get(canonical) ?? 0) + Math.floor(rawCount));
  }

  return Array.from(aggregated.entries())
    .filter(([, count]) => count > 0)
    .map(([category, count]) => {
      const categorySlug = categoryToSlug(category);
      return {
        category,
        categorySlug,
        href: `/locations/${normalizedCitySlug}/${categorySlug}`,
        label: formatLocationVehicleTypeLabel(category, cleanDisplayCity),
        count,
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
