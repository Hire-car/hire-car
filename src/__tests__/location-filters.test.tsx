/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocationFilterResults } from "@/components/locations/location-filter-results";
import {
  buildLocationRobotsMetadata,
  buildLocationSearchApiParams,
  hasLocationFilterQueryParams,
  parseLocationFiltersFromSearchParams,
  serializeLocationFiltersToSearchParams,
  syncDocumentLocationRobotsMeta,
} from "@/lib/locations/location-filters";
import {
  computeFacetCounts,
  matchesVehicleFilters,
  parseFiltersFromSearchParams,
} from "@/lib/search/filter-engine";
import { GET as searchRouteGet } from "@/app/api/search/route";
import { NextRequest } from "next/server";
import type { Vehicle } from "@/lib/types";

const pushMock = vi.fn();
const replaceMock = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
  }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock("@/components/vehicle-card", () => ({
  VehicleCard: ({ vehicle }: { vehicle: Vehicle }) => (
    <div data-testid="mock-vehicle-card" data-city={vehicle.city}>
      {vehicle.title}
    </div>
  ),
}));

const sydneySuv: Vehicle = {
  id: "v-syd-suv",
  slug: "2024-kia-sorento-sydney",
  title: "2024 Kia Sorento",
  make: "Kia",
  model: "Sorento",
  year: 2024,
  seats: 7,
  fuel: "Diesel",
  transmission: "Automatic",
  category: "SUV",
  pricePerDayAud: 72,
  weeklyRateAud: 450,
  city: "Sydney",
  state: "NSW",
  suburb: "Parramatta",
  imageUrl: "/vehicle-placeholder.jpg",
  vendorName: "Sydney Drives",
  vendorSlug: "sydney-drives",
  branchName: "Parramatta",
  verified: true,
  imageCount: 1,
};

const sydneySedanManual: Vehicle = {
  id: "v-syd-sedan",
  slug: "2023-toyota-corolla-sydney",
  title: "2023 Toyota Corolla",
  make: "Toyota",
  model: "Corolla",
  year: 2023,
  seats: 5,
  fuel: "Petrol",
  transmission: "Manual",
  category: "Sedan",
  pricePerDayAud: 45,
  weeklyRateAud: null,
  city: "Sydney",
  state: "NSW",
  suburb: "Liverpool",
  imageUrl: "/vehicle-placeholder.jpg",
  vendorName: "Sydney Drives",
  vendorSlug: "sydney-drives",
  branchName: "Liverpool",
  verified: true,
  imageCount: 1,
};

const sydneyPeopleMover12: Vehicle = {
  id: "v-syd-bus",
  slug: "2024-toyota-hiace-commuter-sydney",
  title: "2024 Toyota HiAce Commuter",
  make: "Toyota",
  model: "HiAce",
  year: 2024,
  seats: 12,
  fuel: "Diesel",
  transmission: "Automatic",
  category: "People mover",
  pricePerDayAud: 165,
  weeklyRateAud: 990,
  city: "Sydney",
  state: "NSW",
  suburb: "Mascot",
  imageUrl: "/vehicle-placeholder.jpg",
  vendorName: "Sydney Fleet",
  vendorSlug: "sydney-fleet",
  branchName: "Airport",
  verified: true,
  imageCount: 1,
};

const melbourneSuv: Vehicle = {
  ...sydneySuv,
  id: "v-mel-suv",
  slug: "2024-kia-sorento-melbourne",
  title: "2024 Kia Sorento Melbourne",
  city: "Melbourne",
  state: "VIC",
  suburb: "Tullamarine",
};

const mixedCityInventory = [
  sydneySuv,
  sydneySedanManual,
  sydneyPeopleMover12,
  melbourneSuv,
];

const sydneyInventory = [sydneySuv, sydneySedanManual, sydneyPeopleMover12];
const sydneyFacets = computeFacetCounts(sydneyInventory, { city: "Sydney" });

