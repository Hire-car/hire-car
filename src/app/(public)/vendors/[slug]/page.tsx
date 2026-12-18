import { cache } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";

import type { Metadata } from "next";
import {
  Car,
  Star,
  Phone,
  Mail,
  Building2,
  ChevronRight,
  ChevronDown,
  MessageSquare,
  User,
  BookOpen,
  HelpCircle,
} from "lucide-react";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";
import { VehicleCard } from "@/components/vehicle-card";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { VendorProfileHeader } from "@/components/vendor-profile-header";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import type { Vehicle } from "@/lib/types";
import { buildOrganizationSchema, buildAutoRentalSchema, buildFaqSchema, serializeSchemas } from "@/lib/seo";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import { resolveVehicleImage } from "@/lib/image-utils";
import type { VehicleImageRecord } from "@/lib/image-utils";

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
  reviews: { id: string; customer_name: string; rating: number; body: string; created_at: string }[];
};

// ── Metadata ───────────────────────────────────────────────────────────────
export const revalidate = 3600;

const getCachedApprovedOrg = cache(async function getCachedApprovedOrg(slug: string) {
  const supabase = createAdminClient();
  const { data: org } = await supabase
    .from("organizations")
    .select(`
      id, name, slug, status, billing_email, website, phone, created_at,
      about_business, vendor_faqs,
      branches(id, name, city, state, status)
    `)
    .eq("slug", slug)
    .eq("status", "approved")
    .single();
  return org ?? null;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getCachedApprovedOrg(slug);

  if (!data) return {};
  const branches = (data.branches as unknown as Branch[]) ?? [];
  const firstApprovedBranch = branches.find((branch) => branch.status === "approved");
  const location = firstApprovedBranch
    ? ` in ${firstApprovedBranch.city}, ${firstApprovedBranch.state}`
    : "";

  return {
    title: `${data.name} - Car Rental${location}`,
    description: `Verified car rental operator${location}. Browse their fleet on Hire Car Marketplace.`,
    alternates: { canonical: `/vendors/${slug}` },
    openGraph: {
      title: `${data.name} - Car Rental${location}`,
      description: `Verified car rental operator${location}. Browse their fleet on Hire Car Marketplace.`,
    },
  };
}

// ── Data fetching ──────────────────────────────────────────────────────────
async function getVendorAndFleet(slug: string): Promise<{ vendor: VendorData; fleet: Vehicle[] } | null> {
  const org = await getCachedApprovedOrg(slug);
  if (!org) return null;

  const supabase = createAdminClient();

  // Fetch reviews and storefront fleet in parallel (fleet enforces active subscription visibility)
  const [{ data: reviewData }, fleet] = await Promise.all([
    supabase
      .from("reviews")
      .select("id, customer_name, rating, body, created_at")
      .eq("organization_id", org.id)
      .eq("status", "approved")
      .order("created_at", { ascending: false }),
    getVendorVehicles(org.id),
  ]);
  const vehicleCount = fleet.length;

  const reviewCount = reviewData?.length ?? 0;
  const averageRating =
    reviewCount > 0
      ? reviewData!.reduce((sum, r) => sum + r.rating, 0) / reviewCount
      : null;

  // Get approved branches
  const branches = (org.branches as Branch[]).filter((b) => b.status === "approved");

  // Use branch city/state if no profile city
  const firstBranch = branches[0];
  const city = firstBranch?.city ?? "";
  const state = firstBranch?.state ?? "";

  return {
    vendor: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      city,
      state,
      verified: true,
      description: null,
      about_business: ((org as unknown) as Record<string, unknown>).about_business as string | null ?? null,
      vendor_faqs: Array.isArray(((org as unknown) as Record<string, unknown>).vendor_faqs) ? ((org as unknown) as Record<string, unknown>).vendor_faqs as { question: string; answer: string }[] : [],
      phone: org.phone ?? null,
      email: org.billing_email ?? null,
      website: org.website ?? null,
      created_at: org.created_at,
      branches,
      vehicleCount: vehicleCount ?? 0,
      averageRating: reviewCount > 0 ? Math.round(averageRating! * 10) / 10 : null,
      reviewCount,
      reviews: reviewData ?? [],
    },
    fleet,
  };
}

