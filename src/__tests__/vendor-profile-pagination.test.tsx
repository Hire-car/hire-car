/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, screen, within } from "@testing-library/react";

// ── Hoisted mocks for Server Component integration testing ─────────────────
const {
  mockNotFound,
  mockRedirect,
  mockGetEffectiveVendorPlan,
  mockGetPublishedReviews,
  mockSupabaseState,
  mockCreateAdminClient,
} = vi.hoisted(() => {
  class NextNotFoundError extends Error {
    constructor() {
      super("NEXT_NOT_FOUND");
      this.name = "NextNotFoundError";
    }
  }
  class NextRedirectError extends Error {
    url: string;
    constructor(url: string) {
      super(`NEXT_REDIRECT:${url}`);
      this.name = "NextRedirectError";
      this.url = url;
    }
  }

  type MockBranch = {
    id: string;
    name: string;
    city: string;
    state: string;
    suburb?: string | null;
    status: string;
    is_deleted?: boolean;
  };

  type MockOrg = {
    id: string;
    name: string;
    slug: string;
    status: string;
    billing_email: string | null;
    website: string | null;
    phone: string | null;
    logo_url: string | null;
    bio: string | null;
    about_business: string | null;
    vendor_faqs: { question: string; answer: string }[];
    created_at: string;
    branches: MockBranch[];
  };

  type MockVehicle = {
    id: string;
    organization_id: string;
    slug: string;
    title: string;
    make: string;
    model: string;
    year: number;
    seats: number;
    fuel: string;
    transmission: string;
    category: string;
    price_per_day_aud: number;
    offer_price_aud?: number | null;
    weekly_rate_aud?: number | null;
    instant_book?: boolean;
    no_hidden_fees?: boolean;
    status: string;
    is_deleted: boolean;
    is_public: boolean;
    organizations: { name: string; slug: string; status: string };
    branches: MockBranch;
    vehicle_images: { storage_path: string; approved: boolean; sort_order: number }[];
  };

  const state: {
    organizations: MockOrg[];
    vehicles: MockVehicle[];
    simulatePgrst103OnEmptyRange: boolean;
    lastRangeCalled: [number, number] | null;
    lastOrdersCalled: Array<{ column: string; ascending: boolean }>;
  } = {
    organizations: [],
    vehicles: [],
    simulatePgrst103OnEmptyRange: false,
    lastRangeCalled: null,
    lastOrdersCalled: [],
  };

  function getNestedValue(row: Record<string, unknown>, path: string): unknown {
    const parts = path.split(".");
    let curr: unknown = row;
    for (const p of parts) {
      if (curr == null || typeof curr !== "object") return undefined;
      curr = (curr as Record<string, unknown>)[p];
    }
    return curr;
  }

  function makeQueryBuilder(table: string) {
    const eqFilters: Array<{ column: string; value: unknown }> = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];
    let rangeBounds: [number, number] | null = null;
    let selectOpts: { count?: string; head?: boolean } | undefined;

    const execute = () => {
      const source: Record<string, unknown>[] =
        table === "organizations"
          ? (state.organizations as unknown as Record<string, unknown>[])
          : table === "vehicles"
            ? (state.vehicles as unknown as Record<string, unknown>[])
            : [];

      const filtered = source.filter((row) =>
        eqFilters.every(({ column, value }) => getNestedValue(row, column) === value),
      );

      const sorted = [...filtered].sort((a, b) => {
        for (const ord of orders) {
          const av = getNestedValue(a, ord.column);
          const bv = getNestedValue(b, ord.column);
          if (av === bv) continue;
          if (typeof av === "number" && typeof bv === "number") {
            return ord.ascending ? av - bv : bv - av;
          }
          const as = String(av ?? "");
          const bs = String(bv ?? "");
          return ord.ascending ? as.localeCompare(bs) : bs.localeCompare(as);
        }
        return 0;
      });

      if (table === "vehicles") {
        state.lastOrdersCalled = [...orders];
        state.lastRangeCalled = rangeBounds;
      }

      const exactCount = sorted.length;

      if (selectOpts?.head) {
        return { data: null, count: exactCount, error: null };
      }

      if (rangeBounds) {
        const [from, to] = rangeBounds;
        if (state.simulatePgrst103OnEmptyRange && from > 0 && from >= exactCount) {
          return {
            data: null,
            count: null,
            error: { code: "PGRST103", message: "Requested range not satisfiable" },
          };
        }
        const sliced = sorted.slice(from, to + 1);
        return {
          data: sliced,
          count: selectOpts?.count === "exact" ? exactCount : null,
          error: null,
        };
      }

      return {
        data: sorted,
        count: selectOpts?.count === "exact" ? exactCount : null,
        error: null,
      };
    };

    const builder = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        selectOpts = opts;
        return builder;
      },
      eq(column: string, value: unknown) {
        eqFilters.push({ column, value });
        return builder;
      },
      order(column: string, opts?: { ascending?: boolean }) {
        orders.push({ column, ascending: opts?.ascending !== false });
        return builder;
      },
      range(from: number, to: number) {
        rangeBounds = [from, to];
        return builder;
      },
      single() {
        const res = execute();
        const first = Array.isArray(res.data) ? res.data[0] ?? null : null;
        return Promise.resolve({
          data: first,
          error: first ? null : { code: "PGRST116", message: "No rows" },
        });
      },
      maybeSingle() {
        const res = execute();
        const first = Array.isArray(res.data) ? res.data[0] ?? null : null;
        return Promise.resolve({ data: first, error: null });
      },
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?: ((value: ReturnType<typeof execute>) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return Promise.resolve(execute()).then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  return {
    mockNotFound: vi.fn(() => {
      throw new NextNotFoundError();
    }),
    mockRedirect: vi.fn((url: string) => {
      throw new NextRedirectError(url);
    }),
    mockGetEffectiveVendorPlan: vi.fn(),
    mockGetPublishedReviews: vi.fn(),
    mockSupabaseState: state,
    mockCreateAdminClient: vi.fn(() => ({
      from: (table: string) => makeQueryBuilder(table),
    })),
  };
});

vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
  redirect: mockRedirect,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mockCreateAdminClient,
}));

vi.mock("@/lib/billing/get-effective-plan", () => ({
  getEffectiveVendorPlan: mockGetEffectiveVendorPlan,
}));

vi.mock("@/lib/data/reviews", () => ({
  getPublishedReviews: mockGetPublishedReviews,
}));

vi.mock("@/components/server-site-header", () => ({
  SiteHeader: () => <header data-testid="site-header">Header</header>,
}));

vi.mock("@/components/site-footer", () => ({
  SiteFooter: () => <footer data-testid="site-footer">Footer</footer>,
}));

vi.mock("@/components/vehicle-card", () => ({
  VehicleCard: ({ vehicle }: { vehicle: { id: string; title: string; slug: string; pricePerDayAud: number } }) => (
    <article data-testid="vehicle-card" data-vehicle-id={vehicle.id}>
      <a href={`/cars/${vehicle.slug}`}>{vehicle.title}</a>
      <span>${vehicle.pricePerDayAud}/day</span>
    </article>
  ),
}));

vi.mock("@/components/reviews/review-carousel", () => ({
  ReviewCarousel: ({ heading }: { heading: string }) => (
    <div data-testid="review-carousel">{heading}</div>
  ),
}));

import {
  VENDOR_FLEET_PAGE_SIZE,
  buildPaginationSequence,
  buildVendorProfileCanonicalUrl,
  buildVendorProfileHref,
  buildVendorProfileTitle,
  computeVendorPaginationMeta,
  fetchVendorVehiclesPage,
  parseVendorPageParam,
  pickSupportedVendorSearchParams,
} from "@/lib/vendor/fleet-pagination";
import { VendorFleetPagination } from "@/components/vendor/vendor-fleet-pagination";
import VendorPage, { generateMetadata } from "@/app/(public)/vendors/[slug]/page";

// ── Test Fixture Builders ──────────────────────────────────────────────────
function createVendorOrg(overrides: Partial<(typeof mockSupabaseState.organizations)[number]> = {}) {
  return {
    id: "org-techtonika",
    name: "Techtonika Autolink Pty Ltd",
    slug: "techtonika-autolink-pty-ltd-nsj95",
    status: "approved",
    billing_email: "info@techtonika.example.com",
    website: "https://techtonika.example.com",
    phone: "0452653745",
    logo_url: null,
    bio: "Trusted local operator in Sydney.",
    about_business: "Independent car rental fleet serving Western Sydney.",
    vendor_faqs: [{ question: "Do you accept debit cards?", answer: "Yes." }],
    created_at: "2026-01-15T00:00:00.000Z",
    branches: [
      {
        id: "br-1",
        name: "Saint Marys Depot",
        city: "Saint Marys",
        state: "NSW",
        suburb: "Saint Marys",
        status: "approved",
        is_deleted: false,
      },
    ],
    ...overrides,
  };
}

