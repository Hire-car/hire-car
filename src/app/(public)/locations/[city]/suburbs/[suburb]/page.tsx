import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";
import { LocationFilterResults } from "@/components/locations/location-filter-results";
import { SuburbCategoryBanners } from "@/components/locations/suburb-category-banners";
import { ReviewCarousel } from "@/components/reviews/review-carousel";
import { SeoCrossLinkingMatrix } from "@/components/pseo/seo-cross-linking-matrix";
import { formatRobotsContent } from "@/lib/locations/location-filters";
import { searchVehicles } from "@/lib/search/typesense";
import { getPublishedReviews } from "@/lib/data/reviews";
import { SUBURB_BANNER_CATEGORIES } from "@/lib/seo/discovery";
import {
  getCityMeta,
  buildBreadcrumbSchema,
  buildItemListSchema,
  buildFaqSchema,
  serializeSchemas,
  CITY_META_OVERRIDES,
} from "@/lib/seo";
import {
  getSuburbMeta,
  getSuburbsForCity,
  evaluateSuburbIndexing,
  checkVerifiedVendorCoverage,
  getSuburbInventoryDescription,
  getSuburbLocalContext,
  getSuburbFaqs,
} from "@/lib/seo/suburbs";
import { MapPin, ShieldCheck, Compass, CheckCircle2, ChevronRight, Car, Plus, Minus } from "lucide-react";

function formatFallbackSuburbName(slug: string) {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string; suburb: string }>;
}): Promise<Metadata> {
  const { city, suburb } = await params;
  const isCityValid = Boolean(CITY_META_OVERRIDES[city.toLowerCase()]);
  if (!isCityValid) {
    return {};
  }
  const cityMeta = getCityMeta(city);
  const curated = getSuburbMeta(city, suburb);

  const displaySuburb = curated?.name || formatFallbackSuburbName(suburb);
  const displayCity = cityMeta.title;
  const state = curated?.state || cityMeta.state || "Australia";

  // Evaluate local inventory and verified service coverage separately from metropolitan inventory
  const coverage = await checkVerifiedVendorCoverage({
    city,
    suburbName: displaySuburb,
    postcode: curated?.postcode,
  });

  if (!curated && !coverage.hasVerifiedCoverage) {
    return {};
  }

  const title = curated?.title || `Car Hire ${displaySuburb} (${displayCity}, ${state}) | Hire Car Marketplace`;
  const description =
    curated?.metaDescription ||
    `Looking for car hire in ${displaySuburb}, ${displayCity}? Compare verified local Australian rental operators and book direct with zero marketplace fees.`;

  const localSearch = await searchVehicles(
    displaySuburb,
    { city: displayCity },
    { page: 1, perPage: 1 },
  );

  const metroSearch = await searchVehicles(
    "",
    { city: displayCity },
    { page: 1, perPage: 1 },
  );

  // Do not index an empty suburb page merely because other vehicles exist elsewhere in the city
  const robots = evaluateSuburbIndexing({
    localInventoryCount: localSearch.total,
    hasVerifiedCoverage: coverage.hasVerifiedCoverage,
    metroInventoryCount: metroSearch.total,
  });

  return {
    title,
    description,
    robots,
    alternates: { canonical: `/locations/${city}/suburbs/${suburb}` },
    openGraph: {
      title,
      description,
      url: `/locations/${city}/suburbs/${suburb}`,
      type: "website",
    },
  };
}

