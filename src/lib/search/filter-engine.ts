import type { Vehicle } from "@/lib/types";
import {
  AUSTRALIAN_STATES,
  branchMatchesLocationSelection,
  normalizeAustralianState,
  parseLocationQuery,
  type AustralianStateCode,
  type LocationSelection,
} from "@/lib/locations/australia";

export type LocationMode = "all_australia" | "specific";
export type RentalPeriodFilter = "any" | "daily" | "weekly";
export type PriceModeFilter = "daily" | "weekly";
export type SeatRangeBucket = "2-5" | "6-9" | "10+";
export type ProviderTypeFilter = "verified" | "super_host" | "instant_book";
export type InclusionFilter =
  | "free_cancellation"
  | "no_hidden_fees"
  | "free_delivery"
  | "unlimited_km";
export type AvailabilityFilter = "available_now" | "instant_book" | "weekly_available";

export interface AdvancedSearchFilters {
  // Legacy / shared fields
  city?: string;
  state?: string;
  category?: string;
  make?: string;
  transmission?: string;
  fuel?: string;
  minPrice?: number;
  maxPrice?: number;
  seats?: number;
  pickup?: string;
  returnDate?: string;

  // Advanced filter fields
  locationMode?: LocationMode;
  states?: AustralianStateCode[];
  locations?: string[];
  categories?: string[];
  rentalPeriod?: RentalPeriodFilter;
  priceMode?: PriceModeFilter;
  seatOptions?: number[];
  seatRanges?: SeatRangeBucket[];
  transmissions?: string[];
  fuels?: string[];
  features?: string[];
  providerTypes?: ProviderTypeFilter[];
  inclusions?: InclusionFilter[];
  availability?: AvailabilityFilter[];
}

export interface SearchFacetCounts {
  allAustralia?: number;
  state?: Record<string, number>;
  category?: Record<string, number>;
  rentalPeriod?: Record<string, number>;
  seats?: Record<string, number>;
  transmission?: Record<string, number>;
  fuel?: Record<string, number>;
  features?: Record<string, number>;
  providerType?: Record<string, number>;
  inclusions?: Record<string, number>;
  availability?: Record<string, number>;
  make?: Record<string, number>;
  [key: string]: Record<string, number> | number | undefined;
}

export const PRIMARY_VEHICLE_TYPE_OPTIONS = [
  { value: "Sedan", label: "Sedan" },
  { value: "SUV", label: "SUV" },
  { value: "People mover", label: "People Mover" },
  { value: "Van", label: "Van" },
  { value: "Ute", label: "Ute" },
  { value: "Luxury", label: "Luxury" },
] as const;

export const SEAT_FILTER_OPTIONS = [
  { value: 2, label: "2 Seats" },
  { value: 4, label: "4 Seats" },
  { value: 5, label: "5 Seats" },
  { value: 7, label: "7 Seats" },
  { value: 8, label: "8+ Seats" },
] as const;

export const SEAT_RANGE_FILTER_OPTIONS: ReadonlyArray<{
  value: SeatRangeBucket;
  label: string;
}> = [
  { value: "2-5", label: "2–5 seats" },
  { value: "6-9", label: "6–9 seats" },
  { value: "10+", label: "10+ seats" },
];

export function parseSeatRangeBucket(raw: string | null | undefined): SeatRangeBucket | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed === "2-5" || trimmed === "6-9" || trimmed === "10+") {
    return trimmed;
  }
  return null;
}

export function normalizeTransmissionValue(raw: string): string {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "auto" || lower === "automatic") return "Automatic";
  if (lower === "manual") return "Manual";
  return trimmed;
}

export const TRANSMISSION_FILTER_OPTIONS = [
  { value: "Automatic", label: "Automatic" },
  { value: "Manual", label: "Manual" },
] as const;

