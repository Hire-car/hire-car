"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronDown,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { VehicleCard } from "@/components/vehicle-card";
import { FilterChips } from "@/components/filter-chips";
import { EmptyState } from "@/components/empty-state";
import {
  PriceRangeControl,
  DAILY_PRICE_MAX,
} from "@/components/search/price-range-control";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SEAT_RANGE_FILTER_OPTIONS,
  type SearchFacetCounts,
  type SeatRangeBucket,
} from "@/lib/search/filter-engine";
import {
  buildLocationSearchApiParams,
  hasActiveLocationFilters,
  normalizeLocationTransmissionParam,
  parseLocationFiltersFromSearchParams,
  serializeLocationFiltersToSearchParams,
  syncDocumentLocationRobotsMeta,
  type LocationFilterState,
  type LocationTransmissionParam,
} from "@/lib/locations/location-filters";
import type { Vehicle } from "@/lib/types";

interface LocationFilterResultsProps {
  basePath: string;
  locationLabel: string;
  searchCity: string;
  suburbQuery?: string;
  heading?: string;
  subheading?: string;
  initialVehicles: Vehicle[];
  initialTotal: number;
  initialFacetCounts?: SearchFacetCounts;
  baseRobotsContent?: string;
  priorityCount?: number;
  unfilteredEmptyTitle?: string;
  unfilteredEmptyDescription?: string;
  unfilteredEmptyHref?: string;
  unfilteredEmptyLabel?: string;
  showViewAllOver24?: boolean;
  showRefineInSearchLink?: boolean;
}

interface FetchResultState {
  queryKey: string;
  vehicles: Vehicle[];
  total: number;
  facetCounts?: SearchFacetCounts;
  error?: string;
}

