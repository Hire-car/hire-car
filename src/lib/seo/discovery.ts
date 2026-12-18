import { createAdminClient } from "@/lib/supabase/admin";
import { unstable_cache } from "next/cache";
import { getActiveSubscribedOrgIds } from "@/lib/billing/subscription-visibility";
import { categoryToSlug, type VehicleCategory } from "./categories";
import { cityToSlug } from "./slugs";
import {
  isIndexableCity,
  isIndexableCityCategory,
  isIndexableCategoryNational,
} from "./guards";
import { getAllCuratedSuburbs } from "./suburbs";

type VehicleRow = {
  category: string;
  updated_at?: string | null;
  organization_id?: string | null;
  is_deleted?: boolean | null;
  is_public?: boolean | null;
  branches: {
    city: string;
    state: string;
    status: string;
    is_deleted?: boolean | null;
  } | null;
  organizations?: {
    status?: string | null;
  } | null;
};

const STABLE_FALLBACK_DATE = "2025-06-01T00:00:00Z";

function maxIsoDate(a: string | null | undefined, b: string | null | undefined): string {
  if (!a) return b || STABLE_FALLBACK_DATE;
  if (!b) return a;
  return a > b ? a : b;
}

const getCachedApprovedVehiclesWithBranches = unstable_cache(
  async (): Promise<VehicleRow[]> => {
    const supabase = createAdminClient();
    let res = await supabase
      .from("vehicles")
      .select(
        "category, updated_at, organization_id, is_deleted, is_public, branches!inner(city, state, status, is_deleted), organizations!inner(status)",
      )
      .eq("status", "approved")
      .eq("branches.status", "approved")
      .eq("organizations.status", "approved");

    if (res.error) {
      res = (await supabase
        .from("vehicles")
        .select("category, updated_at, organization_id, branches!inner(city, state, status)")
        .eq("status", "approved")
        .eq("branches.status", "approved")) as typeof res;
    }

    const base = ((res.data ?? []) as unknown as VehicleRow[]).filter(
      (v) =>
        v.is_deleted !== true &&
        v.is_public !== false &&
        v.branches?.is_deleted !== true &&
        (!v.organizations?.status || v.organizations.status === "approved"),
    );
    const orgIds = base.map((v) => v.organization_id).filter((id): id is string => Boolean(id));
    const activeOrgIds = orgIds.length > 0 ? await getActiveSubscribedOrgIds(supabase, orgIds) : null;

    return activeOrgIds
      ? base.filter((v) => !v.organization_id || activeOrgIds.has(v.organization_id))
      : base;
  },
  ["approved-vehicles-branches-v2"],
  { revalidate: 3600, tags: ["vehicles", "branches", "seo-discovery", "public"] },
);

const getCachedBranchCounts = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    let { data, error } = await supabase
      .from("branches")
      .select("city, state, organization_id, is_deleted, updated_at, organizations!inner(status)")
      .eq("status", "approved")
      .eq("organizations.status", "approved");

    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        error.message.includes("is_deleted"))
    ) {
      const legacy = await supabase
        .from("branches")
        .select("city, state, organization_id")
        .eq("status", "approved");
      data = legacy.data as typeof data;
      error = legacy.error;
    }

    return (data ?? []).filter(
      (b) => (b as { is_deleted?: boolean | null }).is_deleted !== true,
    );
  },
  ["approved-branches-v2"],
  { revalidate: 3600, tags: ["branches", "vendors", "seo-discovery"] },
);

export type CityInventory = {
  city: string;
  state: string;
  slug: string;
  vehicleCount: number;
  operatorCount: number;
  lastModified: string;
};

