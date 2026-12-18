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
  organization_id?: string | null;
  is_deleted?: boolean | null;
  is_public?: boolean | null;
  branches: { city: string; state: string; status: string; is_deleted?: boolean | null } | null;
};

const getCachedApprovedVehiclesWithBranches = unstable_cache(
  async (): Promise<VehicleRow[]> => {
    const supabase = createAdminClient();
    let res = await supabase
      .from("vehicles")
      .select("category, organization_id, is_deleted, is_public, branches!inner(city, state, status, is_deleted)")
      .eq("status", "approved")
      .eq("branches.status", "approved");

    if (res.error) {
      res = (await supabase
        .from("vehicles")
        .select("category, organization_id, branches!inner(city, state, status)")
        .eq("status", "approved")
        .eq("branches.status", "approved")) as typeof res;
    }

    const base = ((res.data ?? []) as unknown as VehicleRow[]).filter(
      (v) => v.is_deleted !== true && v.is_public !== false && v.branches?.is_deleted !== true,
    );
    const orgIds = base.map((v) => v.organization_id).filter((id): id is string => Boolean(id));
    const activeOrgIds = orgIds.length > 0 ? await getActiveSubscribedOrgIds(supabase, orgIds) : null;

    return activeOrgIds
      ? base.filter((v) => !v.organization_id || activeOrgIds.has(v.organization_id))
      : base;
  },
  ["approved-vehicles-branches-v2"],
  { revalidate: 3600, tags: ["vehicles", "public"] } // Cache for 1 hour
);

const getCachedBranchCounts = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("branches")
      .select("city, state, organization_id")
      .eq("status", "approved");
    return data;
  },
  ["approved-branches"],
  { revalidate: 3600 }
);

export type CityInventory = {
  city: string;
  state: string;
  slug: string;
  vehicleCount: number;
  operatorCount: number;
};

export async function getCitiesWithCounts(): Promise<CityInventory[]> {
  const [branchCounts, vehicles] = await Promise.all([
    getCachedBranchCounts(),
    getCachedApprovedVehiclesWithBranches(),
  ]);

  const cityMap = new Map<
    string,
    { city: string; state: string; vehicleCount: number; operators: Set<string> }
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
      });
    }
    const entry = cityMap.get(key)!;
    entry.vehicleCount += 1;
    if (!entry.state && branch.state) entry.state = branch.state;
  }

  branchCounts?.forEach((b) => {
    const key = b.city.toLowerCase();
    if (!cityMap.has(key)) {
      cityMap.set(key, {
        city: b.city,
        state: b.state ?? "",
        vehicleCount: 0,
        operators: new Set(),
      });
    }
    cityMap.get(key)!.operators.add(b.organization_id);
  });

  return Array.from(cityMap.values())
    .map((c) => ({
      city: c.city,
      state: c.state,
      slug: cityToSlug(c.city),
      vehicleCount: c.vehicleCount,
      operatorCount: c.operators.size,
    }))
    .sort((a, b) => b.vehicleCount - a.vehicleCount);
}

export async function getCategoryCounts(): Promise<{ category: string; slug: string; count: number }[]> {
  const vehicles = await getCachedApprovedVehiclesWithBranches();
  const counts = new Map<string, number>();

  for (const v of vehicles) {
    if (!v.category) continue;
    counts.set(v.category, (counts.get(v.category) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([cat, count]) => ({
      category: cat,
      slug: categoryToSlug(cat),
      count,
    }))
    .sort((a, b) => b.count - a.count);
}

export async function getCityCategoryCombos(): Promise<
  { city: string; citySlug: string; category: string; categorySlug: string; count: number }[]
> {
  const vehicles = await getCachedApprovedVehiclesWithBranches();
  const comboMap = new Map<
    string,
    { city: string; citySlug: string; category: string; categorySlug: string; count: number }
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
      });
    }
    comboMap.get(key)!.count += 1;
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

export async function getIndexableSitemapUrls() {
  const [cities, categories, combos] = await Promise.all([
    getCitiesWithCounts(),
    getCategoryCounts(),
    getCityCategoryCombos(),
  ]);

  const cityUrls = cities
    .filter((c) => isIndexableCity(c.vehicleCount))
    .map((c) => `/locations/${c.slug}`);

  const categoryUrls = categories
    .filter((c) => isIndexableCategoryNational(c.count))
    .map((c) => `/categories/${c.slug}`);

  const cityCategoryUrls = combos
    .filter((c) => isIndexableCityCategory(c.count))
    .map((c) => `/locations/${c.citySlug}/${c.categorySlug}`);

  const airportUrls = cities
    .filter((c) => c.vehicleCount > 0)
    .map((c) => `/locations/${c.slug}/airport`);

  // Hardcode intents for now
  const intentUrls = ["wedding", "long-term", "under-25", "cheap"].map(
    (intent) => `/car-hire/${intent}`
  );

  // Curated metropolitan suburb URLs for Sydney, Melbourne, and Perth
  const suburbUrls: string[] = getAllCuratedSuburbs().map(
    (sub) => `/locations/${sub.parentCitySlug}/suburbs/${sub.slug}`,
  );

  return {
    cityUrls,
    categoryUrls,
    cityCategoryUrls,
    airportUrls,
    intentUrls,
    suburbUrls,
  };
}