export default async function SuburbCarHirePage({
  params,
}: {
  params: Promise<{ city: string; suburb: string }>;
}) {
  const { city, suburb } = await params;
  const isCityValid = Boolean(CITY_META_OVERRIDES[city.toLowerCase()]);
  const curated = getSuburbMeta(city, suburb);
  const displaySuburb = curated?.name || formatFallbackSuburbName(suburb);

  // Verify branch coverage and prioritize local inventory
  const coverage = await checkVerifiedVendorCoverage({
    city,
    suburbName: displaySuburb,
    postcode: curated?.postcode,
  });

  if (!isCityValid || (!curated && !coverage.hasVerifiedCoverage)) {
    notFound();
  }

  const cityMeta = getCityMeta(city);
  const displayCity = cityMeta.title;
  const state = curated?.state || cityMeta.state || "Australia";

  // Prioritize inventory matching this specific suburb; fall back to metropolitan fleet
  const [localSearch, cityReviews] = await Promise.all([
    searchVehicles(
      displaySuburb,
      { city: displayCity },
      { page: 1, perPage: 24, includeFacets: true },
    ),
    getPublishedReviews({ city: displayCity, limit: 12 }),
  ]);

  const hasDirectLocalInventory = localSearch.total > 0;
  const metroSearch = hasDirectLocalInventory
    ? null
    : await searchVehicles("", { city: displayCity }, { page: 1, perPage: 24, includeFacets: true });
  const activeSearch = hasDirectLocalInventory ? localSearch : metroSearch!;
  const { vehicles, total, facetCounts } = activeSearch;
  const lowestPrice =
    vehicles.length > 0 ? Math.min(...vehicles.map((v) => v.pricePerDayAud)) : null;

  // Data-driven category banners: only display categories with active live inventory > 0
  const categoryBannerItems = SUBURB_BANNER_CATEGORIES.map((cat) => ({
    category: cat,
    count:
      facetCounts?.category?.[cat] ??
      vehicles.filter((v) => v.category.toLowerCase() === cat.toLowerCase()).length,
  })).filter((c) => c.count > 0);
  const suburbRobots = evaluateSuburbIndexing({
    localInventoryCount: localSearch.total,
    hasVerifiedCoverage: coverage.hasVerifiedCoverage,
    metroInventoryCount: metroSearch ? metroSearch.total : localSearch.total,
  });

  const inventoryDescription = getSuburbInventoryDescription({
    hasDirectLocalInventory,
    hasVerifiedCoverage: coverage.hasVerifiedCoverage,
    displayCity,
    displaySuburb,
    total,
  });

  const h1 = curated?.h1 || `Car Hire in ${displaySuburb}, ${displayCity} ${state}`;
  const introCopy =
    curated?.introCopy ||
    (coverage.hasVerifiedCoverage
      ? `Find the perfect rental vehicle near ${displaySuburb} in Greater ${displayCity}. Book directly with verified local Australian operators and avoid hidden broker markups.`
      : `Browse rental vehicles available across Greater ${displayCity} near ${displaySuburb}. Book directly with verified Australian operators with zero marketplace fees.`);

  const localContext = getSuburbLocalContext({
    curatedContext: curated?.localContext,
    displayCity,
    displaySuburb,
    state,
    hasVerifiedCoverage: coverage.hasVerifiedCoverage,
  });

  const faqs = getSuburbFaqs({
    displaySuburb,
    displayCity,
    state,
    hasVerifiedCoverage: coverage.hasVerifiedCoverage,
  });

  const nearbySuburbs = getSuburbsForCity(city).filter((s) => s.slug !== suburb);

  const schemas = [
    buildBreadcrumbSchema([
      { name: "Home", path: "/" },
      { name: "Locations", path: "/locations" },
      { name: displayCity, path: `/locations/${city}` },
      { name: displaySuburb, path: `/locations/${city}/suburbs/${suburb}` },
    ]),
    buildItemListSchema(vehicles.map((v) => v.slug)),
    buildFaqSchema(faqs),
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSchemas(schemas) }}
      />
      <SiteHeader />

      <main>
        {/* HERO SECTION */}
        <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="mx-auto max-w-7xl">
            <nav className="flex items-center gap-2 text-sm text-slate-400 mb-6 flex-wrap">
              <Link href="/" className="hover:text-white transition-colors">
                Home
              </Link>
              <span>/</span>
              <Link href="/locations" className="hover:text-white transition-colors">
                Locations
              </Link>
              <span>/</span>
              <Link href={`/locations/${city}`} className="hover:text-white transition-colors">
                {displayCity}
              </Link>
              <span>/</span>
              <span className="text-white font-medium">{displaySuburb}</span>
            </nav>

            <div className="rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-sm p-6 sm:p-8 lg:p-10">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                <div className="flex flex-col gap-4 max-w-3xl">
                  <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/15 border border-orange-400/30 px-3.5 py-1 text-xs font-semibold text-orange-300 w-fit">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {coverage.hasVerifiedCoverage
                        ? `Verified Local Operators · ${displaySuburb}, ${state}`
                        : `Greater ${displayCity} Fleet · ${state}`}
                    </span>
                  </div>
                  <h1 className="text-3xl font-black text-white sm:text-5xl tracking-tight leading-tight">
                    {h1}
                  </h1>
                  <p className="text-base text-slate-300 leading-relaxed">
                    {introCopy}
                  </p>

                  {curated?.landmarks && curated.landmarks.length > 0 && (
                    <div className="flex items-center gap-2 pt-1 flex-wrap text-xs text-slate-300">
                      <span className="font-semibold text-slate-200">Key Areas:</span>
                      {curated.landmarks.map((landmark) => (
                        <span
                          key={landmark}
                          className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-2.5 py-1"
                        >
                          <Compass className="h-3 w-3 text-orange-400" aria-hidden="true" />
                          {landmark}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {total > 0 && lowestPrice !== null && (
                  <div className="rounded-2xl bg-white/10 border border-white/20 px-6 py-4 text-center shrink-0">
                    <p className="text-xs text-slate-300 uppercase tracking-widest font-semibold mb-1">From</p>
                    <p className="text-3xl font-black text-white">${Math.round(lowestPrice)}</p>
                    <p className="text-xs text-slate-300">AUD / day · {total} available</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* DATA-DRIVEN CATEGORY DISCOVERY BANNERS */}
        <SuburbCategoryBanners
          citySlug={city.toLowerCase()}
          suburbSlug={suburb.toLowerCase()}
          suburbName={displaySuburb}
          categories={categoryBannerItems}
        />

        {/* VEHICLE LISTINGS SECTION */}
        <Suspense
          fallback={
            <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
              <h2 className="text-xl font-bold text-slate-900">
                Available Vehicles near {displaySuburb}
              </h2>
            </section>
          }
        >
          <LocationFilterResults
            basePath={`/locations/${city}/suburbs/${suburb}`}
            locationLabel={displaySuburb}
            searchCity={displayCity}
            suburbQuery={hasDirectLocalInventory ? displaySuburb : undefined}
            heading={`Available Vehicles near ${displaySuburb}`}
            subheading={inventoryDescription}
            initialVehicles={vehicles}
            initialTotal={total}
            initialFacetCounts={facetCounts}
            baseRobotsContent={formatRobotsContent(suburbRobots)}
            priorityCount={0}
            showViewAllOver24={false}
            showRefineInSearchLink={false}
            unfilteredEmptyTitle={`No vehicles currently found near ${displaySuburb}`}
            unfilteredEmptyDescription={`We couldn't find vehicles available in ${displaySuburb} right now. Browse our wider fleet across ${displayCity}.`}
            unfilteredEmptyHref={`/locations/${city}`}
            unfilteredEmptyLabel={`View all cars in ${displayCity}`}
          />
        </Suspense>

        {/* PUBLISHED REVIEWS CAROUSEL */}
        {cityReviews.reviews.length > 0 && (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 border-t border-slate-200">
            <ReviewCarousel
              reviews={cityReviews.reviews}
              heading={`Customer reviews near ${displaySuburb}`}
              subheading={`Genuine feedback from renters across Greater ${displayCity}`}
              averageRating={cityReviews.averageRating}
              totalCount={cityReviews.count}
            />
          </section>
        )}

        {/* LOCAL DRIVING CONTEXT, FAQS & TRUST SECTION */}
        <section className="bg-white border-t border-slate-200 py-14 px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-5xl space-y-10">
            <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-6 sm:p-8">
              <h2 className="text-2xl font-black text-slate-950 mb-3">
                Local Car Hire in {displaySuburb}, {state}
              </h2>
              <p className="text-slate-600 text-[15px] leading-relaxed">
                {localContext}
              </p>
            </div>

            {/* Why choose local operators */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-slate-200/90 p-5 bg-white shadow-xs">
                <ShieldCheck className="h-5 w-5 text-emerald-600 mb-2.5" aria-hidden="true" />
                <h3 className="font-bold text-slate-950 text-sm">Verified Australian ABNs</h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Every fleet provider is verified with a registered Australian Business Number.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 p-5 bg-white shadow-xs">
                <Car className="h-5 w-5 text-[#ea580c] mb-2.5" aria-hidden="true" />
                <h3 className="font-bold text-slate-950 text-sm">Zero Booking Fees</h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Connect and transact directly with the vehicle owners with no hidden broker markups.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 p-5 bg-white shadow-xs">
                <CheckCircle2 className="h-5 w-5 text-blue-600 mb-2.5" aria-hidden="true" />
                <h3 className="font-bold text-slate-950 text-sm">
                  {coverage.hasVerifiedCoverage ? "Flexible Suburb Pickup" : "Metropolitan Fleet Range"}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  {coverage.hasVerifiedCoverage
                    ? `Save travel time across ${displayCity} with verified local pickup in ${displaySuburb}.`
                    : `Wide selection of verified fleet vehicles across Greater ${displayCity} with direct owner handover.`}
                </p>
              </div>
            </div>

            {/* Suburb FAQ Accordion */}
            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-black text-slate-950 mb-4">
                Frequently Asked Questions — {displaySuburb}
              </h2>
              {faqs.map((faq, idx) => (
                <details
                  key={idx}
                  className="group rounded-2xl border border-slate-200/90 bg-slate-50/40 open:bg-white open:shadow-xs transition-all"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4">
                    <span className="text-sm sm:text-base font-bold text-slate-950 leading-snug">
                      {faq.question}
                    </span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 group-open:border-orange-200 group-open:bg-orange-50 group-open:text-[#ea580c]">
                      <Plus className="h-4 w-4 group-open:hidden" aria-hidden="true" />
                      <Minus className="h-4 w-4 hidden group-open:block" aria-hidden="true" />
                    </span>
                  </summary>
                  <div className="px-5 pb-4 pt-1 text-sm text-slate-600 leading-relaxed border-t border-slate-100">
                    {faq.answer}
                  </div>
                </details>
              ))}
            </div>

            {/* NEARBY SUBURBS NAVIGATION */}
            {nearbySuburbs.length > 0 && (
              <div className="pt-6 border-t border-slate-100">
                <h3 className="text-base font-bold text-slate-900 mb-3">
                  Other Popular Locations in {displayCity}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {nearbySuburbs.map((sub) => (
                    <Link
                      key={sub.slug}
                      href={`/locations/${city}/suburbs/${sub.slug}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-[#ea580c] transition-colors"
                    >
                      <MapPin className="h-3 w-3 text-slate-400" />
                      {sub.name}
                      <ChevronRight className="h-3 w-3 opacity-50" />
                    </Link>
                  ))}
                  <Link
                    href={`/locations/${city}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-bold text-[#ea580c] hover:bg-orange-100 transition-colors"
                  >
                    View All {displayCity} Cars
                    <ChevronRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>

        <SeoCrossLinkingMatrix currentCity={displayCity} />
      </main>
      <SiteFooter />
    </div>
  );
}