function buildCategoryOptions(
  initialFacetCounts: SearchFacetCounts | undefined,
  liveFacetCounts: SearchFacetCounts | undefined,
  initialVehicles: Vehicle[],
  selectedType?: string,
): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();

  const baseCategoryFacets = initialFacetCounts?.category ?? {};
  for (const [cat, count] of Object.entries(baseCategoryFacets)) {
    if (cat.trim()) {
      counts.set(cat.trim(), count);
    }
  }

  if (counts.size === 0) {
    for (const v of initialVehicles) {
      if (v.category?.trim()) {
        const key = v.category.trim();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }

  const liveCategoryFacets = liveFacetCounts?.category;
  if (liveCategoryFacets) {
    for (const key of counts.keys()) {
      if (liveCategoryFacets[key] !== undefined) {
        counts.set(key, liveCategoryFacets[key]);
      }
    }
    for (const [cat, count] of Object.entries(liveCategoryFacets)) {
      if (cat.trim() && !counts.has(cat.trim())) {
        counts.set(cat.trim(), count);
      }
    }
  }

  if (selectedType && !Array.from(counts.keys()).some((k) => k.toLowerCase() === selectedType.toLowerCase())) {
    counts.set(selectedType, 0);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([value, count]) => ({ value, count }));
}

export function LocationFilterResults({
  basePath,
  locationLabel,
  searchCity,
  suburbQuery,
  heading,
  subheading,
  initialVehicles,
  initialTotal,
  initialFacetCounts,
  baseRobotsContent = "index, follow",
  priorityCount = 3,
  unfilteredEmptyTitle,
  unfilteredEmptyDescription,
  unfilteredEmptyHref = "/search",
  unfilteredEmptyLabel = "Browse all cars",
  showViewAllOver24 = true,
  showRefineInSearchLink = true,
}: LocationFilterResultsProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const knownCategories = useMemo(() => {
    const keys = new Set<string>(Object.keys(initialFacetCounts?.category ?? {}));
    for (const v of initialVehicles) {
      if (v.category?.trim()) keys.add(v.category.trim());
    }
    return Array.from(keys);
  }, [initialFacetCounts, initialVehicles]);

  const urlSearchKey = searchParams.toString();

  const urlFilters = useMemo(
    () =>
      parseLocationFiltersFromSearchParams(
        (key) => searchParams.get(key),
        knownCategories,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [urlSearchKey, knownCategories],
  );

  // Optimistic local state keyed to urlSearchKey so both Next App Router URL
  // navigation and unit-tested mocked router calls behave identically.
  const [filterOverride, setFilterOverride] = useState<{
    sourceUrlKey: string;
    filters: LocationFilterState;
  } | null>(null);

  const activeFilters =
    filterOverride && filterOverride.sourceUrlKey === urlSearchKey
      ? filterOverride.filters
      : urlFilters;

  const hasFilters = hasActiveLocationFilters(activeFilters);

  const activeQueryKey = useMemo(
    () => serializeLocationFiltersToSearchParams(activeFilters).toString(),
    [activeFilters],
  );

  const [priceOpen, setPriceOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const priceBoxRef = useRef<HTMLDivElement>(null);

  const [liveResult, setLiveResult] = useState<FetchResultState | null>(null);
  const activeFetchControllerRef = useRef<AbortController | null>(null);
  const inflightKeyRef = useRef<string | null>(null);

  // Close desktop price popover on outside click
  useEffect(() => {
    if (!priceOpen) return;
    function handleOutside(e: MouseEvent) {
      if (priceBoxRef.current && !priceBoxRef.current.contains(e.target as Node)) {
        setPriceOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [priceOpen]);

  // Keep robots meta synced on filtered vs unfiltered URLs (canonical stays unchanged)
  useEffect(() => {
    syncDocumentLocationRobotsMeta(hasFilters, baseRobotsContent);
  }, [hasFilters, baseRobotsContent]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      activeFetchControllerRef.current?.abort();
    };
  }, []);

  // Fetch filtered results from /api/search whenever active filters change
  useEffect(() => {
    if (!hasFilters) {
      activeFetchControllerRef.current?.abort();
      activeFetchControllerRef.current = null;
      inflightKeyRef.current = null;
      return;
    }

    if (liveResult?.queryKey === activeQueryKey) {
      return;
    }

    if (inflightKeyRef.current === activeQueryKey) {
      return;
    }

    activeFetchControllerRef.current?.abort();
    const controller = new AbortController();
    activeFetchControllerRef.current = controller;
    inflightKeyRef.current = activeQueryKey;

    const apiParams = buildLocationSearchApiParams({
      city: searchCity,
      suburbQuery,
      filters: activeFilters,
      perPage: 24,
      page: 1,
    });

    fetch(`/api/search?${apiParams.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("Failed to filter vehicles");
        }
        return res.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        inflightKeyRef.current = null;
        setLiveResult({
          queryKey: activeQueryKey,
          vehicles: Array.isArray(data.vehicles) ? data.vehicles : [],
          total: typeof data.total === "number" ? data.total : 0,
          facetCounts: data.facetCounts,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === "AbortError") {
          return;
        }
        inflightKeyRef.current = null;
        setLiveResult({
          queryKey: activeQueryKey,
          vehicles: [],
          total: 0,
          error: "Unable to load filtered vehicles right now. Please try again.",
        });
      });
  }, [
    activeFilters,
    activeQueryKey,
    hasFilters,
    liveResult?.queryKey,
    searchCity,
    suburbQuery,
  ]);

  const applyLocationFilters = useCallback(
    (nextFilters: LocationFilterState) => {
      const cleaned: LocationFilterState = {
        ...(nextFilters.minPrice !== undefined && nextFilters.minPrice > 0
          ? { minPrice: nextFilters.minPrice }
          : {}),
        ...(nextFilters.maxPrice !== undefined
          ? { maxPrice: nextFilters.maxPrice }
          : {}),
        ...(nextFilters.type ? { type: nextFilters.type } : {}),
        ...(nextFilters.seats ? { seats: nextFilters.seats } : {}),
        ...(nextFilters.transmission
          ? { transmission: nextFilters.transmission }
          : {}),
      };

      setFilterOverride({
        sourceUrlKey: urlSearchKey,
        filters: cleaned,
      });

      const params = serializeLocationFiltersToSearchParams(cleaned);
      const qs = params.toString();
      const nextUrl = qs ? `${basePath}?${qs}` : basePath;

      startTransition(() => {
        router.replace(nextUrl, { scroll: false });
      });
    },
    [basePath, router, urlSearchKey],
  );

  const clearAllFilters = useCallback(() => {
    setPriceOpen(false);
    applyLocationFilters({});
  }, [applyLocationFilters]);

  const isLoading = hasFilters && liveResult?.queryKey !== activeQueryKey;

  const displayedVehicles = hasFilters
    ? liveResult?.queryKey === activeQueryKey
      ? liveResult.vehicles
      : initialVehicles
    : initialVehicles;

  const displayedTotal = hasFilters
    ? liveResult?.queryKey === activeQueryKey
      ? liveResult.total
      : initialTotal
    : initialTotal;

  const displayedFacetCounts = hasFilters && liveResult?.queryKey === activeQueryKey
    ? liveResult.facetCounts
    : initialFacetCounts;

  const fetchError = hasFilters && liveResult?.queryKey === activeQueryKey
    ? liveResult.error
    : undefined;

  const categoryOptions = useMemo(
    () =>
      buildCategoryOptions(
        initialFacetCounts,
        displayedFacetCounts,
        initialVehicles,
        activeFilters.type,
      ),
    [initialFacetCounts, displayedFacetCounts, initialVehicles, activeFilters.type],
  );

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string }> = [];
    if (activeFilters.minPrice !== undefined || activeFilters.maxPrice !== undefined) {
      const minStr = `$${activeFilters.minPrice ?? 0}`;
      const maxStr =
        activeFilters.maxPrice !== undefined ? `$${activeFilters.maxPrice}` : "any";
      chips.push({ key: "price", label: `Price: ${minStr}–${maxStr}/day` });
    }
    if (activeFilters.type) {
      chips.push({ key: "type", label: `Type: ${activeFilters.type}` });
    }
    if (activeFilters.seats) {
      const seatOpt = SEAT_RANGE_FILTER_OPTIONS.find(
        (s) => s.value === activeFilters.seats,
      );
      chips.push({
        key: "seats",
        label: `Seats: ${seatOpt?.label ?? activeFilters.seats}`,
      });
    }
    if (activeFilters.transmission) {
      chips.push({
        key: "transmission",
        label: `Transmission: ${activeFilters.transmission === "auto" ? "Auto" : "Manual"}`,
      });
    }
    return chips;
  }, [activeFilters]);

  const removeChip = (key: string) => {
    if (key === "price") {
      applyLocationFilters({
        ...activeFilters,
        minPrice: undefined,
        maxPrice: undefined,
      });
    } else if (key === "type") {
      applyLocationFilters({ ...activeFilters, type: undefined });
    } else if (key === "seats") {
      applyLocationFilters({ ...activeFilters, seats: undefined });
    } else if (key === "transmission") {
      applyLocationFilters({ ...activeFilters, transmission: undefined });
    }
  };

  const priceButtonLabel = useMemo(() => {
    const { minPrice, maxPrice } = activeFilters;
    if (minPrice === undefined && maxPrice === undefined) return "Price / day";
    if (minPrice !== undefined && maxPrice !== undefined) {
      return `$${minPrice} – $${maxPrice}/day`;
    }
    if (minPrice !== undefined) return `$${minPrice}+ /day`;
    return `Up to $${maxPrice}/day`;
  }, [activeFilters]);

  const fullSearchHref = useMemo(() => {
    const p = buildLocationSearchApiParams({
      city: searchCity,
      suburbQuery,
      filters: activeFilters,
    });
    p.delete("page");
    p.delete("perPage");
    p.delete("locationMode");
    p.delete("locations");
    return `/search?${p.toString()}`;
  }, [activeFilters, searchCity, suburbQuery]);

  const hasInitialInventory = initialTotal > 0;
  const activeCount = activeFilterChips.length;

  return (
    <section id="location-results" className="mx-auto max-w-7xl px-4 py-6 lg:py-10 sm:px-6 lg:px-8">
      {/* Optional Suburb Heading */}
      {heading && (
        <div className="mb-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">{heading}</h2>
            {subheading && <p className="text-sm text-slate-500 mt-0.5">{subheading}</p>}
          </div>
          {displayedTotal > 0 && (
            <span className="shrink-0 text-xs font-semibold text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-xs">
              {displayedTotal} {displayedTotal === 1 ? "vehicle" : "vehicles"}
            </span>
          )}
        </div>
      )}

      {/* Filter Bar — shown whenever the location has inventory (or active filters from URL) */}
      {(hasInitialInventory || hasFilters) && (
        <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs">
          {/* Desktop 4-Filter Inline Bar */}
          <div className="hidden md:flex flex-wrap items-center gap-2.5">
            {/* 1. Price Range Popover */}
            <div ref={priceBoxRef} className="relative">
              <button
                type="button"
                aria-expanded={priceOpen}
                onClick={() => setPriceOpen((prev) => !prev)}
                className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                  activeFilters.minPrice !== undefined ||
                  activeFilters.maxPrice !== undefined
                    ? "border-[#ea580c] bg-orange-50/70 text-[#c2410c]"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <span>{priceButtonLabel}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${priceOpen ? "rotate-180" : ""}`}
                />
              </button>

              {priceOpen && (
                <div className="absolute left-0 top-12 z-30 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Daily Price (AUD)
                    </span>
                    {(activeFilters.minPrice !== undefined ||
                      activeFilters.maxPrice !== undefined) && (
                      <button
                        type="button"
                        onClick={() =>
                          applyLocationFilters({
                            ...activeFilters,
                            minPrice: undefined,
                            maxPrice: undefined,
                          })
                        }
                        className="text-[11px] font-semibold text-[#ea580c] hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <PriceRangeControl
                    priceMode="daily"
                    minPrice={activeFilters.minPrice}
                    maxPrice={activeFilters.maxPrice}
                    maxCeiling={DAILY_PRICE_MAX}
                    step={5}
                    compact
                    showHelperText={false}
                    minInputId="location-filter-price-min"
                    maxInputId="location-filter-price-max"
                    onCommit={(nextMin, nextMax) =>
                      applyLocationFilters({
                        ...activeFilters,
                        minPrice: nextMin,
                        maxPrice: nextMax,
                      })
                    }
                  />
                </div>
              )}
            </div>

            {/* 2. Vehicle Type / Class (dynamic from inventory/facets) */}
            <select
              aria-label="Vehicle type"
              value={
                categoryOptions.find(
                  (c) =>
                    activeFilters.type &&
                    c.value.toLowerCase() === activeFilters.type.toLowerCase(),
                )?.value ??
                activeFilters.type ??
                ""
              }
              onChange={(e) =>
                applyLocationFilters({
                  ...activeFilters,
                  type: e.target.value || undefined,
                })
              }
              className={`h-10 rounded-xl border px-3 text-xs font-semibold transition-colors focus:border-[#ea580c] focus:outline-none ${
                activeFilters.type
                  ? "border-[#ea580c] bg-orange-50/70 text-[#c2410c]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              <option value="">All vehicle types</option>
              {categoryOptions.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.value} ({cat.count})
                </option>
              ))}
            </select>

            {/* 3. Seats */}
            <select
              aria-label="Seats"
              value={activeFilters.seats ?? ""}
              onChange={(e) =>
                applyLocationFilters({
                  ...activeFilters,
                  seats: (e.target.value || undefined) as SeatRangeBucket | undefined,
                })
              }
              className={`h-10 rounded-xl border px-3 text-xs font-semibold transition-colors focus:border-[#ea580c] focus:outline-none ${
                activeFilters.seats
                  ? "border-[#ea580c] bg-orange-50/70 text-[#c2410c]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              <option value="">Any seats</option>
              {SEAT_RANGE_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                  {displayedFacetCounts?.seats?.[opt.value] !== undefined
                    ? ` (${displayedFacetCounts.seats[opt.value]})`
                    : ""}
                </option>
              ))}
            </select>

            {/* 4. Transmission */}
            <select
              aria-label="Transmission"
              value={activeFilters.transmission ?? ""}
              onChange={(e) =>
                applyLocationFilters({
                  ...activeFilters,
                  transmission: normalizeLocationTransmissionParam(e.target.value),
                })
              }
              className={`h-10 rounded-xl border px-3 text-xs font-semibold transition-colors focus:border-[#ea580c] focus:outline-none ${
                activeFilters.transmission
                  ? "border-[#ea580c] bg-orange-50/70 text-[#c2410c]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              <option value="">Any transmission</option>
              <option value="auto">Auto</option>
              <option value="manual">Manual</option>
            </select>

            {hasFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Clear all
              </button>
            )}

            {isLoading && (
              <span
                aria-live="polite"
                className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-slate-500"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ea580c]" />
                Updating...
              </span>
            )}
          </div>

          {/* Mobile Compact Trigger (< 768px) */}
          <div className="flex items-center justify-between gap-2 md:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open location filters"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-900"
            >
              <SlidersHorizontal className="h-4 w-4 text-[#ea580c]" />
              <span>Filter {locationLabel}</span>
              {activeCount > 0 && (
                <span className="rounded-full bg-[#ea580c] px-2 py-0.5 text-[11px] font-bold text-white">
                  {activeCount}
                </span>
              )}
            </button>

            {hasFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          {/* Active Removable Filter Chips */}
          {activeFilterChips.length > 0 && (
            <div className="mt-2 border-t border-slate-100 pt-1">
              <FilterChips filters={activeFilterChips} onRemove={removeChip} />
            </div>
          )}
        </div>
      )}

      {/* Mobile Filter Sheet Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="right"
          className="w-[90vw] sm:max-w-[360px] p-0 flex flex-col bg-white"
        >
          <SheetHeader className="p-4 border-b border-slate-100 text-left flex flex-row items-center justify-between shrink-0">
            <div>
              <div className="flex items-center gap-2">
                <SheetTitle className="text-lg font-bold text-slate-900">
                  Filters · {locationLabel}
                </SheetTitle>
                {activeCount > 0 && (
                  <span className="rounded-full bg-[#ea580c] px-2 py-0.5 text-[11px] font-bold text-white">
                    {activeCount}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {displayedTotal} {displayedTotal === 1 ? "vehicle" : "vehicles"}
              </p>
            </div>
            <button
              type="button"
              onClick={clearAllFilters}
              disabled={!hasFilters}
              className="mr-8 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear All
            </button>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {/* 1. Price */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Daily Price (AUD)
              </p>
              <PriceRangeControl
                priceMode="daily"
                minPrice={activeFilters.minPrice}
                maxPrice={activeFilters.maxPrice}
                maxCeiling={DAILY_PRICE_MAX}
                step={5}
                compact
                showHelperText={false}
                minInputId="mobile-location-price-min"
                maxInputId="mobile-location-price-max"
                onCommit={(nextMin, nextMax) =>
                  applyLocationFilters({
                    ...activeFilters,
                    minPrice: nextMin,
                    maxPrice: nextMax,
                  })
                }
              />
            </div>

            {/* 2. Vehicle Type */}
            <div>
              <label
                htmlFor="mobile-location-type"
                className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2"
              >
                Vehicle Type
              </label>
              <select
                id="mobile-location-type"
                value={
                  categoryOptions.find(
                    (c) =>
                      activeFilters.type &&
                      c.value.toLowerCase() === activeFilters.type.toLowerCase(),
                  )?.value ??
                  activeFilters.type ??
                  ""
                }
                onChange={(e) =>
                  applyLocationFilters({
                    ...activeFilters,
                    type: e.target.value || undefined,
                  })
                }
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"
              >
                <option value="">All vehicle types</option>
                {categoryOptions.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.value} ({cat.count})
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Seats */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Seats
              </p>
              <div className="grid grid-cols-3 gap-2">
                {SEAT_RANGE_FILTER_OPTIONS.map((opt) => {
                  const selected = activeFilters.seats === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        applyLocationFilters({
                          ...activeFilters,
                          seats: selected ? undefined : opt.value,
                        })
                      }
                      className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                        selected
                          ? "border-[#ea580c] bg-orange-50 text-[#c2410c]"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Transmission */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Transmission
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "auto", label: "Auto" },
                    { value: "manual", label: "Manual" },
                  ] as ReadonlyArray<{
                    value: LocationTransmissionParam;
                    label: string;
                  }>
                ).map((opt) => {
                  const selected = activeFilters.transmission === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        applyLocationFilters({
                          ...activeFilters,
                          transmission: selected ? undefined : opt.value,
                        })
                      }
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                        selected
                          ? "border-[#ea580c] bg-orange-50 text-[#c2410c]"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="shrink-0 p-4 border-t border-slate-100 bg-white pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="w-full flex items-center justify-center gap-2 py-3 bg-[#ea580c] hover:bg-[#d94e07] text-white font-bold text-sm rounded-xl shadow-sm transition-colors"
            >
              <Search className="h-4 w-4" />
              Show {displayedTotal} {displayedTotal === 1 ? "Vehicle" : "Vehicles"}
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Results Header + Grid / Empty States */}
      {fetchError ? (
        <EmptyState
          title={`Could not update filters for ${locationLabel}`}
          description={fetchError}
          actionLabel="Clear filters"
          onAction={clearAllFilters}
        />
      ) : displayedVehicles.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
            <p className="text-sm text-slate-500 font-medium">
              Showing{" "}
              <span className="font-bold text-slate-900">
                {displayedVehicles.length}
              </span>{" "}
              of{" "}
              <span className="font-bold text-slate-900">{displayedTotal}</span>{" "}
              vehicles
            </p>
            {showRefineInSearchLink && (
              <Link
                href={fullSearchHref}
                className="inline-flex items-center gap-2 text-sm font-semibold text-amber-600 hover:text-amber-700 transition-colors"
              >
                Refine with filters →
              </Link>
            )}
          </div>

          <div
            className={`grid gap-6 md:grid-cols-2 lg:grid-cols-3 transition-opacity ${
              isLoading ? "opacity-60" : "opacity-100"
            }`}
          >
            {displayedVehicles.map((vehicle, index) => (
              <VehicleCard
                key={vehicle.id}
                vehicle={vehicle}
                priority={index < priorityCount}
              />
            ))}
          </div>

          {showViewAllOver24 && !hasFilters && displayedTotal > 24 && (
            <div className="mt-10 text-center">
              <Link
                href={fullSearchHref}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                View all {displayedTotal} vehicles in {locationLabel}
              </Link>
            </div>
          )}
        </>
      ) : hasFilters ? (
        <EmptyState
          title={`No matches in ${locationLabel}`}
          description={`No approved vehicles match those filters in ${locationLabel}. Try broadening your price range or clearing filters.`}
          actionLabel="Clear filters / View all"
          onAction={clearAllFilters}
        />
      ) : (
        <EmptyState
          title={unfilteredEmptyTitle ?? `No vehicles currently listed in ${locationLabel}`}
          description={
            unfilteredEmptyDescription ??
            `We're onboarding rental operators in ${locationLabel}. Browse all available vehicles across Australia.`
          }
          actionLabel={unfilteredEmptyLabel}
          actionHref={unfilteredEmptyHref}
        />
      )}
    </section>
  );
}