function createVehiclesForOrg(
  org: ReturnType<typeof createVendorOrg>,
  count: number,
  options: { samePrice?: number } = {},
) {
  return Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    const padded = String(n).padStart(3, "0");
    return {
      id: `veh-${padded}`,
      organization_id: org.id,
      slug: `vehicle-${padded}`,
      title: `2025 Toyota Corolla #${padded}`,
      make: "Toyota",
      model: `Corolla ${padded}`,
      year: 2025,
      seats: 5,
      fuel: "Hybrid",
      transmission: "Automatic",
      category: "Sedan",
      price_per_day_aud: options.samePrice ?? 50 + n,
      offer_price_aud: null,
      weekly_rate_aud: null,
      instant_book: false,
      no_hidden_fees: true,
      status: "approved",
      is_deleted: false,
      is_public: true,
      organizations: { name: org.name, slug: org.slug, status: org.status },
      branches: org.branches[0],
      vehicle_images: [{ storage_path: `vehicles/${padded}.jpg`, approved: true, sort_order: 0 }],
    };
  });
}

describe("Enterprise Vendor Profile Server-Side Pagination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseState.organizations = [];
    mockSupabaseState.vehicles = [];
    mockSupabaseState.simulatePgrst103OnEmptyRange = false;
    mockSupabaseState.lastRangeCalled = null;
    mockSupabaseState.lastOrdersCalled = [];

    mockGetEffectiveVendorPlan.mockResolvedValue({
      plan: { code: "pro", name: "Pro", vehicleLimit: 50 },
      planCode: "pro",
      planName: "Pro",
      vehicleLimit: 50,
      status: "active",
      source: "organization",
      requiresPayment: false,
      paymentSource: "stripe",
      currentPeriodEnd: "2027-01-01T00:00:00.000Z",
      cancelAtPeriodEnd: false,
      billingInterval: "month",
      stripeCustomerId: "cus_123",
      stripeSubscriptionId: "sub_123",
    });

    mockGetPublishedReviews.mockResolvedValue({
      reviews: [],
      count: 0,
      averageRating: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  // ── Pure Pagination Logic, URL Parsing & SEO Helpers ─────────────────────
  describe("URL parameter parsing, canonicals, and pagination math", () => {
    it("uses 12 vehicles per page as the central configurable default", () => {
      expect(VENDOR_FLEET_PAGE_SIZE).toBe(12);
    });

    it("parses valid, redirect-page-1, and invalid ?page= parameters strictly (Test 18)", () => {
      expect(parseVendorPageParam(undefined)).toEqual({ status: "default", page: 1 });
      expect(parseVendorPageParam("1")).toEqual({ status: "redirect_to_base", page: 1 });
      expect(parseVendorPageParam("2")).toEqual({ status: "valid", page: 2 });
      expect(parseVendorPageParam("15")).toEqual({ status: "valid", page: 15 });

      const invalidValues: Array<string | string[]> = [
        "",
        "0",
        "-1",
        "-50",
        "abc",
        "1.5",
        "01",
        "02",
        "2 ",
        " 2",
        "1e2",
        "999999999999999999",
        ["2", "3"],
      ];
      for (const bad of invalidValues) {
        expect(parseVendorPageParam(bad)).toEqual({ status: "invalid" });
      }
    });

    it("generates clean base URLs without ?page=1 and preserves supported query params (Test 23 & 26)", () => {
      expect(buildVendorProfileHref("techtonika-autolink-pty-ltd-nsj95", 1)).toBe(
        "/vendors/techtonika-autolink-pty-ltd-nsj95",
      );
      expect(buildVendorProfileHref("techtonika-autolink-pty-ltd-nsj95", 2)).toBe(
        "/vendors/techtonika-autolink-pty-ltd-nsj95?page=2",
      );
      expect(
        buildVendorProfileHref("techtonika-autolink-pty-ltd-nsj95", 3, {
          sort: "price_asc",
          category: "suv",
          page: "99",
        }),
      ).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95?category=suv&sort=price_asc&page=3");
      expect(
        buildVendorProfileHref("techtonika-autolink-pty-ltd-nsj95", 1, {
          sort: "price_asc",
        }),
      ).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95?sort=price_asc");

      // Unsupported arbitrary query noise is stripped by default allowlist
      expect(
        pickSupportedVendorSearchParams({ utm_source: "google", fbclid: "abc" }),
      ).toBeUndefined();
      // Explicitly allowed filter/sort keys are preserved
      expect(
        pickSupportedVendorSearchParams(
          { sort: "price_asc", utm_source: "google", page: "2" },
          ["sort"],
        ),
      ).toEqual({ sort: "price_asc" });
    });

    it("builds self-referencing canonical URLs and distinct titles for page 1 vs page 2+ (Test 25)", () => {
      const slug = "techtonika-autolink-pty-ltd-nsj95";
      expect(buildVendorProfileCanonicalUrl(slug, 1)).toBe(
        `https://www.hirecarmarketplace.com.au/vendors/${slug}`,
      );
      expect(buildVendorProfileCanonicalUrl(slug, 2)).toBe(
        `https://www.hirecarmarketplace.com.au/vendors/${slug}?page=2`,
      );
      expect(buildVendorProfileCanonicalUrl(slug, 4)).toBe(
        `https://www.hirecarmarketplace.com.au/vendors/${slug}?page=4`,
      );

      expect(buildVendorProfileTitle("Techtonika Autolink Pty Ltd", " in Saint Marys, NSW", 1)).toBe(
        "Techtonika Autolink Pty Ltd - Car Rental in Saint Marys, NSW",
      );
      expect(buildVendorProfileTitle("Techtonika Autolink Pty Ltd", " in Saint Marys, NSW", 2)).toBe(
        "Techtonika Autolink Pty Ltd - Vehicles - Page 2",
      );
    });

    it("builds ellipsis sequences cleanly for long page counts", () => {
      expect(buildPaginationSequence(1, 3)).toEqual([1, 2, 3]);
      expect(buildPaginationSequence(1, 12)).toEqual([1, 2, 3, 4, "ellipsis", 12]);
      expect(buildPaginationSequence(6, 12)).toEqual([1, "ellipsis", 5, 6, 7, "ellipsis", 12]);
      expect(buildPaginationSequence(12, 12)).toEqual([1, "ellipsis", 9, 10, 11, 12]);
    });

    it("computes exact boundary pagination metadata for 0, 1, 12, 13, 24, 25, 35 vehicles", () => {
      expect(computeVendorPaginationMeta(0, 1)).toMatchObject({
        totalPages: 0,
        showPagination: false,
        isOutOfRange: false,
        rangeStart: 0,
        rangeEnd: 0,
      });
      expect(computeVendorPaginationMeta(1, 1)).toMatchObject({
        totalPages: 1,
        showPagination: false,
        rangeStart: 1,
        rangeEnd: 1,
      });
      expect(computeVendorPaginationMeta(12, 1)).toMatchObject({
        totalPages: 1,
        showPagination: false,
        rangeStart: 1,
        rangeEnd: 12,
      });
      expect(computeVendorPaginationMeta(13, 2)).toMatchObject({
        totalPages: 2,
        showPagination: true,
        rangeStart: 13,
        rangeEnd: 13,
        hasPrevious: true,
        hasNext: false,
      });
      expect(computeVendorPaginationMeta(24, 2)).toMatchObject({
        totalPages: 2,
        rangeStart: 13,
        rangeEnd: 24,
        hasNext: false,
      });
      expect(computeVendorPaginationMeta(25, 3)).toMatchObject({
        totalPages: 3,
        rangeStart: 25,
        rangeEnd: 25,
      });
      expect(computeVendorPaginationMeta(35, 3)).toMatchObject({
        totalPages: 3,
        rangeStart: 25,
        rangeEnd: 35,
        hasPrevious: true,
        hasNext: false,
      });
    });
  });

  // ── Server-Side Fleet Query, Boundaries, Visibility & Determinism ────────
  describe("Server-side Supabase pagination query & visibility enforcement", () => {
    it("handles boundary fleet counts: 0, 1, 12, 13, 24, 25, 35, 17 (OCR), and 48 (EASY WAY) (Tests 1-13)", async () => {
      const org = createVendorOrg();

      const cases: Array<{ total: number; expectedPageSizes: number[] }> = [
        { total: 0, expectedPageSizes: [0] },
        { total: 1, expectedPageSizes: [1] },
        { total: 3, expectedPageSizes: [3] }, // Techtonika live count
        { total: 12, expectedPageSizes: [12] },
        { total: 13, expectedPageSizes: [12, 1] },
        { total: 17, expectedPageSizes: [12, 5] }, // OCR live count
        { total: 24, expectedPageSizes: [12, 12] },
        { total: 25, expectedPageSizes: [12, 12, 1] },
        { total: 35, expectedPageSizes: [12, 12, 11] },
        { total: 48, expectedPageSizes: [12, 12, 12, 12] }, // EASY WAY live count
      ];

      for (const { total, expectedPageSizes } of cases) {
        mockSupabaseState.organizations = [org];
        mockSupabaseState.vehicles = createVehiclesForOrg(org, total);

        const seenIds = new Set<string>();
        const orderedIds: string[] = [];

        for (let p = 1; p <= expectedPageSizes.length; p++) {
          const result = await fetchVendorVehiclesPage({
            organizationId: org.id,
            page: p,
          });

          expect(result.totalCount).toBe(total);
          expect(result.vehicles).toHaveLength(expectedPageSizes[p - 1]);
          expect(result.isOutOfRange).toBe(false);

          // Verify server-side range bounds rather than fetching all rows
          const expectedFrom = (p - 1) * VENDOR_FLEET_PAGE_SIZE;
          const expectedTo = expectedFrom + VENDOR_FLEET_PAGE_SIZE - 1;
          expect(mockSupabaseState.lastRangeCalled).toEqual([expectedFrom, expectedTo]);

          // Verify deterministic ordering: price_per_day_aud ASC, id ASC
          expect(mockSupabaseState.lastOrdersCalled).toEqual([
            { column: "price_per_day_aud", ascending: true },
            { column: "id", ascending: true },
          ]);

          for (const v of result.vehicles) {
            expect(seenIds.has(v.id)).toBe(false); // Zero overlap across pages
            seenIds.add(v.id);
            orderedIds.push(v.id);
          }
        }

        // Zero missing vehicles across all pages
        expect(seenIds.size).toBe(total);
        expect(orderedIds).toHaveLength(total);

        // Requesting one page past the last valid page is marked out of range
        const overflowPage = Math.max(1, expectedPageSizes.length) + 1;
        const overflow = await fetchVendorVehiclesPage({
          organizationId: org.id,
          page: overflowPage,
        });
        expect(overflow.isOutOfRange).toBe(true);
        expect(overflow.vehicles).toEqual([]);
        expect(overflow.totalCount).toBe(total);
      }
    });

    it("prevents overlap or skipped vehicles when all vehicles share identical daily prices (Tests 11 & 12)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      // Shuffle input order with identical $79/day price
      const raw = createVehiclesForOrg(org, 35, { samePrice: 79 }).reverse();
      mockSupabaseState.vehicles = raw;

      const p1 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 1 });
      const p2 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 2 });
      const p3 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 3 });

      expect(p1.vehicles.map((v) => v.id)).toEqual(
        Array.from({ length: 12 }, (_, i) => `veh-${String(i + 1).padStart(3, "0")}`),
      );
      expect(p2.vehicles.map((v) => v.id)).toEqual(
        Array.from({ length: 12 }, (_, i) => `veh-${String(i + 13).padStart(3, "0")}`),
      );
      expect(p3.vehicles.map((v) => v.id)).toEqual(
        Array.from({ length: 11 }, (_, i) => `veh-${String(i + 25).padStart(3, "0")}`),
      );

      const allIds = [...p1.vehicles, ...p2.vehicles, ...p3.vehicles].map((v) => v.id);
      expect(new Set(allIds).size).toBe(35);
    });

    it("excludes deleted vehicles, unapproved/unpublished vehicles, deleted branches, and other vendors from BOTH results and exact total count (Tests 13-16)", async () => {
      const org = createVendorOrg();
      const otherOrg = createVendorOrg({ id: "org-other", slug: "other-vendor" });
      mockSupabaseState.organizations = [org, otherOrg];

      const eligible = createVehiclesForOrg(org, 14);
      const deletedVehicle = {
        ...createVehiclesForOrg(org, 1)[0],
        id: "veh-deleted",
        slug: "veh-deleted",
        is_deleted: true,
      };
      const pendingVehicle = {
        ...createVehiclesForOrg(org, 1)[0],
        id: "veh-pending",
        slug: "veh-pending",
        status: "pending",
      };
      const suspendedVehicle = {
        ...createVehiclesForOrg(org, 1)[0],
        id: "veh-suspended",
        slug: "veh-suspended",
        status: "suspended",
      };
      const unpublishedVehicle = {
        ...createVehiclesForOrg(org, 1)[0],
        id: "veh-unpublished",
        slug: "veh-unpublished",
        is_public: false,
      };
      const deletedBranchVehicle = {
        ...createVehiclesForOrg(org, 1)[0],
        id: "veh-del-branch",
        slug: "veh-del-branch",
        branches: { ...org.branches[0], id: "br-del", is_deleted: true },
      };
      const unapprovedBranchVehicle = {
        ...createVehiclesForOrg(org, 1)[0],
        id: "veh-pend-branch",
        slug: "veh-pend-branch",
        branches: { ...org.branches[0], id: "br-pend", status: "pending" },
      };
      const otherVendorVehicle = {
        ...createVehiclesForOrg(otherOrg, 1)[0],
        id: "veh-other-vendor",
        slug: "veh-other-vendor",
      };

      mockSupabaseState.vehicles = [
        ...eligible,
        deletedVehicle,
        pendingVehicle,
        suspendedVehicle,
        unpublishedVehicle,
        deletedBranchVehicle,
        unapprovedBranchVehicle,
        otherVendorVehicle,
      ];

      // Total DB rows = 21, but ONLY 14 are eligible public listings for this vendor
      const page1 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 1 });
      const page2 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 2 });

      expect(page1.totalCount).toBe(14);
      expect(page1.totalPages).toBe(2);
      expect(page1.vehicles).toHaveLength(12);

      expect(page2.totalCount).toBe(14);
      expect(page2.vehicles).toHaveLength(2);

      const returnedIds = [...page1.vehicles, ...page2.vehicles].map((v) => v.id);
      expect(returnedIds).not.toContain("veh-deleted");
      expect(returnedIds).not.toContain("veh-pending");
      expect(returnedIds).not.toContain("veh-suspended");
      expect(returnedIds).not.toContain("veh-unpublished");
      expect(returnedIds).not.toContain("veh-del-branch");
      expect(returnedIds).not.toContain("veh-pend-branch");
      expect(returnedIds).not.toContain("veh-other-vendor");
    });

    it("hides ALL vehicles immediately on Page 1 and marks Page 2+ out-of-range when vendor subscription is expired/canceled (Test 17)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 35);

      mockGetEffectiveVendorPlan.mockResolvedValue({
        plan: null,
        planCode: null,
        planName: null,
        vehicleLimit: null,
        status: "canceled",
        source: "none",
        requiresPayment: true,
        paymentSource: null,
        currentPeriodEnd: "2026-11-01T00:00:00.000Z",
        cancelAtPeriodEnd: false,
        billingInterval: "month",
        stripeCustomerId: "cus_123",
        stripeSubscriptionId: "sub_123",
      });

      const page1 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 1 });
      expect(page1.vehicles).toEqual([]);
      expect(page1.totalCount).toBe(0);
      expect(page1.isOutOfRange).toBe(false);

      const page2 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 2 });
      expect(page2.vehicles).toEqual([]);
      expect(page2.totalCount).toBe(0);
      expect(page2.isOutOfRange).toBe(true);
    });

    it("handles PostgREST PGRST103 (416 Range Not Satisfiable) cleanly on out-of-range page (Test 19)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 3);
      mockSupabaseState.simulatePgrst103OnEmptyRange = true;

      const page2 = await fetchVendorVehiclesPage({ organizationId: org.id, page: 2 });
      expect(page2.isOutOfRange).toBe(true);
      expect(page2.vehicles).toEqual([]);
      expect(page2.totalCount).toBe(3);
    });
  });

  // ── Pagination UI Component Tests ────────────────────────────────────────
  describe("VendorFleetPagination UI & crawlable anchors", () => {
    it("renders nothing when totalCount <= 12 (0, 1, 3, 12 vehicles)", () => {
      for (const count of [0, 1, 3, 12]) {
        const { container } = render(
          <VendorFleetPagination
            vendorSlug="techtonika-autolink-pty-ltd-nsj95"
            currentPage={1}
            totalCount={count}
          />,
        );
        expect(container.firstChild).toBeNull();
        cleanup();
      }
    });

    it("renders accurate range, disabled Previous on Page 1, and crawlable anchors for 35 vehicles (Test 26)", () => {
      render(
        <VendorFleetPagination
          vendorSlug="techtonika-autolink-pty-ltd-nsj95"
          currentPage={1}
          totalCount={35}
        />,
      );

      expect(screen.getByTestId("vendor-fleet-pagination-summary").textContent).toBe(
        "Showing 1–12 of 35 vehicles",
      );

      const nav = screen.getByRole("navigation", { name: "Available fleet pagination" });
      const prevDisabled = within(nav).getByLabelText("Previous page");
      expect(prevDisabled.tagName).toBe("SPAN");
      expect(prevDisabled.getAttribute("aria-disabled")).toBe("true");

      const page1 = within(nav).getByRole("link", { name: "Page 1" });
      expect(page1.getAttribute("href")).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95");
      expect(page1.getAttribute("aria-current")).toBe("page");

      const page2 = within(nav).getByRole("link", { name: "Page 2" });
      expect(page2.getAttribute("href")).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95?page=2");

      const page3 = within(nav).getByRole("link", { name: "Page 3" });
      expect(page3.getAttribute("href")).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95?page=3");

      const nextLink = within(nav).getByRole("link", { name: "Next page" });
      expect(nextLink.getAttribute("href")).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95?page=2");
    });

    it("renders accurate final page range and disabled Next on last page (Page 3 of 35)", () => {
      render(
        <VendorFleetPagination
          vendorSlug="techtonika-autolink-pty-ltd-nsj95"
          currentPage={3}
          totalCount={35}
        />,
      );

      expect(screen.getByTestId("vendor-fleet-pagination-summary").textContent).toBe(
        "Showing 25–35 of 35 vehicles",
      );

      const prevLink = screen.getByRole("link", { name: "Previous page" });
      expect(prevLink.getAttribute("href")).toBe("/vendors/techtonika-autolink-pty-ltd-nsj95?page=2");

      const nextDisabled = screen.getByLabelText("Next page");
      expect(nextDisabled.tagName).toBe("SPAN");
      expect(nextDisabled.getAttribute("aria-disabled")).toBe("true");
    });

    it("links Previous on Page 2 cleanly back to the base URL without ?page=1", () => {
      render(
        <VendorFleetPagination
          vendorSlug="ocr-car-rentals-9v88t"
          currentPage={2}
          totalCount={17}
        />,
      );

      expect(screen.getByTestId("vendor-fleet-pagination-summary").textContent).toBe(
        "Showing 13–17 of 17 vehicles",
      );
      expect(screen.getByRole("link", { name: "Previous page" }).getAttribute("href")).toBe(
        "/vendors/ocr-car-rentals-9v88t",
      );
      expect(screen.getByRole("link", { name: "Page 1" }).getAttribute("href")).toBe(
        "/vendors/ocr-car-rentals-9v88t",
      );
    });

    it("renders ellipses cleanly for large fleets (e.g., 12 pages) without duplicate page links", () => {
      render(
        <VendorFleetPagination
          vendorSlug="mega-fleet"
          currentPage={6}
          totalCount={144}
        />,
      );

      const nav = screen.getByRole("navigation", { name: "Available fleet pagination" });
      expect(nav.textContent).toContain("…");
      expect(within(nav).getAllByRole("link", { name: "Page 1" })).toHaveLength(1);
      expect(within(nav).getAllByRole("link", { name: "Page 6" })).toHaveLength(1);
      expect(within(nav).getAllByRole("link", { name: "Page 12" })).toHaveLength(1);
    });
  });

  // ── Full VendorPage & generateMetadata Integration Tests ─────────────────
  describe("VendorPage & generateMetadata end-to-end server behavior", () => {
    it("renders Techtonika (3 vehicles) on base page with no pagination and 404s on ?page=2", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 3);

      const element = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({}),
      });
      render(element);

      expect(screen.getByTestId("vendor-vehicle-count").textContent).toContain("3 vehicles");
      expect(screen.getAllByTestId("vehicle-card")).toHaveLength(3);
      expect(screen.queryByTestId("vendor-fleet-pagination")).toBeNull();
      // Preserves existing vendor profile sections (Test 24)
      expect(screen.getByTestId("vendor-digital-card")).toBeTruthy();
      expect(screen.getByText("About the Business")).toBeTruthy();
      expect(screen.getByText("Frequently Asked Questions")).toBeTruthy();
      expect(screen.getByText("Locations")).toBeTruthy();

      await expect(
        VendorPage({
          params: Promise.resolve({ slug: org.slug }),
          searchParams: Promise.resolve({ page: "2" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    });

    it("renders zero-vehicle vendor with existing EmptyState and no pagination (Test 1)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = [];

      const element = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({}),
      });
      render(element);

      expect(screen.getByText("No vehicles available")).toBeTruthy();
      expect(screen.queryByTestId("vendor-fleet-pagination")).toBeNull();
    });

    it("supports direct URL sharing, refresh on page 2, and back/forward navigation across 35 vehicles (Tests 20, 21, 22, 24)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 35);

      // Step 1: Visit Page 1
      const page1El = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({}),
      });
      render(page1El);
      expect(screen.getByTestId("vendor-vehicle-count").textContent).toContain("35 vehicles");
      expect(screen.getAllByTestId("vehicle-card")).toHaveLength(12);
      expect(screen.getByTestId("vendor-fleet-pagination-summary").textContent).toBe(
        "Showing 1–12 of 35 vehicles",
      );
      const page1Ids = screen
        .getAllByTestId("vehicle-card")
        .map((el) => el.getAttribute("data-vehicle-id"));
      cleanup();

      // Step 2: Navigate / Refresh on Page 2 (?page=2)
      const page2El = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({ page: "2" }),
      });
      render(page2El);
      expect(screen.getByTestId("vendor-vehicle-count").textContent).toContain("35 vehicles");
      expect(screen.getAllByTestId("vehicle-card")).toHaveLength(12);
      expect(screen.getByTestId("vendor-fleet-pagination-summary").textContent).toBe(
        "Showing 13–24 of 35 vehicles",
      );
      expect(screen.getByRole("link", { name: "Page 2" }).getAttribute("aria-current")).toBe(
        "page",
      );
      const page2Ids = screen
        .getAllByTestId("vehicle-card")
        .map((el) => el.getAttribute("data-vehicle-id"));
      cleanup();

      // Step 3: Direct shared URL to Page 3 (?page=3)
      const page3El = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({ page: "3" }),
      });
      render(page3El);
      expect(screen.getAllByTestId("vehicle-card")).toHaveLength(11);
      expect(screen.getByTestId("vendor-fleet-pagination-summary").textContent).toBe(
        "Showing 25–35 of 35 vehicles",
      );
      const page3Ids = screen
        .getAllByTestId("vehicle-card")
        .map((el) => el.getAttribute("data-vehicle-id"));
      cleanup();

      // Step 4: Simulate browser Back to Page 2 -> exact same vehicles
      const backToPage2El = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({ page: "2" }),
      });
      render(backToPage2El);
      const backPage2Ids = screen
        .getAllByTestId("vehicle-card")
        .map((el) => el.getAttribute("data-vehicle-id"));
      expect(backPage2Ids).toEqual(page2Ids);
      cleanup();

      // Step 5: Simulate browser Forward to Page 3 -> exact same vehicles
      const forwardToPage3El = await VendorPage({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({ page: "3" }),
      });
      render(forwardToPage3El);
      const forwardPage3Ids = screen
        .getAllByTestId("vehicle-card")
        .map((el) => el.getAttribute("data-vehicle-id"));
      expect(forwardPage3Ids).toEqual(page3Ids);

      // Union across all 3 pages = 35 unique vehicles
      const combined = [...page1Ids, ...page2Ids, ...page3Ids];
      expect(combined).toHaveLength(35);
      expect(new Set(combined).size).toBe(35);
    });

    it("redirects ?page=1 cleanly to the base vendor URL without duplicate query params", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 20);

      await expect(
        VendorPage({
          params: Promise.resolve({ slug: org.slug }),
          searchParams: Promise.resolve({ page: "1" }),
        }),
      ).rejects.toThrow(`NEXT_REDIRECT:/vendors/${org.slug}`);
      expect(mockRedirect).toHaveBeenCalledWith(`/vendors/${org.slug}`);
    });

    it("returns 404 (notFound) for invalid ?page= parameters, out-of-range pages, and unapproved vendors (Tests 17, 18, 19)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 24);

      for (const bad of ["0", "-2", "abc", "1.5", "02", "", ["2", "3"]]) {
        await expect(
          VendorPage({
            params: Promise.resolve({ slug: org.slug }),
            searchParams: Promise.resolve({ page: bad }),
          }),
        ).rejects.toThrow("NEXT_NOT_FOUND");
      }

      // Page 3 when only 24 vehicles (2 pages) exist -> 404
      await expect(
        VendorPage({
          params: Promise.resolve({ slug: org.slug }),
          searchParams: Promise.resolve({ page: "3" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");

      // Unapproved vendor -> 404
      mockSupabaseState.organizations = [createVendorOrg({ status: "suspended" })];
      await expect(
        VendorPage({
          params: Promise.resolve({ slug: org.slug }),
          searchParams: Promise.resolve({}),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    });

    it("generates accurate self-referencing canonicals, titles, and robots metadata for Page 1, Page 2+, and invalid pages (Test 25)", async () => {
      const org = createVendorOrg();
      mockSupabaseState.organizations = [org];
      mockSupabaseState.vehicles = createVehiclesForOrg(org, 35);

      const meta1 = await generateMetadata({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({}),
      });
      expect(meta1.title).toBe("Techtonika Autolink Pty Ltd - Car Rental in Saint Marys, NSW");
      expect(meta1.alternates?.canonical).toBe(
        `https://www.hirecarmarketplace.com.au/vendors/${org.slug}`,
      );
      expect(meta1.robots).toMatchObject({ index: true, follow: true });

      const meta2 = await generateMetadata({
        params: Promise.resolve({ slug: org.slug }),
        searchParams: Promise.resolve({ page: "2" }),
      });
      expect(meta2.title).toBe("Techtonika Autolink Pty Ltd - Vehicles - Page 2");
      expect(meta2.alternates?.canonical).toBe(
        `https://www.hirecarmarketplace.com.au/vendors/${org.slug}?page=2`,
      );
      expect(meta2.openGraph?.url).toBe(
        `https://www.hirecarmarketplace.com.au/vendors/${org.slug}?page=2`,
      );
      expect(meta2.robots).toMatchObject({ index: true, follow: true });

      // Invalid or out-of-range page triggers notFound() in generateMetadata so bots get HTTP 404 + noindex
      await expect(
        generateMetadata({
          params: Promise.resolve({ slug: org.slug }),
          searchParams: Promise.resolve({ page: "abc" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");

      await expect(
        generateMetadata({
          params: Promise.resolve({ slug: org.slug }),
          searchParams: Promise.resolve({ page: "99" }),
        }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
    });
  });
});
