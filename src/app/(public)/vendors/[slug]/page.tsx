import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";

import type { Metadata } from "next";
import {
  Car,
  Phone,
  Mail,
  Building2,
  ChevronRight,
  ChevronDown,
  MessageSquare,
  BookOpen,
  HelpCircle,
} from "lucide-react";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";
import { VehicleCard } from "@/components/vehicle-card";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { VendorProfileHeader } from "@/components/vendor-profile-header";
import { VendorDigitalCard } from "@/components/vendor/vendor-digital-card";
import { VendorFleetPagination } from "@/components/vendor/vendor-fleet-pagination";
import { ReviewCarousel } from "@/components/reviews/review-carousel";
import { getPublishedReviews, type PublicReviewItem } from "@/lib/data/reviews";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import {
  VENDOR_FLEET_PAGE_SIZE,
  buildVendorProfileCanonicalUrl,
  buildVendorProfileHref,
  buildVendorProfileTitle,
  fetchEligibleVendorVehiclesPageFromDb,
  parseVendorPageParam,
  pickSupportedVendorSearchParams,
  type RawVendorVehicleRow,
  type VendorVehiclesPageResult,
} from "@/lib/vendor/fleet-pagination";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";
import type { Vehicle } from "@/lib/types";
import {
  buildOrganizationSchema,
  buildAutoRentalSchema,
  buildFaqSchema,
  serializeSchemas,
  getPublicPageRobots,
  buildCanonicalUrl,
} from "@/lib/seo";
import { safeUnstableCache } from "@/lib/cache/safe-cache";

// ── Types ──────────────────────────────────────────────────────────────────
type Branch = {
  id: string;
  name: string;
  city: string;
  state: string;
  status: string;
};

type VendorData = {
  id: string;
  name: string;
  slug: string;
  city: string;
  state: string;
  verified: boolean;
  logoUrl: string | null;
  description: string | null;
  about_business: string | null;
  vendor_faqs: { question: string; answer: string }[];
  phone: string | null;
  email: string | null;
  website: string | null;
  created_at: string;
  branches: Branch[];
  vehicleCount: number;
  averageRating: number | null;
  reviewCount: number;
  reviews: PublicReviewItem[];
};

// ── Metadata ───────────────────────────────────────────────────────────────
export const revalidate = 3600;

const getCachedApprovedOrg = cache(async function getCachedApprovedOrg(slug: string) {
  const supabase = createAdminClient();
  const orgRes = await supabase
    .from("organizations")
    .select(`
      id, name, slug, status, billing_email, website, phone, logo_url, bio, created_at,
      about_business, vendor_faqs,
      branches(id, name, city, state, status)
    `)
    .eq("slug", slug)
    .eq("status", "approved")
    .single();
  let org = orgRes.data;
  const error = orgRes.error;

  if (error && (error.code === "42703" || error.code === "PGRST204")) {
    const legacy = await supabase
      .from("organizations")
      .select(`
        id, name, slug, status, billing_email, website, phone, created_at,
        about_business, vendor_faqs,
        branches(id, name, city, state, status)
      `)
      .eq("slug", slug)
      .eq("status", "approved")
      .single();
    org = legacy.data as typeof org;
  }

  return org ?? null;
});

type VendorPageSearchParams = { [key: string]: string | string[] | undefined };

const getRequestEffectiveVendorPlan = cache(async function getRequestEffectiveVendorPlan(
  organizationId: string,
) {
  const supabase = createAdminClient();
  return getEffectiveVendorPlan({ organizationId, supabase });
});

const VENDOR_FLEET_SELECT_FULL = `
  id, slug, title, make, model, year, seats, fuel, transmission, category,
  price_per_day_aud, offer_price_aud, weekly_rate_aud, status, is_deleted, is_public, instant_book, no_hidden_fees,
  organizations!inner(name, slug, status),
  branches!inner(name, city, state, suburb, status, is_deleted),
  vehicle_images(storage_path, approved, sort_order)
`;

const VENDOR_FLEET_SELECT_LEGACY = `
  id, slug, title, make, model, year, seats, fuel, transmission, category,
  price_per_day_aud, status, no_hidden_fees,
  organizations!inner(name, slug, status),
  branches!inner(name, city, state, status),
  vehicle_images(storage_path, approved, sort_order)
`;