const getVendorVehicles = safeUnstableCache(
  async function getVendorVehicles(organizationId: string): Promise<Vehicle[]> {
    const supabase = createAdminClient();

    // Policy 1 & 2: Hide vehicles on vendor storefront immediately when subscription is expired/canceled
    const effectivePlan = await getEffectiveVendorPlan({ organizationId, supabase });
    if (effectivePlan.requiresPayment || !effectivePlan.planCode) {
      return [];
    }

    const selectFull = `
      id, slug, title, make, model, year, seats, fuel, transmission, category,
      price_per_day_aud, offer_price_aud, weekly_rate_aud, status, is_deleted, is_public, instant_book, no_hidden_fees,
      organizations!inner(name, slug, status),
      branches!inner(name, city, state, suburb, status, is_deleted),
      vehicle_images(storage_path, approved, sort_order)
    `;
    const selectLegacy = `
      id, slug, title, make, model, year, seats, fuel, transmission, category,
      price_per_day_aud, status, no_hidden_fees,
      organizations!inner(name, slug, status),
      branches!inner(name, city, state, status),
      vehicle_images(storage_path, approved, sort_order)
    `;

    let { data, error } = await supabase
      .from("vehicles")
      .select(selectFull)
      .eq("organization_id", organizationId)
      .eq("status", "approved")
      .eq("organizations.status", "approved")
      .eq("branches.status", "approved")
      .order("price_per_day_aud", { ascending: true })
      .limit(100);

    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        error.message.includes("suburb") ||
        error.message.includes("is_deleted") ||
        error.message.includes("is_public"))
    ) {
      const fallback = await supabase
        .from("vehicles")
        .select(selectLegacy)
        .eq("organization_id", organizationId)
        .eq("status", "approved")
        .eq("organizations.status", "approved")
        .eq("branches.status", "approved")
        .order("price_per_day_aud", { ascending: true })
        .limit(100);
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    if (error || !data) return [];

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

    return data
      .filter((v) => {
        const vDeleted = (v as { is_deleted?: boolean | null }).is_deleted === true;
        const vHidden = (v as { is_public?: boolean | null }).is_public === false;
        const bDeleted = (v.branches as unknown as { is_deleted?: boolean | null } | null)?.is_deleted === true;
        return !vDeleted && !vHidden && !bDeleted;
      })
      .map((v) => {
        const org = v.organizations as unknown as { name: string; slug: string };
        const branch = v.branches as unknown as { name: string; city: string; state: string; suburb?: string | null };
        const imgs = (v.vehicle_images as unknown as VehicleImageRecord[]) ?? [];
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
          offerPriceAud: (v as { offer_price_aud?: number | null }).offer_price_aud ?? null,
          weeklyRateAud: (v as { weekly_rate_aud?: number | null }).weekly_rate_aud ?? null,
          instantBook: Boolean((v as { instant_book?: boolean | null }).instant_book),
          city: branch.city,
          state: branch.state,
          suburb: branch.suburb ?? null,
          imageUrl: resolveVehicleImage(supabaseUrl, imgs, v.category),
          vendorName: org.name,
          vendorSlug: org.slug,
          branchName: branch.name,
          verified: true,
          noHiddenFees: (v as { no_hidden_fees?: boolean | null }).no_hidden_fees === true,
          imageCount: imgs.length || 1,
        };
      });
  },
  ["vendor-storefront-fleet-v1"],
  { revalidate: 3600, tags: ["vehicles", "public", "vendors"] },
);

// ── Star rating display ──────────────────────────────────────────────────────
function StarDisplay({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`h-4 w-4 ${
            star <= Math.round(rating)
              ? "fill-amber-400 text-amber-400"
              : "fill-muted text-muted"
          }`}
        />
      ))}
    </div>
  );
}

// ── Review Card ───────────────────────────────────────────────────────────────
function ReviewCard({
  review,
}: {
  review: { id: string; customer_name: string; rating: number; body: string; created_at: string };
}) {
  return (
    <Card variant="default" className="p-0">
      <CardContent className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
              <User className="h-4 w-4 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">{review.customer_name}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(review.created_at).toLocaleDateString("en-AU", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </p>
            </div>
          </div>
          <StarDisplay rating={review.rating} />
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">{review.body}</p>
      </CardContent>
    </Card>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────
export default async function VendorPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await getVendorAndFleet(slug);

  if (!result) notFound();

  const { vendor, fleet } = result;

  const memberSince = new Date(vendor.created_at).getFullYear();

  const vendorFaqs = vendor.vendor_faqs ?? [];

  const autoRentalSchema = buildAutoRentalSchema({
    name: vendor.name,
    url: `/vendors/${vendor.slug}`,
    city: vendor.city,
    state: vendor.state,
    phone: vendor.phone,
    email: vendor.email,
  });

  const organizationSchema = buildOrganizationSchema({
    name: vendor.name,
    url: `/vendors/${vendor.slug}`,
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
            <Link href="/search" className="hover:text-foreground transition-colors">
              Search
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

      {/* ── Main Content ── */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 md:py-14 space-y-12">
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
            <div className="grid gap-6 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
              {fleet.map((vehicle, i) => (
                <VehicleCard key={vehicle.id} vehicle={vehicle} priority={i < 3} />
              ))}
            </div>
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

        {/* Reviews Section */}
        <section>
          <div className="flex items-center gap-3 mb-6">
            <h2 className="text-xl md:text-2xl font-bold text-foreground">
              Customer Reviews
            </h2>
            {vendor.reviewCount > 0 && (
              <span className="text-sm text-muted-foreground">
                ({vendor.reviewCount})
              </span>
            )}
          </div>

          {vendor.reviews.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="h-8 w-8 text-muted-foreground" />}
              title="No reviews yet"
              description="This vendor hasn't received any reviews yet. Be the first to share your experience after renting."
              actionLabel="Browse vehicles"
              actionHref={`/search?vendor=${vendor.slug}`}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {vendor.reviews.map((review) => (
                <ReviewCard key={review.id} review={review} />
              ))}
            </div>
          )}
        </section>

        {/* Branches / Locations */}
        {vendor.branches.length > 0 && (
          <section>
            <h2 className="text-xl md:text-2xl font-bold text-foreground mb-6">
              Locations
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
      </main>

      <SiteFooter />
    </div>
  );
}