export async function getCitiesWithCounts(): Promise<CityInventory[]> {
  const [branchCounts, vehicles] = await Promise.all([
    getCachedBranchCounts(),
    getCachedApprovedVehiclesWithBranches(),
  ]);

  const cityMap = new Map<
    string,
    {
      city: string;
      state: string;
      vehicleCount: number;
      operators: Set<string>;
      lastModified: string;
    }
  >();

  for (const v of vehicles) {
    const branch = v.branches;
    if (!branch?.city) continue;
    const key = branch.city.toLowerCase();
    if (!cityMap.has(key)) {
      cityMap.set(key, {
        city: branch.city,
        state: branch.state ?? "",
        vehicleCount: 0,
        operators: new Set(),
        lastModified: v.updated_at || STABLE_FALLBACK_DATE,
      });
    }
    const entry = cityMap.get(key)!;
    entry.vehicleCount += 1;
    entry.lastModified = maxIsoDate(entry.lastModified, v.updated_at);
    if (!entry.state && branch.state) entry.state = branch.state;
  }

  branchCounts?.forEach((b) => {
    const key = b.city.toLowerCase();
    const branchUpdated = (b as { updated_at?: string | null }).updated_at;
    if (!cityMap.has(key)) {
      cityMap.set(key, {
        city: b.city,
        state: b.state ?? "",
        vehicleCount: 0,
        operators: new Set(),
        lastModified: branchUpdated || STABLE_FALLBACK_DATE,
      });
    }
    const entry = cityMap.get(key)!;
    entry.operators.add(b.organization_id);
    entry.lastModified = maxIsoDate(entry.lastModified, branchUpdated);
  });

  return Array.from(cityMap.values())
    .map((c) => ({
      city: c.city,
      state: c.state,
      slug: cityToSlug(c.city),
      vehicleCount: c.vehicleCount,
      operatorCount: c.operators.size,
      lastModified: c.lastModified,
    }))
    .sort((a, b) => b.vehicleCount - a.vehicleCount);
}

export async function getCategoryCounts(): Promise<
  { category: string; slug: string; count: number; lastModified: string }[]
> {
  const vehicles = await getCachedApprovedVehiclesWithBranches();
  const counts = new Map<string, { count: number; lastModified: string }>();

  for (const v of vehicles) {
    if (!v.category) continue;
    const existing = counts.get(v.category);
    if (!existing) {
      counts.set(v.category, {
        count: 1,
        lastModified: v.updated_at || STABLE_FALLBACK_DATE,
      });
    } else {
      existing.count += 1;
      existing.lastModified = maxIsoDate(existing.lastModified, v.updated_at);
    }
  }

  return Array.from(counts.entries())
    .map(([cat, info]) => ({
      category: cat,
      slug: categoryToSlug(cat),
      count: info.count,
      lastModified: info.lastModified,
    }))
    .sort((a, b) => b.count - a.count);
}

export async function getCityCategoryCombos(): Promise<
  {
    city: string;
    citySlug: string;
    category: string;
    categorySlug: string;
    count: number;
    lastModified: string;
  }[]
> {
  const vehicles = await getCachedApprovedVehiclesWithBranches();
  const comboMap = new Map<
    string,
    {
      city: string;
      citySlug: string;
      category: string;
      categorySlug: string;
      count: number;
      lastModified: string;
    }
  >();

  for (const v of vehicles) {
    const branch = v.branches;
    if (!branch?.city || !v.category) continue;
    const key = `${branch.city.toLowerCase()}|${v.category}`;
    if (!comboMap.has(key)) {
      comboMap.set(key, {
        city: branch.city,
        citySlug: cityToSlug(branch.city),
        category: v.category,
        categorySlug: categoryToSlug(v.category),
        count: 0,
        lastModified: v.updated_at || STABLE_FALLBACK_DATE,
      });
    }
    const entry = comboMap.get(key)!;
    entry.count += 1;
    entry.lastModified = maxIsoDate(entry.lastModified, v.updated_at);
  }

  return Array.from(comboMap.values()).sort((a, b) => b.count - a.count);
}

