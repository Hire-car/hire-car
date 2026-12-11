/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { VehicleCard } from "@/components/vehicle-card";

const dbFixtures = vi.hoisted(() => ({
  featuredPlacements: [] as Array<Record<string, unknown>>,
  vehicles: [] as Array<Record<string, unknown>>,
  reviews: [] as Array<Record<string, unknown>>,
}));

function makeSupabaseMock() {
  return {
    from: (table: string) => {
      if (table === "featured_placements") {
        const filters: Record<string, unknown> = {};
        const chain: Record<string, unknown> = {
          lte: () => chain,
          gte: () => chain,
          or: () => chain,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          limit: async (n: number) => {
            const matched = dbFixtures.featuredPlacements.filter((row) => {
              const v = row.vehicles as Record<string, unknown> | undefined;
              const b = v?.branches as Record<string, unknown> | undefined;
              const o = v?.organizations as Record<string, unknown> | undefined;
              if (filters["vehicles.status"] && v?.status !== filters["vehicles.status"]) return false;
              if (filters["vehicles.branches.status"] && b?.status !== filters["vehicles.branches.status"])
                return false;
              if (
                filters["vehicles.organizations.status"] &&
                o?.status !== filters["vehicles.organizations.status"]
              )
                return false;
              if (filters["vehicles.is_deleted"] === false && v?.is_deleted === true) return false;
              if (filters["vehicles.branches.is_deleted"] === false && b?.is_deleted === true)
                return false;
              return true;
            });
            return { data: matched.slice(0, n), error: null };
          },
        };
        return { select: () => chain };
      }

      if (table === "vehicles") {
        const filters: Record<string, unknown> = {};
        const chain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          ilike: () => chain,
          order: () => chain,
          limit: async (n: number) => {
            const matched = dbFixtures.vehicles.filter((v) => {
              const b = v.branches as Record<string, unknown> | undefined;
              const o = v.organizations as Record<string, unknown> | undefined;
              if (filters.status && v.status !== filters.status) return false;
              if (filters["branches.status"] && b?.status !== filters["branches.status"]) return false;
              if (filters["organizations.status"] && o?.status !== filters["organizations.status"])
                return false;
              if (filters.is_deleted === false && v.is_deleted === true) return false;
              if (filters["branches.is_deleted"] === false && b?.is_deleted === true) return false;
              return true;
            });
            return { data: matched.slice(0, n), error: null };
          },
        };
        return { select: () => chain };
      }

      if (table === "reviews") {
        const chain: Record<string, unknown> = {
          in: () => chain,
          eq: async () => ({ data: dbFixtures.reviews, error: null }),
        };
        return { select: () => chain };
      }

      return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => makeSupabaseMock(),
}));

import {
  FEATURED_VEHICLES_LIMIT,
  fetchHomepageFeaturedVehicles,
  getActiveFeaturedVehicles,
} from "@/lib/data/featured";

function makeRawVehicle(
  id: string,
  overrides: {
    title?: string;
    status?: string;
    branchStatus?: string;
    orgStatus?: string;
    isDeleted?: boolean;
    branchDeleted?: boolean;
    offerPriceAud?: number | null;
    weeklyRateAud?: number | null;
    createdAt?: string;
  } = {},
) {
  return {
    id,
    slug: `car-${id}`,
    title: overrides.title ?? `2024 Vehicle ${id}`,
    make: "Toyota",
    model: "Camry",
    year: 2024,
    seats: 5,
    fuel: "Hybrid",
    transmission: "Automatic",
    category: "Sedan",
    price_per_day_aud: 79,
    offer_price_aud: overrides.offerPriceAud ?? null,
    weekly_rate_aud: overrides.weeklyRateAud ?? 490,
    monthly_rate_aud: null,
    daily_distance_limit_km: 250,
    extra_distance_fee_aud: null,
    instant_book: true,
    status: overrides.status ?? "approved",
    is_deleted: overrides.isDeleted ?? false,
    created_at: overrides.createdAt ?? "2026-12-01T00:00:00.000Z",
    branches: {
      name: "Sydney CBD",
      city: "Sydney",
      state: "NSW",
      suburb: "Sydney",
      status: overrides.branchStatus ?? "approved",
      is_deleted: overrides.branchDeleted ?? false,
    },
    organizations: {
      name: "Harbour Fleet",
      slug: "harbour-fleet",
      status: overrides.orgStatus ?? "approved",
      logo_url: null,
      verified_at: "2026-01-01T00:00:00.000Z",
    },
    vehicle_images: [{ storage_path: "v.jpg", approved: true, sort_order: 0 }],
    vehicle_features: [{ feature: "Apple CarPlay" }],
  };
}

beforeEach(() => {
  dbFixtures.featuredPlacements = [];
  dbFixtures.vehicles = [];
  dbFixtures.reviews = [];
});

afterEach(() => {
  cleanup();
});