function mapStorefrontVehicleRows(rows: RawVendorVehicleRow[], supabaseUrl: string): Vehicle[] {
  return rows
    .filter((v) => {
      const branch = v.branches as { status?: string; is_deleted?: boolean | null } | null;
      const org = v.organizations as { status?: string } | null;
      return (
        v.is_deleted !== true &&
        v.is_public !== false &&
        branch?.is_deleted !== true &&
        (org?.status === undefined || org.status === "approved") &&
        (branch?.status === undefined || branch.status === "approved")
      );
    })
    .map((v) => {
      const org = v.organizations as { name: string; slug: string };
      const branch = v.branches as { name: string; city: string; state: string; suburb?: string | null };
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

const getVendorVehiclesPage = cache(async function getVendorVehiclesPage(
  organizationId: string,
  page: number,
): Promise<VendorVehiclesPageResult> {
  // Policy 1 & 2: Live-check subscription status BEFORE touching the 1-hour vehicle cache
  // so expired or canceled vendors are hidden immediately with zero stale cache retention.
  const effectivePlan = await getRequestEffectiveVendorPlan(organizationId);
  if (effectivePlan.requiresPayment || !effectivePlan.planCode) {
    return {
      vehicles: [],
      totalCount: 0,
      page,
      pageSize: VENDOR_FLEET_PAGE_SIZE,
      totalPages: 0,
      isOutOfRange: page > 1,
    };
  }

  const cachedFetch = safeUnstableCache(
    async (orgId: string, pageNum: number, pageSize: number) =>
      fetchEligibleVendorVehiclesPageFromDb({
        organizationId: orgId,
        page: pageNum,
        pageSize,
        selectFull: VENDOR_FLEET_SELECT_FULL,
        selectLegacy: VENDOR_FLEET_SELECT_LEGACY,
        mapRows: mapStorefrontVehicleRows,
      }),
    ["vendor-storefront-fleet-page-v2", organizationId],
    {
      revalidate: 3600,
      tags: ["vehicles", "public", "vendors", `vendor-${organizationId}`],
    },
  );

  return cachedFetch(organizationId, page, VENDOR_FLEET_PAGE_SIZE);
});

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<VendorPageSearchParams>;
}): Promise<Metadata> {
  const [{ slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as VendorPageSearchParams),
  ]);

  const parsedPage = parseVendorPageParam(resolvedSearchParams?.page);
  if (parsedPage.status === "invalid") {
    notFound();
  }

  const data = await getCachedApprovedOrg(slug);
  if (!data) {
    notFound();
  }

  const page = parsedPage.page;
  if (page > 1) {
    const fleetPage = await getVendorVehiclesPage(data.id, page);
    if (fleetPage.isOutOfRange) {
      notFound();
    }
  }

  const branches = (data.branches as unknown as Branch[]) ?? [];
  const firstApprovedBranch = branches.find((branch) => branch.status === "approved");
  const location = firstApprovedBranch
    ? ` in ${firstApprovedBranch.city}, ${firstApprovedBranch.state}`
    : "";

  const canonicalSlug = data.slug || slug;
  const canonicalUrl = buildVendorProfileCanonicalUrl(canonicalSlug, page);
  const title = buildVendorProfileTitle(data.name, location, page);
  const description =
    page > 1
      ? `Verified car rental operator${location}. Browse page ${page} of their fleet on Hire Car Marketplace.`
      : `Verified car rental operator${location}. Browse their fleet on Hire Car Marketplace.`;

  return {
    title,
    description,
    robots: getPublicPageRobots({ isPublished: true, isEligible: true }),
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
    },
  };
}

// ── Data fetching ──────────────────────────────────────────────────────────
async function getVendorAndFleetPage(
  org: NonNullable<Awaited<ReturnType<typeof getCachedApprovedOrg>>>,
  page: number,
): Promise<{ vendor: VendorData; fleetPage: VendorVehiclesPageResult }> {
  // Fetch published reviews and the requested storefront fleet page in parallel
  const [publishedReviewsSummary, fleetPage] = await Promise.all([
    getPublishedReviews({ organizationId: org.id, limit: 24 }),
    getVendorVehiclesPage(org.id, page),
  ]);

  const reviewCount = publishedReviewsSummary.count;
  const averageRating = publishedReviewsSummary.averageRating;

  // Get approved branches
  const branches = (org.branches as Branch[]).filter((b) => b.status === "approved");

  // Use branch city/state if no profile city
  const firstBranch = branches[0];
  const city = firstBranch?.city ?? "";
  const state = firstBranch?.state ?? "";

  const orgExtra = org as unknown as Record<string, unknown>;

  return {
    vendor: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      city,
      state,
      verified: true,
      logoUrl: (orgExtra.logo_url as string | null) ?? null,
      description: (orgExtra.bio as string | null) ?? null,
      about_business: (orgExtra.about_business as string | null) ?? null,
      vendor_faqs: Array.isArray(orgExtra.vendor_faqs)
        ? (orgExtra.vendor_faqs as { question: string; answer: string }[])
        : [],
      phone: org.phone ?? null,
      email: org.billing_email ?? null,
      website: org.website ?? null,
      created_at: org.created_at,
      branches,
      vehicleCount: fleetPage.totalCount,
      averageRating,
      reviewCount,
      reviews: publishedReviewsSummary.reviews,
    },
    fleetPage,
  };
}

