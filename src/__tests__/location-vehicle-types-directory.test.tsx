/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";

const mockDbState = vi.hoisted(() => ({
  vehicles: [] as Array<Record<string, unknown>>,
  subscriptions: [] as Array<Record<string, unknown>>,
  branchSubscriptions: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];

      const getRows = () => {
        if (table === "vehicles") return mockDbState.vehicles;
        if (table === "subscriptions") return mockDbState.subscriptions;
        if (table === "branch_subscriptions") return mockDbState.branchSubscriptions;
        return [];
      };

      const applyFilters = () =>
        getRows().filter((row) => filters.every((fn) => fn(row)));

      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push((row) => {
            if (col.includes(".")) {
              const [rel, field] = col.split(".");
              const nested = row[rel] as Record<string, unknown> | null | undefined;
              return nested?.[field] === val;
            }
            return row[col] === val;
          });
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push((row) => vals.includes(row[col]));
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        then: (
          onFulfilled?: (val: { data: unknown[]; error: null }) => unknown,
          onRejected?: (err: unknown) => unknown,
        ) => Promise.resolve({ data: applyFilters(), error: null }).then(onFulfilled, onRejected),
      };

      return builder;
    },
  }),
}));

import { searchVehicles } from "@/lib/search/typesense";
import { isCategorySlug, VEHICLE_CATEGORIES } from "@/lib/seo/categories";
import {
  buildLocationVehicleTypeItems,
  formatLocationVehicleTypeLabel,
  resolveCanonicalVehicleCategory,
} from "@/lib/locations/vehicle-types-directory";
import { LocationVehicleTypesDirectory } from "@/components/locations/location-vehicle-types-directory";

const rootDir = path.resolve(__dirname, "../..");

function makeDbVehicleRow(overrides: {
  id: string;
  city: string;
  state: string;
  category: string;
  orgId: string;
  status?: string;
  is_deleted?: boolean;
  is_public?: boolean;
  branchStatus?: string;
  branchDeleted?: boolean;
  orgStatus?: string;
}) {
  return {
    id: overrides.id,
    slug: `vehicle-${overrides.id}`,
    title: `2025 Test ${overrides.category}`,
    make: "Toyota",
    model: "Test",
    year: 2025,
    seats: 5,
    fuel: "Petrol",
    transmission: "Automatic",
    category: overrides.category,
    price_per_day_aud: 85,
    offer_price_aud: null,
    weekly_rate_aud: 500,
    monthly_rate_aud: null,
    daily_distance_limit_km: 200,
    extra_distance_fee_aud: null,
    instant_book: false,
    free_delivery: false,
    free_cancellation: true,
    no_hidden_fees: true,
    status: overrides.status ?? "approved",
    is_deleted: overrides.is_deleted ?? false,
    is_public: overrides.is_public ?? true,
    created_at: "2026-12-01T00:00:00Z",
    organizations: {
      id: overrides.orgId,
      name: `Vendor ${overrides.orgId}`,
      slug: `vendor-${overrides.orgId}`,
      status: overrides.orgStatus ?? "approved",
      logo_url: null,
      verified_at: "2026-01-01T00:00:00Z",
    },
    branches: {
      id: `branch-${overrides.id}`,
      name: `${overrides.city} Branch`,
      city: overrides.city,
      state: overrides.state,
      suburb: overrides.city,
      postcode: "2000",
      service_suburbs: [],
      status: overrides.branchStatus ?? "approved",
      is_deleted: overrides.branchDeleted ?? false,
    },
    vehicle_images: [],
    vehicle_features: [],
  };
}

