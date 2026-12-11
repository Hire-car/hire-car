/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, fireEvent } from "@testing-library/react";
import type { Vehicle } from "@/lib/types";
import {
  computeFacetCounts,
  countActiveFilters,
  dedupeVehiclesById,
  matchesVehicleFilters,
  parseFiltersFromSearchParams,
  serializeFiltersToSearchParams,
  type AdvancedSearchFilters,
} from "@/lib/search/filter-engine";
import { FilterSidebar } from "@/components/filter-sidebar";

afterEach(() => {
  cleanup();
});

const inventory: Vehicle[] = [
  {
    id: "v-st-marys-sedan",
    slug: "2023-toyota-camry-st-marys",
    title: "2023 Toyota Camry Hybrid",
    make: "Toyota",
    model: "Camry Hybrid",
    year: 2023,
    seats: 5,
    fuel: "Hybrid",
    transmission: "Automatic",
    category: "Sedan",
    pricePerDayAud: 45,
    weeklyRateAud: 280,
    dailyDistanceLimitKm: null, // unlimited
    instantBook: true,
    city: "Sydney",
    state: "NSW",
    suburb: "Saint Marys",
    postcode: "2760",
    serviceSuburbs: [
      "Saint Marys",
      "St Clair",
      "Erskine Park",
      "Werrington",
      "Claremont Meadows",
    ],
    imageUrl: "/vehicle-placeholder.jpg",
    vendorName: "Westside Rentals",
    vendorSlug: "westside-rentals",
    branchName: "Saint Marys Branch",
    verified: true,
    superHost: true,
    avgRating: 4.9,
    reviewCount: 25,
    features: ["Air Conditioning", "Bluetooth", "Apple CarPlay", "Reversing Camera"],
    freeDelivery: true,
    freeCancellation: true,
    noHiddenFees: true,
  },
  {
    id: "v-bondi-suv",
    slug: "2022-mazda-cx8-bondi",
    title: "2022 Mazda CX-8",
    make: "Mazda",
    model: "CX-8",
    year: 2022,
    seats: 7,
    fuel: "Diesel",
    transmission: "Automatic",
    category: "SUV",
    pricePerDayAud: 89,
    weeklyRateAud: null, // no weekly rate stored!
    dailyDistanceLimitKm: 200,
    instantBook: false,
    city: "Sydney",
    state: "NSW",
    suburb: "Bondi",
    postcode: "2026",
    serviceSuburbs: ["Bondi", "Bondi Junction", "Randwick"],
    imageUrl: "/vehicle-placeholder.jpg",
    vendorName: "Coastal Cars",
    vendorSlug: "coastal-cars",
    branchName: "Bondi Branch",
    verified: true,
    superHost: false,
    features: ["Air Conditioning", "GPS Navigation"],
    freeDelivery: false,
    freeCancellation: true,
    noHiddenFees: false,
  },
  {
    id: "v-melb-van",
    slug: "2021-toyota-hiace-melbourne",
    title: "2021 Toyota HiAce Van",
    make: "Toyota",
    model: "HiAce",
    year: 2021,
    seats: 9,
    fuel: "Diesel",
    transmission: "Manual",
    category: "Van",
    pricePerDayAud: 120,
    weeklyRateAud: 720,
    dailyDistanceLimitKm: 300,
    instantBook: true,
    city: "Melbourne",
    state: "VIC",
    suburb: "Richmond",
    postcode: "3121",
    serviceSuburbs: ["Richmond", "Carlton", "Southbank"],
    imageUrl: "/vehicle-placeholder.jpg",
    vendorName: "Melbourne Commercial",
    vendorSlug: "melbourne-commercial",
    branchName: "Richmond Depot",
    verified: false,
    superHost: false,
    features: ["Air Conditioning", "Tow Bar"],
    freeDelivery: false,
    freeCancellation: false,
    noHiddenFees: true,
  },
  {
    id: "v-perth-ute",
    slug: "2024-ford-ranger-perth",
    title: "2024 Ford Ranger Wildtrak",
    make: "Ford",
    model: "Ranger",
    year: 2024,
    seats: 5,
    fuel: "Diesel",
    transmission: "Automatic",
    category: "Ute",
    pricePerDayAud: 150,
    weeklyRateAud: 950,
    dailyDistanceLimitKm: null,
    instantBook: false,
    city: "Perth",
    state: "WA",
    suburb: "Fremantle",
    postcode: "6160",
    serviceSuburbs: ["Fremantle", "Subiaco"],
    imageUrl: "/vehicle-placeholder.jpg",
    vendorName: "WA Fleet",
    vendorSlug: "wa-fleet",
    branchName: "Fremantle Branch",
    verified: true,
    superHost: false,
    features: ["4WD", "Tow Bar", "Apple CarPlay"],
    freeDelivery: false,
    freeCancellation: true,
    noHiddenFees: true,
  },
];

