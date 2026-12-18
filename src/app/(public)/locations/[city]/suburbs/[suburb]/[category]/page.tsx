import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";
import { LocationFilterResults } from "@/components/locations/location-filter-results";
import { SeoCrossLinkingMatrix } from "@/components/pseo/seo-cross-linking-matrix";
import { ReviewCarousel } from "@/components/reviews/review-carousel";
import { formatRobotsContent } from "@/lib/locations/location-filters";
import { searchVehicles } from "@/lib/search/typesense";
import { getPublishedReviews } from "@/lib/data/reviews";
import {
  getCityMeta,
  CITY_META_OVERRIDES,
  slugToCategory,
  categoryToSlug,
  buildBreadcrumbSchema,
  buildItemListSchema,
  serializeSchemas,
  getPublicPageRobots,
  buildCanonicalUrl,
} from "@/lib/seo";
import {
  getSuburbMeta,
  getSuburbsForCity,
  checkVerifiedVendorCoverage,
  getSuburbInventoryDescription,
} from "@/lib/seo/suburbs";
import { MapPin, Car, ChevronRight, ShieldCheck, Compass } from "lucide-react";

export const revalidate = 3600;

function formatFallbackSuburbName(slug: string) {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatCategoryHeadline(category: string, suburbName: string) {
  if (category === "Luxury") return `Luxury Car Hire in ${suburbName}`;
  if (category === "SUV") return `SUV Hire in ${suburbName}`;
  if (category === "Sedan") return `Car Hire in ${suburbName}`;
  return `${category} Hire in ${suburbName}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string; suburb: string; category: string }>;
}): Promise<Metadata> {
  const { city, suburb, category: categorySlug } = await params;
  const citySlug = city.toLowerCase();
  const suburbSlug = suburb.toLowerCase();
  const resolvedCategory = slugToCategory(categorySlug);

  if (!CITY_META_OVERRIDES[citySlug] || !resolvedCategory) {
    return {};
  }

  const cityMeta = getCityMeta(citySlug);
  const curated = getSuburbMeta(citySlug, suburbSlug);
  const displaySuburb = curated?.name || formatFallbackSuburbName(suburbSlug);
  const displayCity = cityMeta.title;
  const state = curated?.state || cityMeta.state || "Australia";

  const [coverage, catSearch] = await Promise.all([
    checkVerifiedVendorCoverage({
      city: citySlug,
      suburbName: displaySuburb,
      postcode: curated?.postcode,
    }),
    searchVehicles("", { city: displayCity, category: resolvedCategory }, { page: 1, perPage: 1 }),
  ]);

  if (!curated && !coverage.hasVerifiedCoverage) {
    return {};
  }

  const headline = formatCategoryHeadline(resolvedCategory, displaySuburb);
  const title = `${headline} (${displayCity}, ${state}) | Hire Car Marketplace`;
  const description = `Compare ${catSearch.total > 0 ? `${catSearch.total} ` : ""}${resolvedCategory.toLowerCase()} rental vehicles near ${displaySuburb}, ${displayCity} ${state} from verified Australian operators with zero booking fees.`;
  const canonicalPath = `/locations/${citySlug}/suburbs/${suburbSlug}/${categoryToSlug(resolvedCategory)}`;

  // Only index suburb-category pages that have real active inventory (no thin pages)
  const robots = getPublicPageRobots({
    isPublished: true,
    isEligible: catSearch.total > 0,
  });

  return {
    title,
    description,
    robots,
    alternates: { canonical: buildCanonicalUrl(canonicalPath) },
    openGraph: {
      title,
      description,
      url: buildCanonicalUrl(canonicalPath),
      type: "website",
    },
  };
}

export default async function SuburbCategoryPage({
  params,
}: {
  params: Promise<{ city: string; suburb: string; category: string }>;
}) {
  const { city, suburb, category: categorySlug } = await params;
  const citySlug = city.toLowerCase();
  const suburbSlug = suburb.toLowerCase();
  const resolvedCategory = slugToCategory(categorySlug);

  if (!CITY_META_OVERRIDES[citySlug] || !resolvedCategory) {
    notFound();
  }

  const curated = getSuburbMeta(citySlug, suburbSlug);
  const displaySuburb = curated?.name || formatFallbackSuburbName(suburbSlug);
  const cityMeta = getCityMeta(citySlug);
  const displayCity = cityMeta.title;
  const state = curated?.state || cityMeta.state || "Australia";

  const coverage = await checkVerifiedVendorCoverage({
    city: citySlug,
    suburbName: displaySuburb,
    postcode: curated?.postcode,
  });

  if (!curated && !coverage.hasVerifiedCoverage) {
    notFound();
  }

  const [localCatSearch, cityReviews] = await Promise.all([
    searchVehicles(
      displaySuburb,
      { city: displayCity, category: resolvedCategory },
      { page: 1, perPage: 24, includeFacets: true },
    ),
    getPublishedReviews({ city: displayCity, limit: 12 }),
  ]);

  const hasDirectLocal = localCatSearch.total > 0;
  const activeSearch = hasDirectLocal
    ? localCatSearch
    : await searchVehicles(
        "",
        { city: displayCity, category: resolvedCategory },
        { page: 1, perPage: 24, includeFacets: true },
      );

  const { vehicles, total, facetCounts } = activeSearch;
  const lowestPrice =
    vehicles.length > 0 ? Math.min(...vehicles.map((v) => v.pricePerDayAud)) : null;

  const pageRobots = getPublicPageRobots({
    isPublished: true,
    isEligible: total > 0,
  });

  const headline = formatCategoryHeadline(resolvedCategory, displaySuburb);
  const canonicalSlug = categoryToSlug(resolvedCategory);
  const nearbySuburbs = getSuburbsForCity(citySlug).filter((s) => s.slug !== suburbSlug);
  const inventoryDescription = getSuburbInventoryDescription({
    hasDirectLocalInventory: hasDirectLocal,
    hasVerifiedCoverage: coverage.hasVerifiedCoverage,
    displayCity,
    displaySuburb,
    total,
  });

  // Data-driven, category+suburb unique intro (no generic boilerplate or fabricated claims)
  const landmarkHighlight =
    curated?.landmarks && curated.landmarks.length > 0
      ? ` Convenient access near ${curated.landmarks.slice(0, 2).join(" and ")}.`
      : "";
  const categoryIntro = `Browse ${total > 0 ? `${total} active ` : ""}${resolvedCategory.toLowerCase()} hire options near ${displaySuburb}, ${displayCity} (${state}). Compare daily and weekly rates directly with verified Australian fleet operators — zero marketplace booking fees.${landmarkHighlight}`;

  const schemas = [
    buildBreadcrumbSchema([
      { name: "Home", path: "/" },
      { name: "Locations", path: "/locations" },
      { name: displayCity, path: `/locations/${citySlug}` },
      { name: displaySuburb, path: `/locations/${citySlug}/suburbs/${suburbSlug}` },
      { name: resolvedCategory, path: `/locations/${citySlug}/suburbs/${suburbSlug}/${canonicalSlug}` },
    ]),
    buildItemListSchema(vehicles.map((v) => v.slug)),
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSchemas(schemas) }}
      />
      <SiteHeader />

      <main>
        {/* Category Hero Banner */}
        <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="mx-auto max-w-7xl">
            <nav className="flex items-center gap-2 text-sm text-slate-400 mb-6 flex-wrap">
              <Link href="/" className="hover:text-white transition-colors">Home</Link>
              <span>/</span>
              <Link href="/locations" className="hover:text-white transition-colors">Locations</Link>
              <span>/</span>
              <Link href={`/locations/${citySlug}`} className="hover:text-white transition-colors">
                {displayCity}
              </Link>
              <span>/</span>
              <Link
                href={`/locations/${citySlug}/suburbs/${suburbSlug}`}
                className="hover:text-white transition-colors"
              >
                {displaySuburb}
              </Link>
              <span>/</span>
              <span className="text-white font-medium">{resolvedCategory}</span>
            </nav>

            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-3xl space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/15 border border-orange-400/30 px-3.5 py-1 text-xs font-semibold text-orange-300 w-fit">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {resolvedCategory} Fleet · {displaySuburb}, {state}
                  </span>
                </div>

                <h1 className="text-3xl font-black text-white sm:text-5xl tracking-tight leading-tight">
                  {headline}
                </h1>

                <p className="text-base text-slate-300 leading-relaxed">{categoryIntro}</p>

                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1">
                    <Car className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
                    <strong className="text-white">{total}</strong> {resolvedCategory.toLowerCase()} listing{total === 1 ? "" : "s"}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    Verified Australian operators
                  </span>
                </div>
              </div>

              {lowestPrice !== null && (
                <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/20 px-6 py-4 text-center shrink-0">
                  <p className="text-xs text-slate-300 uppercase tracking-widest font-semibold mb-1">
                    {resolvedCategory} From
                  </p>
                  <p className="text-3xl font-black text-white">${Math.round(lowestPrice)}</p>
                  <p className="text-xs text-slate-300">AUD / day</p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Filtered Vehicle Grid */}
        <Suspense
          fallback={
            <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
              <p className="text-sm text-slate-500">Loading {resolvedCategory.toLowerCase()} fleet...</p>
            </section>
          }
        >
          <LocationFilterResults
            basePath={`/locations/${citySlug}/suburbs/${suburbSlug}/${canonicalSlug}`}
            locationLabel={`${resolvedCategory}s near ${displaySuburb}`}
            searchCity={displayCity}
            suburbQuery={hasDirectLocal ? displaySuburb : undefined}
            heading={`${resolvedCategory} Vehicles near ${displaySuburb}`}
            subheading={inventoryDescription}
            initialVehicles={vehicles}
            initialTotal={total}
            initialFacetCounts={facetCounts}
            baseRobotsContent={formatRobotsContent(pageRobots)}
            priorityCount={3}
            showViewAllOver24={false}
            showRefineInSearchLink={false}
            unfilteredEmptyTitle={`No ${resolvedCategory.toLowerCase()} vehicles listed near ${displaySuburb} yet`}
            unfilteredEmptyDescription={`Browse all available vehicles in ${displaySuburb} or across Greater ${displayCity}.`}
            unfilteredEmptyHref={`/locations/${citySlug}/suburbs/${suburbSlug}`}
            unfilteredEmptyLabel={`View all cars in ${displaySuburb}`}
          />
        </Suspense>

        {/* Published Reviews Carousel */}
        {cityReviews.reviews.length > 0 && (
          <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 border-t border-slate-200">
            <ReviewCarousel
              reviews={cityReviews.reviews}
              heading={`Customer reviews in ${displayCity}`}
              averageRating={cityReviews.averageRating}
              totalCount={cityReviews.count}
            />
          </section>
        )}

        {/* Suburb & Nearby Discovery */}
        <section className="bg-white border-t border-slate-200 py-10 px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-5xl space-y-6">
            {curated?.landmarks && curated.landmarks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-bold text-slate-900">Key Areas in {displaySuburb}:</span>
                {curated.landmarks.map((landmark) => (
                  <span
                    key={landmark}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1"
                  >
                    <Compass className="h-3 w-3 text-[#ea580c]" aria-hidden="true" />
                    {landmark}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Link
                href={`/locations/${citySlug}/suburbs/${suburbSlug}`}
                className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-xs font-bold text-[#ea580c] hover:bg-orange-100 transition-colors"
              >
                All vehicles in {displaySuburb}
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href={`/locations/${citySlug}/${canonicalSlug}`}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-[#ea580c] transition-colors"
              >
                All {resolvedCategory} hire in {displayCity}
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
              {nearbySuburbs.slice(0, 6).map((sub) => (
                <Link
                  key={sub.slug}
                  href={`/locations/${citySlug}/suburbs/${sub.slug}/${canonicalSlug}`}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-[#ea580c] transition-colors"
                >
                  {resolvedCategory} hire {sub.name}
                  <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                </Link>
              ))}
            </div>
          </div>
        </section>

        <SeoCrossLinkingMatrix currentCity={displayCity} />
      </main>

      <SiteFooter />
    </div>
  );
}
