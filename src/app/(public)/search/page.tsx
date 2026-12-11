import { SearchClient } from "./search-client";
import { searchVehicles } from "@/lib/search/typesense";
import { parseFiltersFromSearchParams } from "@/lib/search/filter-engine";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;

  const getParam = (key: string): string | undefined => {
    const val = params[key];
    return typeof val === "string" ? val : Array.isArray(val) ? val[0] : undefined;
  };

  const q = getParam("q") ?? "";
  const filters = parseFiltersFromSearchParams(getParam);
  const page = parseInt(getParam("page") ?? "1", 10);
  const perPage = parseInt(getParam("perPage") ?? "20", 10);

  let results;
  try {
    results = await searchVehicles(q, filters, {
      page: isNaN(page) || page < 1 ? 1 : page,
      perPage: isNaN(perPage) || perPage < 1 ? 20 : perPage,
      sortBy: "price_per_day_aud:asc",
      includeFacets: true,
    });
  } catch (err) {
    console.error("Search Server Component Error:", err);
    results = { vehicles: [], total: 0, facetCounts: {} };
  }

  return (
    <>
      <SiteHeader />
      <SearchClient
        initialVehicles={results.vehicles}
        initialTotal={results.total}
        initialFacetCounts={results.facetCounts || {}}
      />
      <SiteFooter />
    </>
  );
}