describe("Location-Specific Vehicle Types Directory (Phase B & C QA Suite)", () => {
  const FUTURE_ISO = "2099-01-01T00:00:00Z";
  const PAST_ISO = "2020-01-01T00:00:00Z";

  beforeEach(() => {
    cleanup();
    mockDbState.subscriptions = [
      {
        organization_id: "org-active",
        status: "active",
        payment_source: "stripe",
        stripe_subscription_id: "sub_active_123",
        current_period_end: FUTURE_ISO,
      },
      {
        organization_id: "org-expired",
        status: "active", // stale DB status, past current_period_end -> zero-grace expired
        payment_source: "stripe",
        stripe_subscription_id: "sub_expired_456",
        current_period_end: PAST_ISO,
      },
      {
        organization_id: "org-canceled",
        status: "canceled",
        payment_source: "stripe",
        stripe_subscription_id: "sub_canceled_789",
        current_period_end: FUTURE_ISO,
      },
    ];
    mockDbState.branchSubscriptions = [];

    mockDbState.vehicles = [
      // Sydney eligible: 2 Sedan, 1 SUV, 1 Sports (alias -> Sports car)
      makeDbVehicleRow({ id: "syd-1", city: "Sydney", state: "NSW", category: "Sedan", orgId: "org-active" }),
      makeDbVehicleRow({ id: "syd-2", city: "Sydney", state: "NSW", category: "Sedan", orgId: "org-active" }),
      makeDbVehicleRow({ id: "syd-3", city: "Sydney", state: "NSW", category: "SUV", orgId: "org-active" }),
      makeDbVehicleRow({ id: "syd-4", city: "Sydney", state: "NSW", category: "Sports", orgId: "org-active" }),

      // Sydney INELIGIBLE (must ALL be excluded from facetCounts):
      // Deleted vehicle
      makeDbVehicleRow({ id: "syd-del-veh", city: "Sydney", state: "NSW", category: "Campervan", orgId: "org-active", is_deleted: true }),
      // Deleted branch
      makeDbVehicleRow({ id: "syd-del-br", city: "Sydney", state: "NSW", category: "Truck", orgId: "org-active", branchDeleted: true }),
      // Unpublished vehicle (is_public: false)
      makeDbVehicleRow({ id: "syd-priv", city: "Sydney", state: "NSW", category: "Minibus", orgId: "org-active", is_public: false }),
      // Expired subscription vendor (zero-grace period_end in past)
      makeDbVehicleRow({ id: "syd-exp-org", city: "Sydney", state: "NSW", category: "Convertible", orgId: "org-expired" }),
      // Canceled subscription vendor
      makeDbVehicleRow({ id: "syd-can-org", city: "Sydney", state: "NSW", category: "Coupe", orgId: "org-canceled" }),

      // Melbourne eligible: 2 Luxury, 1 Van
      makeDbVehicleRow({ id: "mel-1", city: "Melbourne", state: "VIC", category: "Luxury", orgId: "org-active" }),
      makeDbVehicleRow({ id: "mel-2", city: "Melbourne", state: "VIC", category: "Luxury", orgId: "org-active" }),
      makeDbVehicleRow({ id: "mel-3", city: "Melbourne", state: "VIC", category: "Van", orgId: "org-active" }),

      // Brisbane eligible: 1 Ute
      makeDbVehicleRow({ id: "bne-1", city: "Brisbane", state: "QLD", category: "Ute", orgId: "org-active" }),
    ];
  });

  afterEach(() => {
    cleanup();
  });

  it("1, 5, 6, 7, 8: Sydney shows ONLY Sydney eligible types and excludes zero-inventory, deleted vehicles, deleted branches, private listings, and expired/canceled vendors", async () => {
    const res = await searchVehicles("", { city: "Sydney" }, { page: 1, perPage: 24, includeFacets: true });
    const items = buildLocationVehicleTypeItems({
      citySlug: "sydney",
      displayCity: "Sydney",
      facetCategoryCounts: res.facetCounts?.category,
    });

    expect(items.map((i) => ({ category: i.category, count: i.count, href: i.href }))).toEqual([
      { category: "Sedan", count: 2, href: "/locations/sydney/sedan" },
      { category: "Sports car", count: 1, href: "/locations/sydney/sports-car" },
      { category: "SUV", count: 1, href: "/locations/sydney/suv" },
    ]);

    const slugs = items.map((i) => i.categorySlug);
    expect(slugs).not.toContain("campervan"); // deleted vehicle
    expect(slugs).not.toContain("truck"); // deleted branch
    expect(slugs).not.toContain("minibus"); // is_public: false
    expect(slugs).not.toContain("convertible"); // expired subscription
    expect(slugs).not.toContain("coupe"); // canceled subscription
    expect(slugs).not.toContain("luxury"); // Melbourne only
    expect(slugs).not.toContain("ute"); // Brisbane only
  });

  it("2: Melbourne shows ONLY Melbourne eligible vehicle types sorted by count descending", async () => {
    const res = await searchVehicles("", { city: "Melbourne" }, { page: 1, perPage: 24, includeFacets: true });
    const items = buildLocationVehicleTypeItems({
      citySlug: "melbourne",
      displayCity: "Melbourne",
      facetCategoryCounts: res.facetCounts?.category,
    });

    expect(items).toEqual([
      {
        category: "Luxury",
        categorySlug: "luxury",
        href: "/locations/melbourne/luxury",
        label: "Luxury car hire in Melbourne",
        count: 2,
      },
      {
        category: "Van",
        categorySlug: "van",
        href: "/locations/melbourne/van",
        label: "Van hire in Melbourne",
        count: 1,
      },
    ]);
  });

  it("3: Brisbane shows ONLY Brisbane eligible vehicle types (single category renders cleanly without toggle)", async () => {
    const res = await searchVehicles("", { city: "Brisbane" }, { page: 1, perPage: 24, includeFacets: true });
    const items = buildLocationVehicleTypeItems({
      citySlug: "brisbane",
      displayCity: "Brisbane",
      facetCategoryCounts: res.facetCounts?.category,
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      category: "Ute",
      href: "/locations/brisbane/ute",
      label: "Ute hire in Brisbane",
      count: 1,
    });

    render(<LocationVehicleTypesDirectory displayCity="Brisbane" items={items} />);
    expect(screen.getByRole("heading", { name: "Vehicle Types in Brisbane" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ute hire in Brisbane" }).getAttribute("href")).toBe(
      "/locations/brisbane/ute",
    );
    expect(screen.queryByTestId("location-vehicle-types-toggle")).toBeNull();
  });

  it("4, 9, 10: Normalizes legacy 'Sports' -> 'Sports car', deduplicates variants, rejects unrecognized categories, generates canonical slugs, and sorts by count descending", () => {
    expect(resolveCanonicalVehicleCategory("Sports")).toBe("Sports car");
    expect(resolveCanonicalVehicleCategory("sports-car")).toBe("Sports car");
    expect(resolveCanonicalVehicleCategory("suv")).toBe("SUV");
    expect(resolveCanonicalVehicleCategory("People Mover")).toBe("People mover");
    expect(resolveCanonicalVehicleCategory("Hovercraft")).toBeNull();
    expect(resolveCanonicalVehicleCategory("")).toBeNull();

    const items = buildLocationVehicleTypeItems({
      citySlug: "Gold Coast",
      displayCity: "Gold Coast",
      facetCategoryCounts: {
        Sports: 3,
        "Sports car": 2,
        suv: 4,
        SUV: 5,
        "People mover": 1,
        Hovercraft: 99,
        Sedan: 0,
        Van: -2,
      },
    });

    expect(items.map((i) => ({ category: i.category, slug: i.categorySlug, href: i.href, count: i.count }))).toEqual([
      { category: "SUV", slug: "suv", href: "/locations/gold-coast/suv", count: 9 },
      { category: "Sports car", slug: "sports-car", href: "/locations/gold-coast/sports-car", count: 5 },
      { category: "People mover", slug: "people-mover", href: "/locations/gold-coast/people-mover", count: 1 },
    ]);

    for (const item of items) {
      expect(isCategorySlug(item.categorySlug)).toBe(true);
      expect(item.label).toContain("hire in Gold Coast");
      expect(item.label.toLowerCase()).not.toContain("rental");
    }
    expect(formatLocationVehicleTypeLabel("SUV", "Sydney")).toBe("SUV hire in Sydney");
    expect(formatLocationVehicleTypeLabel("Luxury", "Sydney")).toBe("Luxury car hire in Sydney");
  });

  it("11, 12, 14, 18: Show more / Show less toggles cleanly for >10 categories with responsive 5/3/1-2 grid and zero console errors", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const allCounts: Record<string, number> = {};
    VEHICLE_CATEGORIES.forEach((cat, idx) => {
      allCounts[cat] = VEHICLE_CATEGORIES.length - idx;
    });

    const items = buildLocationVehicleTypeItems({
      citySlug: "sydney",
      displayCity: "Sydney",
      facetCategoryCounts: allCounts,
    });
    expect(items).toHaveLength(14);

    try {
      render(<LocationVehicleTypesDirectory displayCity="Sydney" items={items} />);

      const list = screen.getByTestId("location-vehicle-types-list");
      expect(list.className).toContain("grid-cols-1");
      expect(list.className).toContain("min-[390px]:grid-cols-2");
      expect(list.className).toContain("md:grid-cols-3");
      expect(list.className).toContain("lg:grid-cols-5");

      const listItems = list.querySelectorAll("li");
      expect(listItems).toHaveLength(14);
      // First 10 visible, last 4 collapsed initially
      expect(Array.from(listItems).filter((li) => !li.hasAttribute("hidden"))).toHaveLength(10);
      expect(Array.from(listItems).filter((li) => li.hasAttribute("hidden"))).toHaveLength(4);

      const toggleBtn = screen.getByTestId("location-vehicle-types-toggle");
      expect(toggleBtn.textContent).toBe("Show more");
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

      // Expand
      fireEvent.click(toggleBtn);
      expect(toggleBtn.textContent).toBe("Show less");
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
      expect(Array.from(list.querySelectorAll("li")).filter((li) => !li.hasAttribute("hidden"))).toHaveLength(14);

      // Collapse back
      fireEvent.click(toggleBtn);
      expect(toggleBtn.textContent).toBe("Show more");
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
      expect(Array.from(list.querySelectorAll("li")).filter((li) => !li.hasAttribute("hidden"))).toHaveLength(10);

      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("13: Empty state renders null and never fabricates vehicle types", () => {
    const { container } = render(
      <LocationVehicleTypesDirectory displayCity="Hobart" items={[]} />,
    );
    expect(container.firstChild).toBeNull();

    expect(
      buildLocationVehicleTypeItems({
        citySlug: "hobart",
        displayCity: "Hobart",
        facetCategoryCounts: {},
      }),
    ).toEqual([]);
  });

  it("17: Renders all eligible links inside semantic server-rendered HTML (<nav><ul><li><a>)", () => {
    const allCounts: Record<string, number> = {};
    VEHICLE_CATEGORIES.forEach((cat, idx) => {
      allCounts[cat] = 20 - idx;
    });
    const items = buildLocationVehicleTypeItems({
      citySlug: "sydney",
      displayCity: "Sydney",
      facetCategoryCounts: allCounts,
    });

    const html = renderToStaticMarkup(
      <LocationVehicleTypesDirectory displayCity="Sydney" items={items} />,
    );

    expect(html).toContain('<nav aria-label="Vehicle types in Sydney">');
    expect(html).toContain("<ul");
    expect(html).toContain("Vehicle Types in Sydney");
    // Every single eligible link (including items #11-#14) is present in SSR HTML for crawlers
    for (const item of items) {
      expect(html).toContain(`href="${item.href}"`);
      expect(html).toContain(item.label);
    }
  });

  it("15, 16: Location page has exactly one Vehicle Types directory, removes show-all pill grid, and keeps search & protected sections intact", () => {
    const locationPageSrc = fs.readFileSync(
      path.join(rootDir, "src/app/(public)/locations/[city]/page.tsx"),
      "utf-8",
    );

    expect(locationPageSrc).not.toContain("Browse Vehicle Categories in");
    expect(locationPageSrc).not.toContain("VEHICLE_CATEGORIES.map");
    expect(locationPageSrc.match(/<LocationVehicleTypesDirectory/g)?.length).toBe(1);
    expect(locationPageSrc).toContain("<LocationFilterResults");
    expect(locationPageSrc).toContain("<SeoCrossLinkingMatrix");
    expect(locationPageSrc).toContain("<SiteFooter");
  });

  it("19: Strictly excludes unsupported generic 'Car' / 'Cars' categories without remapping them to Sedan or SUV", async () => {
    expect(resolveCanonicalVehicleCategory("Car")).toBeNull();
    expect(resolveCanonicalVehicleCategory("car")).toBeNull();
    expect(resolveCanonicalVehicleCategory("CAR")).toBeNull();
    expect(resolveCanonicalVehicleCategory("Cars")).toBeNull();
    expect(resolveCanonicalVehicleCategory("Generic Car")).toBeNull();
    expect(resolveCanonicalVehicleCategory("Standard Car")).toBeNull();

    // Inject generic "Car" vehicles into Sydney alongside valid Sedan & Sports listings
    mockDbState.vehicles.push(
      makeDbVehicleRow({ id: "syd-generic-car-1", city: "Sydney", state: "NSW", category: "Car", orgId: "org-active" }),
      makeDbVehicleRow({ id: "syd-generic-car-2", city: "Sydney", state: "NSW", category: "car", orgId: "org-active" }),
      makeDbVehicleRow({ id: "mel-generic-car-1", city: "Melbourne", state: "VIC", category: "Cars", orgId: "org-active" }),
    );

    const sydRes = await searchVehicles("", { city: "Sydney" }, { page: 1, perPage: 24, includeFacets: true });
    // Raw facets contain "Car" / "car", confirming the exclusion happens cleanly in the canonical builder
    expect(sydRes.facetCounts?.category?.Car).toBe(1);
    expect(sydRes.facetCounts?.category?.car).toBe(1);

    const sydItems = buildLocationVehicleTypeItems({
      citySlug: "sydney",
      displayCity: "Sydney",
      facetCategoryCounts: sydRes.facetCounts?.category,
    });

    // Exact valid categories preserved (Sedan stays 2, SUV stays 1 — "Car" is NOT remapped to Sedan or SUV!)
    expect(sydItems.map((i) => ({ category: i.category, count: i.count, href: i.href }))).toEqual([
      { category: "Sedan", count: 2, href: "/locations/sydney/sedan" },
      { category: "Sports car", count: 1, href: "/locations/sydney/sports-car" },
      { category: "SUV", count: 1, href: "/locations/sydney/suv" },
    ]);
    expect(sydItems.some((i) => i.categorySlug === "car" || i.label === "Car hire in Sydney")).toBe(false);

    // Verify SSR HTML and visible DOM contain zero "Car hire in Sydney" link
    const html = renderToStaticMarkup(
      <LocationVehicleTypesDirectory displayCity="Sydney" items={sydItems} />,
    );
    expect(html).not.toContain('href="/locations/sydney/car"');
    expect(html).not.toContain(">Car hire in Sydney<");
    expect(html).toContain('href="/locations/sydney/sports-car"');

    render(<LocationVehicleTypesDirectory displayCity="Sydney" items={sydItems} />);
    expect(screen.queryByRole("link", { name: /^Car hire in Sydney$/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Sedan hire in Sydney" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sports car hire in Sydney" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "SUV hire in Sydney" })).toBeTruthy();

    // City with ONLY generic "Car" vehicles hides the directory completely
    const onlyGenericItems = buildLocationVehicleTypeItems({
      citySlug: "hobart",
      displayCity: "Hobart",
      facetCategoryCounts: { Car: 5, Cars: 2 },
    });
    expect(onlyGenericItems).toEqual([]);
  });
});