export async function getTopCitiesForCategory(
  category: VehicleCategory,
  limit = 8,
): Promise<{ city: string; citySlug: string; count: number }[]> {
  const combos = await getCityCategoryCombos();
  return combos
    .filter((c) => c.category === category)
    .slice(0, limit)
    .map((c) => ({ city: c.city, citySlug: c.citySlug, count: c.count }));
}

export const SUBURB_BANNER_CATEGORIES = ["Sedan", "SUV", "Van", "Luxury"] as const;

export async function getIndexableSitemapUrls() {
  const [cities, categories, combos] = await Promise.all([
    getCitiesWithCounts(),
    getCategoryCounts(),
    getCityCategoryCombos(),
  ]);

  const cityBySlug = new Map(cities.map((c) => [c.slug, c]));
  const lastModByPath = new Map<string, string>();
  let latestInventoryDate = STABLE_FALLBACK_DATE;

  for (const c of cities) {
    latestInventoryDate = maxIsoDate(latestInventoryDate, c.lastModified);
  }

  const cityUrls = cities
    .filter((c) => isIndexableCity(c.vehicleCount))
    .map((c) => {
      const path = `/locations/${c.slug}`;
      lastModByPath.set(path, c.lastModified);
      return path;
    });

  const categoryUrls = categories
    .filter((c) => isIndexableCategoryNational(c.count))
    .map((c) => {
      const path = `/categories/${c.slug}`;
      lastModByPath.set(path, c.lastModified);
      return path;
    });

  const cityCategoryUrls = combos
    .filter((c) => isIndexableCityCategory(c.count))
    .map((c) => {
      const path = `/locations/${c.citySlug}/${c.categorySlug}`;
      lastModByPath.set(path, c.lastModified);
      return path;
    });

  const airportUrls = cities
    .filter((c) => c.vehicleCount > 0)
    .map((c) => {
      const path = `/locations/${c.slug}/airport`;
      lastModByPath.set(path, c.lastModified);
      return path;
    });

  const intentUrls = ["wedding", "long-term", "under-25", "cheap"].map((intent) => {
    const path = `/car-hire/${intent}`;
    lastModByPath.set(path, latestInventoryDate);
    return path;
  });

  // Include curated suburbs ONLY when their metropolitan city has active inventory
  // so noindex zero-inventory pages never enter the XML sitemap.
  const curatedSuburbs = getAllCuratedSuburbs();
  const activeSuburbs = curatedSuburbs.filter((sub) => {
    const cityInfo = cityBySlug.get(sub.parentCitySlug);
    return (cityInfo?.vehicleCount ?? 0) > 0;
  });

  const suburbUrls: string[] = activeSuburbs.map((sub) => {
    const path = `/locations/${sub.parentCitySlug}/suburbs/${sub.slug}`;
    const cityInfo = cityBySlug.get(sub.parentCitySlug);
    lastModByPath.set(path, cityInfo?.lastModified || latestInventoryDate);
    return path;
  });

  // Data-driven suburb category pages (only where city+category has active vehicles > 0)
  const combosByCityCat = new Map(
    combos.map((c) => [`${c.citySlug}|${c.categorySlug}`, c]),
  );
  const suburbCategoryUrls: string[] = [];
  for (const sub of activeSuburbs) {
    for (const cat of SUBURB_BANNER_CATEGORIES) {
      const catSlug = categoryToSlug(cat);
      const combo = combosByCityCat.get(`${sub.parentCitySlug}|${catSlug}`);
      if (combo && combo.count > 0) {
        const path = `/locations/${sub.parentCitySlug}/suburbs/${sub.slug}/${catSlug}`;
        lastModByPath.set(path, combo.lastModified);
        suburbCategoryUrls.push(path);
      }
    }
  }

  return {
    cityUrls,
    categoryUrls,
    cityCategoryUrls,
    airportUrls,
    intentUrls,
    suburbUrls,
    suburbCategoryUrls,
    lastModByPath,
    latestInventoryDate,
  };
}