// ── Page ──────────────────────────────────────────────────────────────────
export default async function VendorPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<VendorPageSearchParams>;
}) {
  const [{ slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as VendorPageSearchParams),
  ]);

  const parsedPage = parseVendorPageParam(resolvedSearchParams?.page);
  if (parsedPage.status === "invalid") {
    notFound();
  }

  const org = await getCachedApprovedOrg(slug);
  if (!org) {
    notFound();
  }

  const supportedExtraParams = pickSupportedVendorSearchParams(resolvedSearchParams);

  // Eliminate duplicate `?page=1` URLs while preserving any supported query parameters
  if (parsedPage.status === "redirect_to_base") {
    redirect(buildVendorProfileHref(org.slug || slug, 1, supportedExtraParams));
  }

  const { vendor, fleetPage } = await getVendorAndFleetPage(org, parsedPage.page);

  if (fleetPage.isOutOfRange) {
    notFound();
  }

  const fleet: Vehicle[] = fleetPage.vehicles;

  const memberSince = new Date(vendor.created_at).getFullYear();

  const vendorFaqs = vendor.vendor_faqs ?? [];
  const canonicalProfileUrl = buildCanonicalUrl(`/vendors/${vendor.slug}`);

  const autoRentalSchema = buildAutoRentalSchema({
    name: vendor.name,
    url: `/vendors/${vendor.slug}`,
    city: vendor.city,
    state: vendor.state,
    phone: vendor.phone,
    email: vendor.email,
    rating:
      vendor.reviewCount > 0 && vendor.averageRating !== null
        ? { value: vendor.averageRating, count: vendor.reviewCount }
        : null,
  });

  const organizationSchema = buildOrganizationSchema({
    name: vendor.name,
    url: `/vendors/${vendor.slug}`,
    logo: vendor.logoUrl || undefined,
    description: vendor.about_business || vendor.description || undefined,
  });

  const schemas: object[] = [autoRentalSchema, organizationSchema];
  if (vendorFaqs.length > 0) {
    schemas.push(buildFaqSchema(vendorFaqs));
  }

  return (
    <div className="min-h-screen bg-background">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSchemas(schemas) }}
      />
      <SiteHeader />

      {/* ── Vendor Header (Elevated Card) ── */}
      <div className="bg-muted border-b border-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 md:py-14">
          {/* Breadcrumb */}
          <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-6 font-medium">
            <Link href="/" className="hover:text-foreground transition-colors">
              Home
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link href="/vendors" className="hover:text-foreground transition-colors">
              Vendors
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-foreground">{vendor.name}</span>
          </nav>

          <VendorProfileHeader
            name={vendor.name}
            verified={vendor.verified}
            city={vendor.city}
            state={vendor.state}
            vehicleCount={vendor.vehicleCount}
            averageRating={vendor.averageRating}
            reviewCount={vendor.reviewCount}
            description={vendor.description}
            memberSince={memberSince}
            logoUrl={vendor.logoUrl}
          />

          {/* Contact info (visible on larger screens) */}
          {(vendor.phone || vendor.email || vendor.website) && (
            <div className="hidden lg:flex items-center gap-6 mt-4 pt-4 border-t border-border">
              {vendor.phone && (
                <a
                  href={`tel:${vendor.phone}`}
                  className="flex items-center gap-2 text-sm font-medium text-foreground hover:text-primary transition-colors"
                >
                  <Phone className="h-4 w-4 text-primary" />
                  {vendor.phone}
                </a>
              )}
              {vendor.email && (
                <a
                  href={`mailto:${vendor.email}`}
                  className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary transition-colors"
                >
                  <Mail className="h-4 w-4 text-primary" />
                  {vendor.email}
                </a>
              )}
              {vendor.website && (
                <a
                  href={vendor.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:text-primary/80 transition-colors"
                >
                  Visit website
                  <ChevronRight className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Main Content + Right Sticky Digital Visitor Card (Desktop) ── */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 md:py-14">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8 items-start">
          {/* Left / Primary Column */}
          <div className="min-w-0 space-y-12 lg:col-span-8">
            {/* Vehicle Grid */}
            <section>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl md:text-2xl font-bold text-foreground">
                  Available Fleet
                  <span className="ml-2 text-base font-normal text-muted-foreground">
                    ({vendor.vehicleCount} vehicle{vendor.vehicleCount !== 1 ? "s" : ""})
                  </span>
                </h2>
                {vendor.vehicleCount > 12 && (
                  <Link
                    href={`/search?vendor=${vendor.slug}`}
                    className="text-sm font-bold text-primary hover:text-primary/80 flex items-center gap-1 transition-colors"
                  >
                    View all
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                )}
              </div>

              {fleet.length === 0 ? (
                <EmptyState
                  icon={<Car className="h-8 w-8 text-muted-foreground" />}
                  title="No vehicles available"
                  description="This vendor doesn't have any vehicles listed at the moment. Check back later or browse other vendors."
                  actionLabel="Browse all vehicles"
                  actionHref="/search"
                />
              ) : (
                <>
                  <div className="grid gap-6 grid-cols-1 sm:grid-cols-2">
                    {fleet.map((vehicle, i) => (
                      <VehicleCard key={vehicle.id} vehicle={vehicle} priority={i < 3} />
                    ))}
                  </div>
                  <VendorFleetPagination
                    vendorSlug={vendor.slug}
                    currentPage={fleetPage.page}
                    totalCount={fleetPage.totalCount}
                    pageSize={fleetPage.pageSize}
                    extraSearchParams={supportedExtraParams}
                  />
                </>
              )}
            </section>

            {/* About the Business */}
            {vendor.about_business && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <BookOpen className="h-5 w-5 text-primary" />
                  <h2 className="text-xl md:text-2xl font-bold text-foreground">About the Business</h2>
                </div>
                <div className="rounded-2xl border border-border bg-card p-6">
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                    {vendor.about_business}
                  </p>
                </div>
              </section>
            )}

            {/* Vendor FAQs */}
            {vendorFaqs.length > 0 && (
              <section>
                <div className="flex items-center gap-3 mb-5">
                  <HelpCircle className="h-5 w-5 text-primary" />
                  <h2 className="text-xl md:text-2xl font-bold text-foreground">Frequently Asked Questions</h2>
                </div>
                <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
                  {vendorFaqs.map((faq, i) => (
                    <details key={i} className="group px-6">
                      <summary className="flex cursor-pointer list-none items-center justify-between py-5 gap-4">
                        <span className="text-sm font-semibold text-foreground leading-snug">
                          {faq.question}
                        </span>
                        <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
                      </summary>
                      <p className="pb-5 text-sm text-muted-foreground leading-relaxed">
                        {faq.answer}
                      </p>
                    </details>
                  ))}
                </div>
              </section>
            )}

            {/* Reviews Section — Premium Framer Motion Carousel */}
            <section>
              {vendor.reviews.length === 0 ? (
                <>
                  <div className="flex items-center gap-3 mb-6">
                    <h2 className="text-xl md:text-2xl font-bold text-foreground">
                      Customer Reviews
                    </h2>
                  </div>
                  <EmptyState
                    icon={<MessageSquare className="h-8 w-8 text-muted-foreground" />}
                    title="No reviews yet"
                    description="This vendor hasn't received any reviews yet. Be the first to share your experience after renting."
                    actionLabel="Browse vehicles"
                    actionHref={`/search?vendor=${vendor.slug}`}
                  />
                </>
              ) : (
                <ReviewCarousel
                  reviews={vendor.reviews}
                  heading="Customer Reviews"
                  subheading={`Published reviews from customers who booked with ${vendor.name}`}
                  averageRating={vendor.averageRating}
                  totalCount={vendor.reviewCount}
                  maxDesktopColumns={2}
                />
              )}
            </section>

            {/* Branches / Locations */}
            {vendor.branches.length > 0 && (
              <section>
                <h2 className="text-xl md:text-2xl font-bold text-foreground mb-6">
                  Locations
                </h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  {vendor.branches.map((branch) => (
                    <Card key={branch.id} variant="default" className="p-0">
                      <CardContent className="p-4 flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                          <Building2 className="h-5 w-5 text-primary" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {branch.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {branch.city}, {branch.state}
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Column on Desktop (sticky), natural flow on Mobile */}
          <div className="w-full lg:col-span-4 lg:sticky lg:top-24">
            <VendorDigitalCard
              name={vendor.name}
              slug={vendor.slug}
              profileUrl={canonicalProfileUrl}
              logoUrl={vendor.logoUrl}
              verified={vendor.verified}
              city={vendor.city}
              state={vendor.state}
              phone={vendor.phone}
              email={vendor.email}
              website={vendor.website}
              averageRating={vendor.averageRating}
              reviewCount={vendor.reviewCount}
            />
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
