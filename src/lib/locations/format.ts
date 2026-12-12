import { slugify } from "@/lib/slug";

export interface BranchLocationLike {
  name?: string | null;
  city?: string | null;
  state?: string | null;
  suburb?: string | null;
}

/**
 * Formats a branch location consistently across Vendor Fleet and Public Detail views.
 * Examples:
 * - { suburb: "Liverpool", city: "Sydney" } -> "Liverpool (Sydney)"
 * - { name: "Liverpool", suburb: null, city: "Sydney" } -> "Liverpool (Sydney)"
 * - { suburb: "Sydney", city: "Sydney" } -> "Sydney"
 */
export function formatBranchDisplayLocation(
  branch: BranchLocationLike | null | undefined,
  fallbackCity?: string | null,
): string {
  const city = branch?.city?.trim() || fallbackCity?.trim() || "";
  const locality = branch?.suburb?.trim() || branch?.name?.trim() || "";

  if (locality && city) {
    const localityLower = locality.toLowerCase();
    const cityLower = city.toLowerCase();
    if (localityLower === cityLower) {
      return city;
    }
    if (localityLower.includes(cityLower)) {
      return locality;
    }
    return `${locality} (${city})`;
  }

  return city || locality;
}

/**
 * Formats branch location paired with state (e.g. "Liverpool (Sydney), NSW").
 */
export function formatBranchCityState(
  branch: BranchLocationLike | null | undefined,
  fallbackCity?: string | null,
): string {
  const display = formatBranchDisplayLocation(branch, fallbackCity);
  const state = branch?.state?.trim() || "";
  return [display, state].filter(Boolean).join(", ");
}

/**
 * Resolves the breadcrumb locality item from a branch, prioritizing branch.suburb
 * so public breadcrumbs preserve suburb context (e.g. "Locations > Liverpool > People Mover").
 */
export function getBranchBreadcrumbLocality(
  branch: BranchLocationLike | null | undefined,
  fallbackCity?: string | null,
): {
  label: string;
  path: string;
  citySlug: string | null;
  suburbSlug: string | null;
} | null {
  const city = branch?.city?.trim() || fallbackCity?.trim() || "";
  const suburb = branch?.suburb?.trim() || "";
  const citySlug = city ? slugify(city) : null;

  if (!citySlug && !suburb) {
    return null;
  }

  if (
    suburb &&
    citySlug &&
    suburb.toLowerCase() !== city.toLowerCase()
  ) {
    const suburbSlug = slugify(suburb);
    return {
      label: suburb,
      path: `/locations/${citySlug}/suburbs/${suburbSlug}`,
      citySlug,
      suburbSlug,
    };
  }

  if (citySlug && city) {
    return {
      label: city,
      path: `/locations/${citySlug}`,
      citySlug,
      suburbSlug: null,
    };
  }

  return null;
}
