import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";
import { LocationFilterResults } from "@/components/locations/location-filter-results";
import { searchVehicles } from "@/lib/search/typesense";
import { MapPin, Car, Filter, Plus, Minus, DollarSign, TrendingUp, Layers, ShieldCheck, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import {
  formatRobotsContent,
  toLocationTypeQueryValue,
} from "@/lib/locations/location-filters";
import { SeoCrossLinkingMatrix } from "@/components/pseo/seo-cross-linking-matrix";
import { ReviewCarousel } from "@/components/reviews/review-carousel";
import { getPublishedReviews } from "@/lib/data/reviews";
import {
  getCityMeta,
  cityTitle,
  cityDescription,
  cityRobots,
  categoryToSlug,
  VEHICLE_CATEGORIES,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildItemListSchema,
  serializeSchemas,
  CITY_META_OVERRIDES,
  getSuburbsForCity,
} from "@/lib/seo";
import { getCityFaqs } from "@/lib/seo/city-faqs";
import { getCitySeoParagraphs } from "@/lib/seo/city-content";
import { getIndexableSitemapUrls, getCitiesWithCounts } from "@/lib/seo/discovery";
import { SydneyContent } from "@/components/locations/sydney-content";

export const revalidate = 3600;

export async function generateStaticParams() {
  const { cityUrls } = await getIndexableSitemapUrls();
  return cityUrls.map((url) => ({
    city: url.replace("/locations/", ""),
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const slug = city.toLowerCase();
  const isCuratedCity = Boolean(CITY_META_OVERRIDES[slug]);
  const meta = getCityMeta(slug);
  const searchCity = meta.title;

  const { total, vehicles } = await searchVehicles("", { city: searchCity }, { page: 1, perPage: 24 });
  if (!isCuratedCity && total === 0) {
    return {};
  }
  const lowestPrice = vehicles.length > 0 ? Math.min(...vehicles.map(v => v.pricePerDayAud)) : undefined;

  return {
    title: cityTitle(slug, meta.state, lowestPrice),
    description: cityDescription(slug, meta.state),
    openGraph: {
      title: cityTitle(slug, meta.state, lowestPrice),
      description: cityDescription(slug, meta.state),
    },
    alternates: { canonical: `/locations/${slug}` },
    robots: cityRobots(total),
  };
}

export default async function LocationPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const slug = city.toLowerCase();
  const isCuratedCity = Boolean(CITY_META_OVERRIDES[slug]);
  const meta = getCityMeta(slug);
  const searchCity = meta.title;

  // Fetch vehicles via search, other cities for internal linking, and published city reviews
  const [{ vehicles, total, facetCounts }, allCities, cityReviews] = await Promise.all([
    searchVehicles("", { city: searchCity }, { page: 1, perPage: 24, includeFacets: true }),
    getCitiesWithCounts(),
    getPublishedReviews({ city: searchCity, limit: 12 }),
  ]);
  const citySuburbs = getSuburbsForCity(slug);

  const hasInventoryOrBranch = total > 0 || allCities.some((c) => c.slug === slug);
  if (!isCuratedCity && !hasInventoryOrBranch) {
    notFound();
  }

  const displayCity = meta.title;
  const state = meta.state;

  // Category breakdown from full location facet counts (fallback to initial slice)
  const facetCategoryEntries = Object.entries(facetCounts?.category ?? {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([cat]) => cat);
  const categories = (
    facetCategoryEntries.length > 0
      ? facetCategoryEntries
      : Array.from(new Set(vehicles.map((v) => v.category)))
  ).slice(0, 4);
  const priceRange =
    vehicles.length > 0
      ? {
          min: Math.min(...vehicles.map((v) => v.pricePerDayAud)),
          max: Math.max(...vehicles.map((v) => v.pricePerDayAud)),
        }
      : null;

  const avgPrice =
    vehicles.length > 0
      ? Math.round(vehicles.reduce((acc, v) => acc + v.pricePerDayAud, 0) / vehicles.length)
      : null;

  const nearbyCities = allCities
    .filter(c => c.state === state && c.slug !== slug)
    .sort((a, b) => b.vehicleCount - a.vehicleCount)
    .slice(0, 10);

  const cityFaqs = getCityFaqs(slug, displayCity, avgPrice);
  const seoParagraphs = getCitySeoParagraphs(displayCity, state, total);

  const schemas = [
    buildBreadcrumbSchema([
      { name: "Home", path: "/" },
      { name: "Locations", path: "/locations" },
      { name: displayCity, path: `/locations/${slug}` },
    ]),
    buildItemListSchema(vehicles.map((v) => v.slug)),
    buildFaqSchema(cityFaqs),
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSchemas(schemas) }}
      />
      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-4 py-10 lg:py-16 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            {/* Breadcrumb */}
            <nav className="flex items-center gap-2 text-sm text-slate-400 mb-6 overflow-x-auto whitespace-nowrap pb-1 scrollbar-hide">
              <Link href="/" className="hover:text-white transition-colors shrink-0">Home</Link>
              <span className="shrink-0">/</span>
              <Link href="/locations" className="hover:text-white transition-colors shrink-0">Locations</Link>
              <span className="shrink-0">/</span>
              <span className="text-white font-medium shrink-0">{displayCity}</span>
            </nav>

            <div className="rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-sm p-6 sm:p-8 lg:p-10">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/15 border border-orange-400/30 px-3.5 py-1 text-xs font-semibold text-orange-300 w-fit">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{state}</span>
                  </div>
                  <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
                    Car hire in {displayCity}, Australia
                  </h1>
                  <p className="text-slate-300 max-w-xl text-base leading-relaxed">
                    {total > 0
                      ? `${total} vehicle${total !== 1 ? "s" : ""} from verified local operators`
                      : "Explore vehicles from verified local rental companies"}
                  </p>
                </div>

                {total > 0 && priceRange && (
                  <div className="rounded-2xl bg-white/10 border border-white/20 px-6 py-4 text-center shrink-0">
                    <p className="text-xs text-slate-300 uppercase tracking-widest font-semibold mb-1">From</p>
                    <p className="text-3xl font-black text-white">${priceRange.min}</p>
                    <p className="text-xs text-slate-300">AUD / day</p>
                  </div>
                )}
              </div>

              {/* Quick stats & trust strip */}
              {total > 0 && (
                <div className="flex flex-wrap items-center gap-3 mt-6 pt-6 border-t border-white/10">
                  <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/10 px-3.5 py-1.5 text-xs sm:text-sm text-slate-200">
                    <Car className="h-4 w-4 text-orange-400" aria-hidden="true" />
                    <span><span className="font-bold text-white">{total}</span> listings</span>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/10 px-3.5 py-1.5 text-xs sm:text-sm text-slate-200">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>Verified local operators</span>
                  </div>
                  {categories.length > 0 && (
                    <div className="inline-flex items-center gap-2 rounded-full bg-white/5 border border-white/10 px-3.5 py-1.5 text-xs sm:text-sm text-slate-300">
                      <Filter className="h-3.5 w-3.5 text-orange-400 shrink-0" aria-hidden="true" />
                      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        {categories.map((cat, idx) => (
                          <span key={cat} className="inline-flex items-center gap-1.5">
                            {idx > 0 && <span aria-hidden="true">·</span>}
                            <Link
                              href={`/locations/${slug}?type=${encodeURIComponent(toLocationTypeQueryValue(cat))}#location-results`}
                              className="hover:text-orange-300 underline decoration-orange-400/40 underline-offset-4 transition-colors"
                            >
                              {cat}
                            </Link>
                          </span>
                        ))}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* AI Answer Block / Market Insights — Styled Stat Cards + Verbatim Summary */}
        {total > 0 && avgPrice && (
          <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 border-b border-slate-200">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs">
              <h2 className="text-lg lg:text-xl font-extrabold tracking-tight text-slate-950 mb-4">
                Market Insights: {displayCity}
              </h2>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 mb-5">
                <div className="flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-[#ea580c]">
                    <DollarSign className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Average Daily Rate</p>
                    <p className="text-xl font-black text-slate-950">${avgPrice} AUD</p>
                  </div>
                </div>

                {priceRange && (
                  <div className="flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                      <TrendingUp className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Daily Price Range</p>
                      <p className="text-xl font-black text-slate-950">${priceRange.min} – ${priceRange.max}</p>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                    <Layers className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Active Listings</p>
                    <p className="text-xl font-black text-slate-950">{total}</p>
                  </div>
                </div>
              </div>

              <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
                Based on {total} active listings on Hire Car, the average daily car rental in {displayCity}, Australia costs <strong>${avgPrice} AUD per day</strong>. 
                {priceRange && ` Prices range from $${priceRange.min} to $${priceRange.max} depending on vehicle class and Australian rental operator.`}
              </p>
            </div>
          </section>
        )}

        {/* Results + Location-Scoped Filters */}
        <Suspense
          fallback={
            <section className="mx-auto max-w-7xl px-4 py-6 lg:py-10 sm:px-6 lg:px-8">
              <p className="text-sm text-slate-500 font-medium">
                Showing {vehicles.length} of {total} vehicles
              </p>
            </section>
          }
        >
          <LocationFilterResults
            basePath={`/locations/${slug}`}
            locationLabel={displayCity}
            searchCity={searchCity}
            initialVehicles={vehicles}
            initialTotal={total}
            initialFacetCounts={facetCounts}
            baseRobotsContent={formatRobotsContent(cityRobots(total))}
            priorityCount={3}
            unfilteredEmptyTitle={`No vehicles listed in ${displayCity} yet`}
            unfilteredEmptyDescription="We don't have any verified listings here yet. Try searching nearby cities or browse all available locations."
            unfilteredEmptyHref="/locations"
            unfilteredEmptyLabel="Browse all locations"
          />
        </Suspense>

        {/* Published Reviews Carousel for this City */}
        {cityReviews.reviews.length > 0 && (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 border-t border-slate-200">
            <ReviewCarousel
              reviews={cityReviews.reviews}
              heading={`Customer reviews in ${displayCity}`}
              subheading={`Genuine feedback from renters booking with ${displayCity} operators`}
              averageRating={cityReviews.averageRating}
              totalCount={cityReviews.count}
            />
          </section>
        )}

        {/* FAQ Section — Accordion Cards with Plus/Minus Icons */}
        <section className="bg-white border-t border-slate-200 py-14 px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-4xl">
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-950 mb-2">
              Frequently asked questions
            </h2>
            <p className="text-sm sm:text-base text-slate-500 mb-8">
              Common questions about hiring a car in {displayCity}, Australia
            </p>
            <div className="space-y-3">
              {cityFaqs.map((faq, i) => (
                <details
                  key={i}
                  className="group rounded-2xl border border-slate-200/90 bg-slate-50/40 open:bg-white open:shadow-xs transition-all"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 sm:px-6 py-5">
                    <span className="text-base font-bold text-slate-950 leading-snug">
                      {faq.question}
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 group-open:border-orange-200 group-open:bg-orange-50 group-open:text-[#ea580c] transition-colors">
                      <Plus className="h-4 w-4 group-open:hidden" aria-hidden="true" />
                      <Minus className="h-4 w-4 hidden group-open:block" aria-hidden="true" />
                    </span>
                  </summary>
                  <div className="px-5 sm:px-6 pb-5 pt-1 text-sm sm:text-[15px] text-slate-600 leading-relaxed border-t border-slate-100">
                    {faq.answer}
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* SEO Content Guide + Styled Category Chips */}
        {total > 0 && (
          <section className="bg-slate-50 border-t border-slate-200 py-14 px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-5xl">
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-950 mb-6">
                Car hire in {displayCity}, {state} (Australia)
              </h2>
              {slug === "sydney" ? (
                <SydneyContent />
              ) : (
                <div className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-4">
                  {seoParagraphs.map((paragraph, idx) => (
                    <p key={idx} className="text-[15px] text-slate-600 leading-relaxed">
                      {paragraph}
                    </p>
                  ))}
                </div>
              )}

              {/* Category Chips Pill Grid */}
              <div className="mt-10 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
                <h3 className="text-base font-extrabold text-slate-950 mb-4">
                  Browse Vehicle Categories in {displayCity}
                </h3>
                <div className="flex flex-wrap gap-2.5">
                  {VEHICLE_CATEGORIES.map((cat) => (
                    <Link
                      key={cat}
                      href={`/locations/${slug}/${categoryToSlug(cat)}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/70 px-4 py-2 text-sm font-semibold text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-[#ea580c] transition-colors"
                    >
                      <span>{cat === "Luxury" || cat === "SUV" ? `${cat} car` : cat} hire in {displayCity}</span>
                      <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </div>

              {/* Popular Suburbs in this City (Internal SEO Discovery) */}
              {citySuburbs.length > 0 && (
                <div className="mt-6 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
                  <h3 className="text-base font-extrabold text-slate-950 mb-4 flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#ea580c]" aria-hidden="true" />
                    Popular {displayCity} Suburbs
                  </h3>
                  <div className="flex flex-wrap gap-2.5">
                    {citySuburbs.map((sub) => (
                      <Link
                        key={sub.slug}
                        href={`/locations/${slug}/suburbs/${sub.slug}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-[#ea580c] transition-colors"
                      >
                        <span>Car hire {sub.name}</span>
                        <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Nearby Cities (Internal Linking Hub) */}
        {nearbyCities.length > 0 && (
          <section className="bg-slate-50 border-t border-slate-200 py-10 px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-4xl">
              <h2 className="text-xl font-bold text-slate-900 mb-4 flex items-center gap-2">
                <MapPin className="h-5 w-5 text-amber-500" />
                Other locations in {state}
              </h2>
              <div className="flex flex-wrap gap-3">
                {nearbyCities.map((c) => (
                  <Link
                    key={c.slug}
                    href={`/locations/${c.slug}`}
                    className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-amber-300 hover:text-amber-700 transition-colors"
                  >
                    Car hire {c.city} <span className="text-slate-400 ml-1">({c.vehicleCount})</span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        <SeoCrossLinkingMatrix currentCity={displayCity} />
      </main>

      <SiteFooter />
    </div>
  );
}