describe("Location-scoped 4-filter system & SEO safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    document.head.innerHTML =
      '<link rel="canonical" href="https://hirecarmarketplace.com.au/locations/sydney" /><meta name="robots" content="index, follow" />';
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.head.innerHTML = "";
  });

  it("narrows within the current location only across price, dynamic type, seats range, and transmission", () => {
    const params = new URLSearchParams(
      "minPrice=40&maxPrice=80&type=suv&seats=6-9&transmission=auto",
    );
    const parsedLocation = parseLocationFiltersFromSearchParams(
      (k) => params.get(k),
      ["Sedan", "SUV", "People mover"],
    );
    expect(parsedLocation).toEqual({
      minPrice: 40,
      maxPrice: 80,
      type: "SUV",
      seats: "6-9",
      transmission: "auto",
    });

    const apiParams = buildLocationSearchApiParams({
      city: "Sydney",
      filters: parsedLocation,
      perPage: 24,
    });
    const engineFilters = parseFiltersFromSearchParams((k) => apiParams.get(k));

    const matched = mixedCityInventory.filter((v) =>
      matchesVehicleFilters(v, engineFilters, ""),
    );

    expect(matched).toHaveLength(1);
    expect(matched[0].id).toBe("v-syd-suv");
    expect(matched.some((v) => v.city !== "Sydney")).toBe(false);
  });

  it("supports 2-5 and 10+ seat buckets and multi-word categories like people-mover", () => {
    const smallParams = buildLocationSearchApiParams({
      city: "Sydney",
      filters: { seats: "2-5", transmission: "manual" },
    });
    const smallMatched = mixedCityInventory.filter((v) =>
      matchesVehicleFilters(v, parseFiltersFromSearchParams((k) => smallParams.get(k))),
    );
    expect(smallMatched.map((v) => v.id)).toEqual(["v-syd-sedan"]);

    const busParams = buildLocationSearchApiParams({
      city: "Sydney",
      filters: { seats: "10+", type: "People mover" },
    });
    expect(busParams.get("type")).toBe("people-mover");
    const busMatched = mixedCityInventory.filter((v) =>
      matchesVehicleFilters(v, parseFiltersFromSearchParams((k) => busParams.get(k))),
    );
    expect(busMatched.map((v) => v.id)).toEqual(["v-syd-bus"]);
  });

  it("accepts clean location URL params in /api/search validation and rejects invalid ones", async () => {
    const badReq = new NextRequest(
      "http://localhost:3000/api/search?city=Sydney&transmission=jetpack",
    );
    const badRes = await searchRouteGet(badReq);
    expect(badRes.status).toBe(400);

    const goodParams = serializeLocationFiltersToSearchParams({
      minPrice: 40,
      maxPrice: 80,
      type: "SUV",
      seats: "6-9",
      transmission: "auto",
    });
    expect(goodParams.toString()).toBe(
      "minPrice=40&maxPrice=80&type=suv&seats=6-9&transmission=auto",
    );
    expect(
      hasLocationFilterQueryParams((k) => goodParams.get(k)),
    ).toBe(true);
  });

  it("keeps canonical pointing to base location and applies noindex,follow on filtered views", () => {
    const baseRobots = { index: true, follow: true };
    expect(buildLocationRobotsMetadata(baseRobots, false)).toEqual(baseRobots);
    expect(buildLocationRobotsMetadata(baseRobots, true)).toEqual({
      index: false,
      follow: true,
    });

    syncDocumentLocationRobotsMeta(true, "index, follow");
    const robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement;
    const canonicalLink = document.querySelector('link[rel="canonical"]') as HTMLLinkElement;
    expect(robotsMeta.content).toBe("noindex, follow");
    expect(canonicalLink.href).toBe("https://hirecarmarketplace.com.au/locations/sydney");

    syncDocumentLocationRobotsMeta(false, "index, follow");
    expect(robotsMeta.content).toBe("index, follow");
  });

  it("round-trips URL params on initial load against the full location total and resets cleanly on Clear all", async () => {
    currentSearchParams = new URLSearchParams(
      "minPrice=40&maxPrice=80&type=suv&seats=6-9&transmission=auto",
    );

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        vehicles: [sydneySuv],
        total: 31, // full filtered count across location (> 24 initial slice)
        facetCounts: computeFacetCounts([sydneySuv], { city: "Sydney" }),
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LocationFilterResults
        basePath="/locations/sydney"
        locationLabel="Sydney"
        searchCity="Sydney"
        initialVehicles={sydneyInventory}
        initialTotal={47}
        initialFacetCounts={sydneyFacets}
      />,
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestedUrl).toContain("city=Sydney");
    expect(requestedUrl).toContain("minPrice=40");
    expect(requestedUrl).toContain("maxPrice=80");
    expect(requestedUrl).toContain("type=suv");
    expect(requestedUrl).toContain("seats=6-9");
    expect(requestedUrl).toContain("transmission=auto");
    expect(requestedUrl).toContain("perPage=24");

    await waitFor(() => {
      expect(screen.getAllByTestId("mock-vehicle-card")).toHaveLength(1);
      expect(screen.getByText((_, node) => node?.textContent === "Showing 1 of 31 vehicles")).toBeTruthy();
    });

    const robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement;
    expect(robotsMeta.content).toBe("noindex, follow");

    // Click Clear all -> resets URL back to base path and restores initial canonical 47 total
    fireEvent.click(screen.getByRole("button", { name: /Clear all/i }));
    expect(replaceMock).toHaveBeenCalledWith("/locations/sydney", { scroll: false });

    await waitFor(() => {
      expect(screen.getByText((_, node) => node?.textContent === "Showing 3 of 47 vehicles")).toBeTruthy();
      expect(robotsMeta.content).toBe("index, follow");
    });
  });

  it("renders friendly empty state with working Clear filters CTA when 0 matches return", async () => {
    currentSearchParams = new URLSearchParams("type=luxury");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        vehicles: [],
        total: 0,
        facetCounts: sydneyFacets,
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LocationFilterResults
        basePath="/locations/sydney"
        locationLabel="Sydney"
        searchCity="Sydney"
        initialVehicles={sydneyInventory}
        initialTotal={47}
        initialFacetCounts={sydneyFacets}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("No matches in Sydney")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Clear filters / View all" }));
    expect(replaceMock).toHaveBeenCalledWith("/locations/sydney", { scroll: false });
  });

  it("reuses commit-on-drag-end slider without flooding /api/search during drag and passes AbortSignal", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        vehicles: [sydneySuv],
        total: 12,
        facetCounts: sydneyFacets,
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LocationFilterResults
        basePath="/locations/sydney"
        locationLabel="Sydney"
        searchCity="Sydney"
        initialVehicles={sydneyInventory}
        initialTotal={47}
        initialFacetCounts={sydneyFacets}
      />,
    );

    // Open price range popover
    fireEvent.click(screen.getByRole("button", { name: /Price \/ day/i }));
    const minSlider = screen.getByLabelText("Minimum daily price") as HTMLInputElement;

    for (const val of [35, 45, 55, 65]) {
      fireEvent.change(minSlider, { target: { value: String(val) } });
    }

    // Still dragging -> 0 API requests fired yet
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // Release slider -> flushes once immediately
    await act(async () => {
      fireEvent.pointerUp(minSlider);
    });

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenLastCalledWith("/locations/sydney?minPrice=65", {
      scroll: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toHaveProperty("signal");
  });

  it("opens the mobile Sheet filter drawer cleanly on tap", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ vehicles: sydneyInventory, total: 47, facetCounts: sydneyFacets }),
      }),
    );

    render(
      <LocationFilterResults
        basePath="/locations/sydney"
        locationLabel="Sydney"
        searchCity="Sydney"
        initialVehicles={sydneyInventory}
        initialTotal={47}
        initialFacetCounts={sydneyFacets}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open location filters" }));
    expect(screen.getByText("Filters · Sydney")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Show 47 Vehicles/i })).toBeTruthy();
  });
});