describe("Homepage Featured Vehicles 4x2 Balanced Grid (8 items + Triple-Gate Backfill)", () => {
  it("sets FEATURED_VEHICLES_LIMIT to 8 and backfills to 8 with featured first and top-rated triple-gated vehicles second", async () => {
    expect(FEATURED_VEHICLES_LIMIT).toBe(8);

    const feat1 = makeRawVehicle("feat-1", { title: "2024 Featured One", offerPriceAud: 65 });
    const feat2 = makeRawVehicle("feat-2", { title: "2024 Featured Two", weeklyRateAud: null });
    dbFixtures.featuredPlacements = [
      { id: "fp-1", city: null, vehicle_id: feat1.id, vehicles: feat1 },
      { id: "fp-2", city: null, vehicle_id: feat2.id, vehicles: feat2 },
    ];

    // Pool includes 8 more approved + blocked/deleted vehicles that MUST be excluded
    dbFixtures.vehicles = [
      feat1, // duplicate of featured should not repeat
      makeRawVehicle("blocked-suspended", { status: "suspended" }),
      makeRawVehicle("blocked-branch-rejected", { branchStatus: "rejected" }),
      makeRawVehicle("blocked-org-pending", { orgStatus: "pending" }),
      makeRawVehicle("blocked-soft-deleted", { isDeleted: true }),
      makeRawVehicle("blocked-branch-deleted", { branchDeleted: true }),
      makeRawVehicle("backfill-low", { title: "2024 Backfill Lower Rating", createdAt: "2026-12-05T00:00:00Z" }),
      makeRawVehicle("backfill-high", { title: "2024 Backfill Top Rated", createdAt: "2026-12-02T00:00:00Z" }),
      makeRawVehicle("backfill-3"),
      makeRawVehicle("backfill-4"),
      makeRawVehicle("backfill-5"),
      makeRawVehicle("backfill-6"),
      makeRawVehicle("backfill-7"),
    ];

    dbFixtures.reviews = [
      { vehicle_id: "backfill-low", rating: 3 },
      { vehicle_id: "backfill-high", rating: 5 },
      { vehicle_id: "backfill-high", rating: 5 },
    ];

    const result = await fetchHomepageFeaturedVehicles();

    expect(result).toHaveLength(8);
    expect(new Set(result.map((v) => v.id)).size).toBe(8);

    // Featured vehicles stay first in order
    expect(result[0].id).toBe("feat-1");
    expect(result[0].offerPriceAud).toBe(65);
    expect(result[1].id).toBe("feat-2");

    // Higher-rated backfill comes right after featured placements
    expect(result[2].id).toBe("backfill-high");

    // Blocked / suspended / rejected / soft-deleted items are never surfaced
    const ids = result.map((v) => v.id);
    expect(ids).not.toContain("blocked-suspended");
    expect(ids).not.toContain("blocked-branch-rejected");
    expect(ids).not.toContain("blocked-org-pending");
    expect(ids).not.toContain("blocked-soft-deleted");
    expect(ids).not.toContain("blocked-branch-deleted");
  });

  it("degrades gracefully without errors when fewer than 8 approved vehicles exist", async () => {
    const onlyFive = [
      makeRawVehicle("v-1"),
      makeRawVehicle("v-2"),
      makeRawVehicle("v-3"),
      makeRawVehicle("v-4"),
      makeRawVehicle("v-5"),
    ];
    dbFixtures.vehicles = onlyFive;

    const result = await getActiveFeaturedVehicles();
    expect(result).toHaveLength(5);

    const { container } = render(
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {result.map((v) => (
          <VehicleCard key={v.id} vehicle={v} variant="featured" />
        ))}
      </div>,
    );

    const articles = container.querySelectorAll("article");
    expect(articles).toHaveLength(5);
    const images = Array.from(container.querySelectorAll("img"));
    for (const img of images) {
      expect(img.className).toContain("object-contain");
      expect(img.className).not.toContain("object-cover");
    }
    expect(screen.getByText("2024 Vehicle v-1")).toBeTruthy();
  });

  it("renders 8 balanced VehicleCards (4 + 4 grid) keeping pricing badges intact", () => {
    const eightCars = Array.from({ length: 8 }, (_, idx) => ({
      id: `v-${idx + 1}`,
      slug: `car-${idx + 1}`,
      title: `2024 Featured Car ${idx + 1}`,
      make: "Hyundai",
      model: "i30",
      year: 2024,
      seats: 5,
      fuel: "Petrol",
      transmission: "Automatic",
      category: "Hatchback",
      pricePerDayAud: 60 + idx,
      offerPriceAud: idx === 0 ? 49 : null,
      weeklyRateAud: idx === 1 ? null : 350,
      city: "Sydney",
      state: "NSW",
      imageUrl: "/vehicle-placeholder.jpg",
      vendorName: "City Rentals",
      vendorSlug: "city-rentals",
      branchName: "CBD",
      verified: true,
      imageCount: 2,
    }));

    const { container } = render(
      <div
        data-testid="featured-grid"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
      >
        {eightCars.map((v) => (
          <VehicleCard key={v.id} vehicle={v} variant="featured" />
        ))}
      </div>,
    );

    const grid = screen.getByTestId("featured-grid");
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("sm:grid-cols-2");
    expect(grid.className).toContain("lg:grid-cols-4");
    expect(container.querySelectorAll("article")).toHaveLength(8);
    expect(screen.getByText("$49")).toBeTruthy();
    expect(screen.getByText("Weekly: Not provided")).toBeTruthy();
  });

  it("verifies src/app/page.tsx uses FEATURED_VEHICLES_LIMIT (8), 4-column desktop grid, and preserves View All Vehicles CTA", () => {
    const pageSource = fs.readFileSync(
      path.resolve(__dirname, "../app/page.tsx"),
      "utf-8",
    );

    expect(pageSource).toContain("FEATURED_VEHICLES_LIMIT");
    expect(pageSource).not.toContain(".slice(0, 6)");
    expect(pageSource).toContain("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5");
    expect(pageSource).toContain("View All Vehicles");
  });
});