export const FUEL_FILTER_OPTIONS = [
  { value: "Petrol", label: "Petrol" },
  { value: "Diesel", label: "Diesel" },
  { value: "Hybrid", label: "Hybrid" },
  { value: "Electric", label: "Electric" },
  { value: "PHEV", label: "Plug-in Hybrid" },
  { value: "LPG", label: "LPG" },
] as const;

export const PROVIDER_TYPE_OPTIONS: ReadonlyArray<{
  value: ProviderTypeFilter;
  label: string;
  description: string;
}> = [
  {
    value: "verified",
    label: "Verified Operators",
    description: "ABN and identity verified Australian rental businesses",
  },
  {
    value: "super_host",
    label: "Super Host",
    description: "Verified operators with 4.8+ rating and 10+ approved reviews",
  },
  {
    value: "instant_book",
    label: "Instant Book Operators",
    description: "Vehicles configured for instant availability confirmation",
  },
];

export const INCLUSION_OPTIONS: ReadonlyArray<{
  value: InclusionFilter;
  label: string;
}> = [
  { value: "free_cancellation", label: "Free Cancellation" },
  { value: "no_hidden_fees", label: "No Hidden Fees" },
  { value: "free_delivery", label: "Free Delivery" },
  { value: "unlimited_km", label: "Unlimited Kilometres" },
];

export const AVAILABILITY_OPTIONS: ReadonlyArray<{
  value: AvailabilityFilter;
  label: string;
}> = [
  { value: "available_now", label: "Available Now" },
  { value: "instant_book", label: "Instant Confirmation" },
  { value: "weekly_available", label: "Weekly Hire Available" },
];