describe("Feature 1 & 2.F — Advanced Vehicle Filter Engine & Service-Area Matching", () => {
  it("All Australia returns complete eligible inventory with accurate per-state facet counts", () => {
    const matched = inventory.filter((v) => matchesVehicleFilters(v, {}));
    const facets = computeFacetCounts(inventory, {});

    expect(matched).toHaveLength(4);
    expect(facets.allAustralia).toBe(4);
    expect(facets.state?.NSW).toBe(2);
    expect(facets.state?.VIC).toBe(1);
    expect(facets.state?.WA).toBe(1);
    expect(facets.state?.QLD).toBe(0);
    expect(facets.state?.SA).toBe(0);
    expect(facets.state?.TAS).toBe(0);
    expect(facets.state?.ACT).toBe(0);
    expect(facets.state?.NT).toBe(0);
  });

  it("filters by single and multiple Australian states accurately", () => {
    const nswOnly = inventory.filter((v) =>
      matchesVehicleFilters(v, { states: ["NSW"] }),
    );
    expect(nswOnly.map((v) => v.id)).toEqual(["v-st-marys-sedan", "v-bondi-suv"]);

    const vicAndWa = inventory.filter((v) =>
      matchesVehicleFilters(v, { states: ["VIC", "WA"] }),
    );
    expect(vicAndWa.map((v) => v.id)).toEqual(["v-melb-van", "v-perth-ute"]);
  });

  it("strictly matches branch service-area suburbs and NEVER leaks unrelated suburbs in the same city", () => {
    // Searching "St Clair" matches Saint Marys branch (which selected St Clair)
    // and MUST NOT match Bondi branch even though both have city: "Sydney"!
    const stClairResults = inventory.filter((v) =>
      matchesVehicleFilters(v, { locationMode: "specific", locations: ["St Clair"] }),
    );
    expect(stClairResults.map((v) => v.id)).toEqual(["v-st-marys-sedan"]);

    // Every selected service suburb of Saint Marys branch matches
    for (const sub of ["Saint Marys", "St Clair", "Erskine Park", "Werrington", "Claremont Meadows"]) {
      const res = inventory.filter((v) =>
        matchesVehicleFilters(v, { locationMode: "specific", locations: [sub] }),
      );
      expect(res.map((v) => v.id)).toEqual(["v-st-marys-sedan"]);
    }

    // Unselected Western Sydney suburb ("Penrith") MUST NOT match Saint Marys branch
    const penrithResults = inventory.filter((v) =>
      matchesVehicleFilters(v, { locationMode: "specific", locations: ["Penrith"] }),
    );
    expect(penrithResults).toHaveLength(0);
  });

  it("supports postcode search and multiple location selections without duplicate vehicles", () => {
    // Postcode 2759 (St Clair / Erskine Park) matches Saint Marys branch via its service suburbs
    const postcode2759 = inventory.filter((v) =>
      matchesVehicleFilters(v, { locationMode: "specific", locations: ["2759"] }),
    );
    expect(postcode2759.map((v) => v.id)).toEqual(["v-st-marys-sedan"]);

    // Selecting both Saint Marys and St Clair matches the same vehicle ONCE (zero duplicates)
    const multiLoc = dedupeVehiclesById(
      inventory.filter((v) =>
        matchesVehicleFilters(v, {
          locationMode: "specific",
          locations: ["Saint Marys, NSW 2760", "St Clair, NSW 2759"],
        }),
      ),
    );
    expect(multiLoc).toHaveLength(1);
    expect(multiLoc[0].id).toBe("v-st-marys-sedan");
  });

  it("filters rental period & price range using actual stored rates (never invents weekly prices)", () => {
    // Weekly rental period excludes v-bondi-suv (weeklyRateAud: null)
    const weeklyOnly = inventory.filter((v) =>
      matchesVehicleFilters(v, { rentalPeriod: "weekly" }),
    );
    expect(weeklyOnly.map((v) => v.id)).toEqual([
      "v-st-marys-sedan",
      "v-melb-van",
      "v-perth-ute",
    ]);

    const facets = computeFacetCounts(inventory, {});
    expect(facets.rentalPeriod?.any).toBe(4);
    expect(facets.rentalPeriod?.daily).toBe(4);
    expect(facets.rentalPeriod?.weekly).toBe(3);

    // Weekly price range $200–$800 returns Camry ($280) and HiAce ($720), excludes Ranger ($950) and Bondi SUV (null)
    const weeklyPriced = inventory.filter((v) =>
      matchesVehicleFilters(v, { priceMode: "weekly", minPrice: 200, maxPrice: 800 }),
    );
    expect(weeklyPriced.map((v) => v.id)).toEqual(["v-st-marys-sedan", "v-melb-van"]);

    // Daily price range $40–$100 returns Camry ($45) and CX-8 ($89)
    const dailyPriced = inventory.filter((v) =>
      matchesVehicleFilters(v, { priceMode: "daily", minPrice: 40, maxPrice: 100 }),
    );
    expect(dailyPriced.map((v) => v.id)).toEqual(["v-st-marys-sedan", "v-bondi-suv"]);
  });

  it("combines seats, transmission, fuel, features, provider type, inclusions, and availability accurately", () => {
    // 8+ seats matches 9-seat HiAce
    expect(
      inventory.filter((v) => matchesVehicleFilters(v, { seatOptions: [8] })).map((v) => v.id),
    ).toEqual(["v-melb-van"]);

    // Manual transmission
    expect(
      inventory.filter((v) => matchesVehicleFilters(v, { transmissions: ["Manual"] })).map((v) => v.id),
    ).toEqual(["v-melb-van"]);

    // Fuel: Hybrid
    expect(
      inventory.filter((v) => matchesVehicleFilters(v, { fuels: ["Hybrid"] })).map((v) => v.id),
    ).toEqual(["v-st-marys-sedan"]);

    // Features (AND semantics): Apple CarPlay + 4WD -> only Ranger
    expect(
      inventory
        .filter((v) => matchesVehicleFilters(v, { features: ["Apple CarPlay", "4WD"] }))
        .map((v) => v.id),
    ).toEqual(["v-perth-ute"]);

    // Provider Type: Super Host -> only Camry
    expect(
      inventory.filter((v) => matchesVehicleFilters(v, { providerTypes: ["super_host"] })).map((v) => v.id),
    ).toEqual(["v-st-marys-sedan"]);

    // Insurance & Inclusions: Free Delivery + Unlimited KM -> only Camry
    expect(
      inventory
        .filter((v) =>
          matchesVehicleFilters(v, { inclusions: ["free_delivery", "unlimited_km"] }),
        )
        .map((v) => v.id),
    ).toEqual(["v-st-marys-sedan"]);

    // Availability: Instant Book + Weekly Available -> Camry and HiAce
    expect(
      inventory
        .filter((v) =>
          matchesVehicleFilters(v, { availability: ["instant_book", "weekly_available"] }),
        )
        .map((v) => v.id),
    ).toEqual(["v-st-marys-sedan", "v-melb-van"]);
  });

  it("serializes and parses advanced filters via URLSearchParams and counts active filters accurately", () => {
    const input: AdvancedSearchFilters = {
      locationMode: "specific",
      locations: ["Saint Marys, NSW 2760", "St Clair, NSW 2759"],
      categories: ["Sedan", "SUV"],
      rentalPeriod: "weekly",
      priceMode: "weekly",
      minPrice: 200,
      maxPrice: 800,
      seatOptions: [5, 7],
      transmissions: ["Automatic"],
      fuels: ["Hybrid"],
      features: ["Apple CarPlay"],
      providerTypes: ["verified"],
      inclusions: ["free_cancellation"],
      availability: ["instant_book"],
    };

    expect(countActiveFilters(input)).toBe(15);

    const qs = serializeFiltersToSearchParams(input);
    const parsed = parseFiltersFromSearchParams((k) => qs.get(k));

    expect(parsed.locations).toEqual(["Saint Marys, NSW 2760", "St Clair, NSW 2759"]);
    expect(parsed.categories).toEqual(["Sedan", "SUV"]);
    expect(parsed.rentalPeriod).toBe("weekly");
    expect(parsed.priceMode).toBe("weekly");
    expect(parsed.minPrice).toBe(200);
    expect(parsed.maxPrice).toBe(800);
    expect(parsed.seatOptions).toEqual([5, 7]);
    expect(parsed.features).toEqual(["Apple CarPlay"]);
    expect(parsed.providerTypes).toEqual(["verified"]);
    expect(parsed.inclusions).toEqual(["free_cancellation"]);
    expect(parsed.availability).toEqual(["instant_book"]);
  });

  it("FilterSidebar renders dynamic counts, enforces min <= max price sync, and Clear All resets state", () => {
    const onFilterChange = vi.fn();
    const facets = computeFacetCounts(inventory, {});
    const { getByText, getByLabelText } = render(
      <FilterSidebar
        currentFilters={{ states: ["NSW"], categories: ["Sedan"], priceMode: "daily", maxPrice: 500 }}
        onFilterChange={onFilterChange}
        totalResults={1}
        facetCounts={facets}
      />,
    );

    // Dynamic CTA label (never hardcoded to 132!)
    expect(getByText("Show 1 Vehicle")).toBeTruthy();
    expect(getByText("3 active")).toBeTruthy();

    // Clear All resets every filter
    fireEvent.click(getByText("Clear All"));
    expect(onFilterChange).toHaveBeenCalledWith({});

    // Min price slider clamps to maxPrice (500) live during drag and commits once on release
    const minSlider = getByLabelText("Minimum daily price") as HTMLInputElement;
    fireEvent.change(minSlider, { target: { value: "900" } });
    expect(Number(minSlider.value)).toBeLessThanOrEqual(500);
    // Not committed yet on raw drag tick
    expect(onFilterChange).toHaveBeenCalledTimes(1);

    // Commits clamped filter on pointer release
    fireEvent.pointerUp(minSlider);
    expect(onFilterChange).toHaveBeenCalledTimes(2);
    const lastCall = onFilterChange.mock.calls[onFilterChange.mock.calls.length - 1][0];
    expect(lastCall.minPrice).toBeLessThanOrEqual(500);
  });

  it("FilterSidebar dynamically renders extra real inventory categories (e.g. Sports, Wagon) with live counts", () => {
    const onFilterChange = vi.fn();
    const facets = {
      ...computeFacetCounts(inventory, {}),
      category: {
        Sedan: 1,
        SUV: 2,
        Sports: 2,
        Wagon: 1,
      },
    };

    const { getByText } = render(
      <FilterSidebar
        currentFilters={{}}
        onFilterChange={onFilterChange}
        totalResults={6}
        facetCounts={facets}
      />,
    );

    expect(getByText("Sports")).toBeTruthy();
    expect(getByText("Wagon")).toBeTruthy();

    fireEvent.click(getByText("Sports"));
    expect(onFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ categories: ["Sports"] }),
    );
  });
});