export function parseCsvParam(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

/**
 * Normalize combined legacy + advanced filters into clean arrays/primitives.
 */
export function normalizeFilters(filters: AdvancedSearchFilters) {
  const states: AustralianStateCode[] = [];
  for (const s of filters.states ?? []) {
    const code = normalizeAustralianState(s);
    if (code && !states.includes(code)) states.push(code);
  }
  if (filters.state) {
    const code = normalizeAustralianState(filters.state);
    if (code && !states.includes(code)) states.push(code);
  }

  const locations = Array.from(
    new Set(
      [...(filters.locations ?? []), ...(filters.city ? [filters.city] : [])]
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );

  const locationMode: LocationMode =
    filters.locationMode ?? (locations.length > 0 ? "specific" : "all_australia");

  const categories = Array.from(
    new Set(
      [...(filters.categories ?? []), ...(filters.category ? [filters.category] : [])]
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );

  const seatOptions = Array.from(
    new Set(
      [
        ...(filters.seatOptions ?? []),
        ...(typeof filters.seats === "number" && Number.isFinite(filters.seats)
          ? [filters.seats]
          : []),
      ].filter((n) => n >= 2),
    ),
  );

  const seatRanges = Array.from(
    new Set(
      (filters.seatRanges ?? [])
        .map((r) => parseSeatRangeBucket(r))
        .filter((r): r is SeatRangeBucket => r !== null),
    ),
  );

  const transmissions = Array.from(
    new Set(
      [
        ...(filters.transmissions ?? []),
        ...(filters.transmission ? [filters.transmission] : []),
      ]
        .map((v) => normalizeTransmissionValue(v))
        .filter(Boolean),
    ),
  );

  const fuels = Array.from(
    new Set(
      [...(filters.fuels ?? []), ...(filters.fuel ? [filters.fuel] : [])]
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );

  const features = Array.from(
    new Set((filters.features ?? []).map((v) => v.trim()).filter(Boolean)),
  );

  const providerTypes = Array.from(new Set(filters.providerTypes ?? []));
  const inclusions = Array.from(new Set(filters.inclusions ?? []));
  const availability = Array.from(new Set(filters.availability ?? []));
  const rentalPeriod: RentalPeriodFilter = filters.rentalPeriod ?? "any";
  const priceMode: PriceModeFilter = filters.priceMode ?? "daily";

  const minPrice =
    typeof filters.minPrice === "number" && Number.isFinite(filters.minPrice) && filters.minPrice >= 0
      ? filters.minPrice
      : undefined;
  const maxPrice =
    typeof filters.maxPrice === "number" && Number.isFinite(filters.maxPrice) && filters.maxPrice >= 0
      ? filters.maxPrice
      : undefined;

  return {
    locationMode,
    states,
    locations,
    categories,
    make: filters.make?.trim() || undefined,
    rentalPeriod,
    priceMode,
    minPrice,
    maxPrice,
    seatOptions,
    seatRanges,
    transmissions,
    fuels,
    features,
    providerTypes,
    inclusions,
    availability,
    pickup: filters.pickup?.trim() || undefined,
    returnDate: filters.returnDate?.trim() || undefined,
  };
}

/**
 * Counts individual active filter selections accurately for the UI badge.
 */
export function countActiveFilters(filters: AdvancedSearchFilters): number {
  const n = normalizeFilters(filters);
  let count = 0;
  count += n.states.length;
  count += n.locations.length;
  count += n.categories.length;
  if (n.make) count += 1;
  if (n.rentalPeriod !== "any") count += 1;
  if (n.minPrice !== undefined && n.minPrice > 0) count += 1;
  if (n.maxPrice !== undefined) count += 1;
  count += n.seatOptions.length;
  count += n.seatRanges.length;
  count += n.transmissions.length;
  count += n.fuels.length;
  count += n.features.length;
  count += n.providerTypes.length;
  count += n.inclusions.length;
  count += n.availability.length;
  if (n.pickup) count += 1;
  if (n.returnDate) count += 1;
  return count;
}

export function serializeFiltersToSearchParams(
  filters: AdvancedSearchFilters,
  extras?: { q?: string; page?: number; perPage?: number; sortBy?: string },
): URLSearchParams {
  const n = normalizeFilters(filters);
  const params = new URLSearchParams();

  if (extras?.q) params.set("q", extras.q);
  if (n.locationMode === "specific" && n.locations.length > 0) {
    params.set("locationMode", "specific");
  }
  if (n.states.length === 1) {
    params.set("state", n.states[0]);
  } else if (n.states.length > 1) {
    params.set("states", n.states.join(","));
  }
  if (n.locations.length === 1) {
    params.set("city", n.locations[0]);
    params.set("locations", n.locations[0]);
  } else if (n.locations.length > 1) {
    params.set("locations", n.locations.join("|"));
  }

  if (n.categories.length === 1) {
    params.set("category", n.categories[0]);
  } else if (n.categories.length > 1) {
    params.set("categories", n.categories.join(","));
  }

  if (n.make) params.set("make", n.make);
  if (n.rentalPeriod !== "any") params.set("rentalPeriod", n.rentalPeriod);
  if (n.priceMode === "weekly" && (n.minPrice !== undefined || n.maxPrice !== undefined || n.rentalPeriod === "weekly")) {
    params.set("priceMode", "weekly");
  }
  if (n.minPrice !== undefined && n.minPrice > 0) params.set("minPrice", String(n.minPrice));
  if (n.maxPrice !== undefined) params.set("maxPrice", String(n.maxPrice));

  if (n.seatOptions.length === 1) {
    params.set("seats", String(n.seatOptions[0]));
  } else if (n.seatOptions.length > 1) {
    params.set("seatOptions", n.seatOptions.join(","));
  }

  if (n.seatRanges.length === 1 && n.seatOptions.length === 0) {
    params.set("seats", n.seatRanges[0]);
  } else if (n.seatRanges.length > 0) {
    params.set("seatRanges", n.seatRanges.join(","));
  }

  if (n.transmissions.length === 1) {
    params.set("transmission", n.transmissions[0]);
  } else if (n.transmissions.length > 1) {
    params.set("transmissions", n.transmissions.join(","));
  }

  if (n.fuels.length === 1) {
    params.set("fuel", n.fuels[0]);
  } else if (n.fuels.length > 1) {
    params.set("fuels", n.fuels.join(","));
  }

  if (n.features.length > 0) params.set("features", n.features.join(","));
  if (n.providerTypes.length > 0) params.set("providerTypes", n.providerTypes.join(","));
  if (n.inclusions.length > 0) params.set("inclusions", n.inclusions.join(","));
  if (n.availability.length > 0) params.set("availability", n.availability.join(","));
  if (n.pickup) params.set("pickup", n.pickup);
  if (n.returnDate) params.set("return", n.returnDate);

  if (extras?.page && extras.page > 1) params.set("page", String(extras.page));
  if (extras?.perPage) params.set("perPage", String(extras.perPage));
  if (extras?.sortBy) params.set("sortBy", extras.sortBy);

  return params;
}

export function parseFiltersFromSearchParams(
  getParam: (key: string) => string | null | undefined,
): AdvancedSearchFilters {
  const statesRaw = [
    ...parseCsvParam(getParam("states")),
    ...(getParam("state") ? [getParam("state")!] : []),
  ];
  const states = statesRaw
    .map((s) => normalizeAustralianState(s))
    .filter((s): s is AustralianStateCode => s !== null);

  const locationsParam = getParam("locations");
  const locationsFromPipe = locationsParam
    ? locationsParam
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const cityParam = getParam("city")?.trim() || undefined;
  const locations = Array.from(
    new Set([...locationsFromPipe, ...(cityParam && locationsFromPipe.length === 0 ? [cityParam] : [])]),
  );

  const categories = Array.from(
    new Set([
      ...parseCsvParam(getParam("categories")),
      ...parseCsvParam(getParam("type")),
      ...(getParam("category") ? [getParam("category")!.trim()] : []),
    ]),
  );

  const seatsParam = getParam("seats");
  const seatRanges = Array.from(
    new Set([
      ...parseCsvParam(getParam("seatRanges"))
        .map((v) => parseSeatRangeBucket(v))
        .filter((v): v is SeatRangeBucket => v !== null),
      ...parseCsvParam(seatsParam)
        .map((v) => parseSeatRangeBucket(v))
        .filter((v): v is SeatRangeBucket => v !== null),
    ]),
  );

  const seatOptionsRaw = [
    ...parseCsvParam(getParam("seatOptions")).map((v) => parseInt(v, 10)),
    ...(!parseSeatRangeBucket(seatsParam) && seatsParam ? [parseInt(seatsParam, 10)] : []),
  ].filter((n) => Number.isInteger(n) && n >= 2 && n <= 12);

  const transmissions = Array.from(
    new Set(
      [
        ...parseCsvParam(getParam("transmissions")),
        ...(getParam("transmission") ? [getParam("transmission")!.trim()] : []),
      ]
        .map((v) => normalizeTransmissionValue(v))
        .filter(Boolean),
    ),
  );

  const fuels = Array.from(
    new Set([
      ...parseCsvParam(getParam("fuels")),
      ...(getParam("fuel") ? [getParam("fuel")!.trim()] : []),
    ]),
  );

  const features = parseCsvParam(getParam("features"));
  const providerTypes = parseCsvParam(getParam("providerTypes")).filter(
    (v): v is ProviderTypeFilter =>
      v === "verified" || v === "super_host" || v === "instant_book",
  );
  const inclusions = parseCsvParam(getParam("inclusions")).filter(
    (v): v is InclusionFilter =>
      v === "free_cancellation" ||
      v === "no_hidden_fees" ||
      v === "free_delivery" ||
      v === "unlimited_km",
  );
  const availability = parseCsvParam(getParam("availability")).filter(
    (v): v is AvailabilityFilter =>
      v === "available_now" || v === "instant_book" || v === "weekly_available",
  );

  const rentalPeriodRaw = getParam("rentalPeriod");
  const rentalPeriod: RentalPeriodFilter =
    rentalPeriodRaw === "daily" || rentalPeriodRaw === "weekly" ? rentalPeriodRaw : "any";

  const priceModeRaw = getParam("priceMode");
  const priceMode: PriceModeFilter = priceModeRaw === "weekly" ? "weekly" : "daily";

  const locationModeRaw = getParam("locationMode");
  const locationMode: LocationMode =
    locationModeRaw === "specific" || locations.length > 0 ? "specific" : "all_australia";

  const minPriceRaw = getParam("minPrice");
  const maxPriceRaw = getParam("maxPrice");
  const minPriceParsed = minPriceRaw != null && minPriceRaw !== "" ? Number(minPriceRaw) : undefined;
  const maxPriceParsed = maxPriceRaw != null && maxPriceRaw !== "" ? Number(maxPriceRaw) : undefined;

  return {
    locationMode,
    states: states.length > 0 ? states : undefined,
    locations: locations.length > 0 ? locations : undefined,
    city: locations.length === 1 ? locations[0] : cityParam,
    state: states.length === 1 ? states[0] : undefined,
    categories: categories.length > 0 ? categories : undefined,
    category: categories.length === 1 ? categories[0] : undefined,
    make: getParam("make")?.trim() || undefined,
    rentalPeriod,
    priceMode,
    minPrice:
      minPriceParsed !== undefined && Number.isFinite(minPriceParsed) && minPriceParsed >= 0
        ? Math.floor(minPriceParsed)
        : undefined,
    maxPrice:
      maxPriceParsed !== undefined && Number.isFinite(maxPriceParsed) && maxPriceParsed >= 0
        ? Math.floor(maxPriceParsed)
        : undefined,
    seatOptions: seatOptionsRaw.length > 0 ? Array.from(new Set(seatOptionsRaw)) : undefined,
    seats: seatOptionsRaw.length === 1 ? seatOptionsRaw[0] : undefined,
    seatRanges: seatRanges.length > 0 ? seatRanges : undefined,
    transmissions: transmissions.length > 0 ? transmissions : undefined,
    transmission: transmissions.length === 1 ? transmissions[0] : undefined,
    fuels: fuels.length > 0 ? fuels : undefined,
    fuel: fuels.length === 1 ? fuels[0] : undefined,
    features: features.length > 0 ? features : undefined,
    providerTypes: providerTypes.length > 0 ? providerTypes : undefined,
    inclusions: inclusions.length > 0 ? inclusions : undefined,
    availability: availability.length > 0 ? availability : undefined,
    pickup: getParam("pickup")?.trim() || undefined,
    returnDate: getParam("return")?.trim() || undefined,
  };
}

function categoryMatches(vehicleCategory: string, selectedCategory: string): boolean {
  const vCat = vehicleCategory.trim().toLowerCase().replace(/[-_]+/g, " ");
  const sCat = selectedCategory.trim().toLowerCase().replace(/[-_]+/g, " ");
  if (sCat === "sports" || sCat === "sports car") {
    return vCat.includes("sports");
  }
  return vCat === sCat;
}

function seatsMatch(
  vehicleSeats: number,
  selectedSeats: number[],
  selectedRanges: SeatRangeBucket[] = [],
): boolean {
  if (selectedSeats.length === 0 && selectedRanges.length === 0) return true;
  const matchesDiscrete = selectedSeats.some((opt) =>
    opt >= 8 ? vehicleSeats >= 8 : vehicleSeats === opt,
  );
  const matchesRange = selectedRanges.some((bucket) => {
    if (bucket === "2-5") return vehicleSeats >= 2 && vehicleSeats <= 5;
    if (bucket === "6-9") return vehicleSeats >= 6 && vehicleSeats <= 9;
    return vehicleSeats >= 10;
  });
  return matchesDiscrete || matchesRange;
}

export type FilterDimension =
  | "location"
  | "state"
  | "category"
  | "rentalPeriod"
  | "price"
  | "seats"
  | "transmission"
  | "fuel"
  | "features"
  | "providerType"
  | "inclusions"
  | "availability"
  | "make"
  | "query";

/**
 * Evaluates whether a Vehicle matches all active filters (optionally skipping one dimension
 * when computing facet counts for that dimension).
 */
export function matchesVehicleFilters(
  vehicle: Vehicle,
  filters: AdvancedSearchFilters,
  query = "",
  excludeDimension?: FilterDimension,
): boolean {
  const n = normalizeFilters(filters);

  // Text query
  if (excludeDimension !== "query" && query.trim()) {
    const q = query.trim().toLowerCase();
    const haystack = [
      vehicle.title,
      vehicle.make,
      vehicle.model,
      vehicle.vendorName,
      vehicle.branchName,
      vehicle.city,
      vehicle.suburb ?? "",
      vehicle.state,
      vehicle.postcode ?? "",
      ...(vehicle.serviceSuburbs ?? []),
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }

  // State filter (OR across selected states)
  if (excludeDimension !== "state" && n.states.length > 0) {
    const vehicleState = normalizeAustralianState(vehicle.state);
    if (!vehicleState || !n.states.includes(vehicleState)) return false;
  }

  // Specific locations filter (OR across selected locations, strict branch service-area rules)
  if (excludeDimension !== "location" && n.locations.length > 0) {
    const parsedSelections: LocationSelection[] = n.locations
      .map((loc) => parseLocationQuery(loc))
      .filter((s): s is LocationSelection => s !== null);

    if (parsedSelections.length > 0) {
      const matched = parsedSelections.some((sel) =>
        branchMatchesLocationSelection(
          {
            city: vehicle.city,
            state: vehicle.state,
            suburb: vehicle.suburb,
            postcode: vehicle.postcode,
            serviceSuburbs: vehicle.serviceSuburbs,
          },
          sel,
        ),
      );
      if (!matched) return false;
    }
  }

  // Category filter (OR across selected categories)
  if (excludeDimension !== "category" && n.categories.length > 0) {
    if (!n.categories.some((c) => categoryMatches(vehicle.category, c))) {
      return false;
    }
  }

  // Make filter
  if (excludeDimension !== "make" && n.make) {
    if (vehicle.make.trim().toLowerCase() !== n.make.toLowerCase()) return false;
  }

  // Rental period filter (never invents weekly prices)
  if (excludeDimension !== "rentalPeriod") {
    if (n.rentalPeriod === "daily") {
      if (!(vehicle.pricePerDayAud > 0)) return false;
    } else if (n.rentalPeriod === "weekly") {
      if (!(vehicle.weeklyRateAud != null && vehicle.weeklyRateAud > 0)) return false;
    }
  }

  // Price range filter (uses actual daily or weekly rate; never invents missing rates)
  if (excludeDimension !== "price" && (n.minPrice !== undefined || n.maxPrice !== undefined)) {
    const effectiveMin = n.minPrice ?? 0;
    const effectiveMax = n.maxPrice ?? Number.MAX_SAFE_INTEGER;
    if (n.priceMode === "weekly") {
      if (vehicle.weeklyRateAud == null || vehicle.weeklyRateAud <= 0) return false;
      if (vehicle.weeklyRateAud < effectiveMin || vehicle.weeklyRateAud > effectiveMax) {
        return false;
      }
    } else {
      if (!(vehicle.pricePerDayAud > 0)) return false;
      if (vehicle.pricePerDayAud < effectiveMin || vehicle.pricePerDayAud > effectiveMax) {
        return false;
      }
    }
  }

  // Seats filter
  if (excludeDimension !== "seats" && (n.seatOptions.length > 0 || n.seatRanges.length > 0)) {
    if (!seatsMatch(vehicle.seats, n.seatOptions, n.seatRanges)) return false;
  }

  // Transmission filter
  if (excludeDimension !== "transmission" && n.transmissions.length > 0) {
    const vTrans = vehicle.transmission.trim().toLowerCase();
    if (!n.transmissions.some((t) => t.toLowerCase() === vTrans)) return false;
  }

  // Fuel filter
  if (excludeDimension !== "fuel" && n.fuels.length > 0) {
    const vFuel = vehicle.fuel.trim().toLowerCase();
    if (!n.fuels.some((f) => f.toLowerCase() === vFuel)) return false;
  }

  // Features filter (AND — vehicle must have all selected features)
  if (excludeDimension !== "features" && n.features.length > 0) {
    const vehicleFeatures = new Set((vehicle.features ?? []).map((f) => f.trim().toLowerCase()));
    if (!n.features.every((f) => vehicleFeatures.has(f.toLowerCase()))) return false;
  }

  // Provider type filter
  if (excludeDimension !== "providerType" && n.providerTypes.length > 0) {
    for (const pt of n.providerTypes) {
      if (pt === "verified" && !vehicle.verified) return false;
      if (pt === "super_host" && !vehicle.superHost) return false;
      if (pt === "instant_book" && !vehicle.instantBook) return false;
    }
  }

  // Insurance & Inclusions filter
  if (excludeDimension !== "inclusions" && n.inclusions.length > 0) {
    for (const inc of n.inclusions) {
      if (inc === "free_cancellation" && !vehicle.freeCancellation) return false;
      if (inc === "no_hidden_fees" && !vehicle.noHiddenFees) return false;
      if (inc === "free_delivery" && !vehicle.freeDelivery) return false;
      if (inc === "unlimited_km" && vehicle.dailyDistanceLimitKm != null) return false;
    }
  }

  // Availability filter
  if (excludeDimension !== "availability" && n.availability.length > 0) {
    for (const av of n.availability) {
      if (av === "instant_book" && !vehicle.instantBook) return false;
      if (av === "weekly_available" && !(vehicle.weeklyRateAud != null && vehicle.weeklyRateAud > 0)) {
        return false;
      }
      // available_now: all approved vehicles in eligible inventory qualify
    }
  }

  return true;
}

export function dedupeVehiclesById(vehicles: Vehicle[]): Vehicle[] {
  const seen = new Set<string>();
  const result: Vehicle[] = [];
  for (const v of vehicles) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    result.push(v);
  }
  return result;
}

/**
 * Compute real facet counts across eligible inventory using disjunctive faceting
 * (each facet reflects the counts when all OTHER filters are applied).
 */
export function computeFacetCounts(
  eligibleVehicles: Vehicle[],
  filters: AdvancedSearchFilters,
  query = "",
): SearchFacetCounts {
  const uniqueVehicles = dedupeVehiclesById(eligibleVehicles);

  const stateCounts: Record<string, number> = {};
  for (const s of AUSTRALIAN_STATES) {
    stateCounts[s.code] = 0;
  }
  const categoryCounts: Record<string, number> = {};
  const rentalPeriodCounts: Record<string, number> = { any: 0, daily: 0, weekly: 0 };
  const seatCounts: Record<string, number> = {
    "2": 0,
    "4": 0,
    "5": 0,
    "7": 0,
    "8": 0,
    "2-5": 0,
    "6-9": 0,
    "10+": 0,
  };
  const transmissionCounts: Record<string, number> = {};
  const fuelCounts: Record<string, number> = {};
  const featureCounts: Record<string, number> = {};
  const providerTypeCounts: Record<string, number> = {
    verified: 0,
    super_host: 0,
    instant_book: 0,
  };
  const inclusionCounts: Record<string, number> = {
    free_cancellation: 0,
    no_hidden_fees: 0,
    free_delivery: 0,
    unlimited_km: 0,
  };
  const availabilityCounts: Record<string, number> = {
    available_now: 0,
    instant_book: 0,
    weekly_available: 0,
  };
  const makeCounts: Record<string, number> = {};

  let allAustraliaCount = 0;

  for (const v of uniqueVehicles) {
    // All Australia count (ignoring state & location filters so the "All Australia (N)" tab shows true national pool for current non-location filters)
    if (
      matchesVehicleFilters(
        v,
        { ...filters, states: undefined, state: undefined, locations: undefined, city: undefined },
        query,
      )
    ) {
      allAustraliaCount += 1;
    }

    if (matchesVehicleFilters(v, filters, query, "state")) {
      const st = normalizeAustralianState(v.state);
      if (st) stateCounts[st] = (stateCounts[st] ?? 0) + 1;
    }

    if (matchesVehicleFilters(v, filters, query, "category")) {
      if (v.category) {
        categoryCounts[v.category] = (categoryCounts[v.category] ?? 0) + 1;
      }
    }

    if (matchesVehicleFilters(v, filters, query, "rentalPeriod")) {
      rentalPeriodCounts.any += 1;
      if (v.pricePerDayAud > 0) rentalPeriodCounts.daily += 1;
      if (v.weeklyRateAud != null && v.weeklyRateAud > 0) rentalPeriodCounts.weekly += 1;
    }

    if (matchesVehicleFilters(v, filters, query, "seats")) {
      if (v.seats >= 8) {
        seatCounts["8"] = (seatCounts["8"] ?? 0) + 1;
      } else if (seatCounts[String(v.seats)] !== undefined) {
        seatCounts[String(v.seats)] += 1;
      }
      if (v.seats >= 2 && v.seats <= 5) {
        seatCounts["2-5"] = (seatCounts["2-5"] ?? 0) + 1;
      } else if (v.seats >= 6 && v.seats <= 9) {
        seatCounts["6-9"] = (seatCounts["6-9"] ?? 0) + 1;
      } else if (v.seats >= 10) {
        seatCounts["10+"] = (seatCounts["10+"] ?? 0) + 1;
      }
    }

    if (matchesVehicleFilters(v, filters, query, "transmission")) {
      if (v.transmission) {
        transmissionCounts[v.transmission] = (transmissionCounts[v.transmission] ?? 0) + 1;
      }
    }

    if (matchesVehicleFilters(v, filters, query, "fuel")) {
      if (v.fuel) {
        fuelCounts[v.fuel] = (fuelCounts[v.fuel] ?? 0) + 1;
      }
    }

    if (matchesVehicleFilters(v, filters, query, "features")) {
      for (const feat of v.features ?? []) {
        featureCounts[feat] = (featureCounts[feat] ?? 0) + 1;
      }
    }

    if (matchesVehicleFilters(v, filters, query, "providerType")) {
      if (v.verified) providerTypeCounts.verified += 1;
      if (v.superHost) providerTypeCounts.super_host += 1;
      if (v.instantBook) providerTypeCounts.instant_book += 1;
    }

    if (matchesVehicleFilters(v, filters, query, "inclusions")) {
      if (v.freeCancellation) inclusionCounts.free_cancellation += 1;
      if (v.noHiddenFees) inclusionCounts.no_hidden_fees += 1;
      if (v.freeDelivery) inclusionCounts.free_delivery += 1;
      if (v.dailyDistanceLimitKm == null) inclusionCounts.unlimited_km += 1;
    }

    if (matchesVehicleFilters(v, filters, query, "availability")) {
      availabilityCounts.available_now += 1;
      if (v.instantBook) availabilityCounts.instant_book += 1;
      if (v.weeklyRateAud != null && v.weeklyRateAud > 0) availabilityCounts.weekly_available += 1;
    }

    if (matchesVehicleFilters(v, filters, query, "make")) {
      if (v.make) {
        makeCounts[v.make] = (makeCounts[v.make] ?? 0) + 1;
      }
    }
  }

  return {
    allAustralia: allAustraliaCount,
    state: stateCounts,
    category: categoryCounts,
    rentalPeriod: rentalPeriodCounts,
    seats: seatCounts,
    transmission: transmissionCounts,
    fuel: fuelCounts,
    features: featureCounts,
    providerType: providerTypeCounts,
    inclusions: inclusionCounts,
    availability: availabilityCounts,
    make: makeCounts,
  };
}
