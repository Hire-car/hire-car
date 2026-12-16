"use client";

/* eslint-disable react-hooks/set-state-in-effect */
import { startTransition, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { VehicleCard } from "@/components/vehicle-card";
import { FilterSidebar } from "@/components/filter-sidebar";
import { FilterChips } from "@/components/filter-chips";
import { SearchWidget } from "@/components/search-widget";
import { ErrorState } from "@/components/error-state";
import {
  Grid3X3,
  List,
  SlidersHorizontal,
  MapPin,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  Globe,
} from "lucide-react";
import type { Vehicle } from "@/lib/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  countActiveFilters,
  normalizeFilters,
  parseFiltersFromSearchParams,
  serializeFiltersToSearchParams,
  type AdvancedSearchFilters,
  type SearchFacetCounts,
} from "@/lib/search/filter-engine";

type ViewMode = "grid" | "list";
type SortOption = "price-asc" | "price-desc" | "newest" | "rating";

const sortOptions: { value: SortOption; label: string }[] = [
  { value: "price-asc", label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
  { value: "newest", label: "Newest First" },
  { value: "rating", label: "Best Rated" },
];

const PER_PAGE = 20;

function VehicleCardSkeleton() {
  return (
    <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden animate-pulse">
      <div className="aspect-[7/5] w-full bg-white border-b border-slate-100" />
      <div className="p-3.5 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="h-9 bg-slate-100 rounded-lg" />
          <div className="h-9 bg-orange-50 rounded-lg" />
        </div>
        <div className="h-5 bg-slate-200 rounded w-3/4" />
        <div className="h-4 bg-slate-100 rounded w-1/2" />
        <div className="h-10 bg-slate-200 rounded-xl mt-2" />
      </div>
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <VehicleCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function SearchClient({
  initialVehicles,
  initialTotal,
  initialFacetCounts,
}: {
  initialVehicles: Vehicle[];
  initialTotal: number;
  initialFacetCounts: SearchFacetCounts;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const resultsTopRef = useRef<HTMLDivElement>(null);
  const lastAppliedUrlKey = useRef<string>(searchParams.toString());
  const isFirstFetchEffect = useRef(true);
  const activeFetchControllerRef = useRef<AbortController | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>(initialVehicles);
  const [total, setTotal] = useState(initialTotal);
  const [facetCounts, setFacetCounts] = useState<SearchFacetCounts>(initialFacetCounts);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<AdvancedSearchFilters>(() =>
    parseFiltersFromSearchParams((k) => searchParams.get(k)),
  );
  const [page, setPage] = useState(Number(searchParams.get("page") || 1));
  const [sortBy, setSortBy] = useState<SortOption>("price-asc");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [isMobileSearchModalOpen, setIsMobileSearchModalOpen] = useState(false);
  const [isSortOpen, setIsSortOpen] = useState(false);

  const queryText = searchParams.get("q") || "";

  const fetchVehicles = useCallback(
    async (
      currentFilters: AdvancedSearchFilters,
      currentPage: number,
      currentSort: SortOption,
      currentQ: string,
    ) => {
      activeFetchControllerRef.current?.abort();
      const controller = new AbortController();
      activeFetchControllerRef.current = controller;

      setIsLoading(true);
      setError(null);
      try {
        const sortMap: Record<SortOption, string> = {
          "price-asc": "price_per_day_aud:asc",
          "price-desc": "price_per_day_aud:desc",
          newest: "year:desc",
          rating: "avg_rating:desc",
        };
        const params = serializeFiltersToSearchParams(currentFilters, {
          q: currentQ || undefined,
          page: currentPage,
          perPage: PER_PAGE,
          sortBy: sortMap[currentSort],
        });
        params.set("page", String(currentPage));

        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Search failed");
        const data = await res.json();
        if (controller.signal.aborted) return;
        setVehicles(data.vehicles ?? []);
        setTotal(data.total ?? 0);
        if (data.facetCounts) setFacetCounts(data.facetCounts);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError") ||
          (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError")
        ) {
          return;
        }
        setError("Something went wrong loading vehicles. Please try again.");
        setVehicles([]);
        setTotal(0);
      } finally {
        if (activeFetchControllerRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      activeFetchControllerRef.current?.abort();
    };
  }, []);

  // Sync filters state only when URL searchParams actually change (avoids redundant initial fetch after SSR)
  useEffect(() => {
    const nextUrlKey = searchParams.toString();
    if (nextUrlKey === lastAppliedUrlKey.current) return;
    lastAppliedUrlKey.current = nextUrlKey;
    setFilters(parseFiltersFromSearchParams((k) => searchParams.get(k)));
    const urlPage = Number(searchParams.get("page") || 1);
    setPage(Number.isFinite(urlPage) && urlPage >= 1 ? urlPage : 1);
  }, [searchParams]);

  // Run search whenever filters, page, or sort change (skip redundant initial mount fetch since SSR already hydrated)
  useEffect(() => {
    if (isFirstFetchEffect.current) {
      isFirstFetchEffect.current = false;
      return;
    }
    fetchVehicles(filters, page, sortBy, queryText);
  }, [filters, page, sortBy, queryText, fetchVehicles]);

  const handleFilterChange = useCallback(
    (newFilters: AdvancedSearchFilters) => {
      setFilters(newFilters);
      setPage(1);

      const params = serializeFiltersToSearchParams(newFilters, {
        q: queryText || undefined,
      });
      const qs = params.toString();
      if (qs === lastAppliedUrlKey.current) return;
      lastAppliedUrlKey.current = qs;

      startTransition(() => {
        router.replace(qs ? `/search?${qs}` : "/search", { scroll: false });
      });
    },
    [router, queryText],
  );

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    const params = serializeFiltersToSearchParams(filters, {
      q: queryText || undefined,
      page: newPage > 1 ? newPage : undefined,
    });
    const qs = params.toString();
    router.push(qs ? `/search?${qs}` : "/search", { scroll: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const normalized = useMemo(() => normalizeFilters(filters), [filters]);
  const activeCount = useMemo(() => countActiveFilters(filters), [filters]);

  const totalPages = Math.ceil(total / PER_PAGE);
  const showingFrom = total === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const showingTo = Math.min(page * PER_PAGE, total);

  // Build dismissible filter chips for the top bar
  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string }> = [];
    for (const st of normalized.states) {
      chips.push({ key: `state:${st}`, label: `State: ${st}` });
    }
    for (const loc of normalized.locations) {
      chips.push({ key: `location:${loc}`, label: loc });
    }
    for (const cat of normalized.categories) {
      chips.push({ key: `category:${cat}`, label: cat });
    }
    if (normalized.make) {
      chips.push({ key: "make", label: `Make: ${normalized.make}` });
    }
    if (normalized.rentalPeriod !== "any") {
      chips.push({
        key: "rentalPeriod",
        label: normalized.rentalPeriod === "weekly" ? "Weekly Hire" : "Daily Hire",
      });
    }
    if (normalized.minPrice !== undefined && normalized.minPrice > 0) {
      chips.push({
        key: "minPrice",
        label: `Min $${normalized.minPrice}/${normalized.priceMode === "weekly" ? "wk" : "day"}`,
      });
    }
    if (normalized.maxPrice !== undefined) {
      chips.push({
        key: "maxPrice",
        label: `Max $${normalized.maxPrice}/${normalized.priceMode === "weekly" ? "wk" : "day"}`,
      });
    }
    for (const s of normalized.seatOptions) {
      chips.push({ key: `seat:${s}`, label: s >= 8 ? "8+ Seats" : `${s} Seats` });
    }
    for (const t of normalized.transmissions) {
      chips.push({ key: `transmission:${t}`, label: t });
    }
    for (const f of normalized.fuels) {
      chips.push({ key: `fuel:${f}`, label: f });
    }
    for (const feat of normalized.features) {
      chips.push({ key: `feature:${feat}`, label: feat });
    }
    for (const pt of normalized.providerTypes) {
      chips.push({ key: `providerType:${pt}`, label: pt.replace(/_/g, " ") });
    }
    for (const inc of normalized.inclusions) {
      chips.push({ key: `inclusion:${inc}`, label: inc.replace(/_/g, " ") });
    }
    for (const av of normalized.availability) {
      chips.push({ key: `availability:${av}`, label: av.replace(/_/g, " ") });
    }
    if (normalized.pickup) {
      chips.push({ key: "pickup", label: `Pickup: ${normalized.pickup}` });
    }
    if (normalized.returnDate) {
      chips.push({ key: "returnDate", label: `Return: ${normalized.returnDate}` });
    }
    return chips;
  }, [normalized]);

  const handleRemoveChip = (chipKey: string) => {
    const [prefix, ...rest] = chipKey.split(":");
    const value = rest.join(":");

    if (prefix === "state") {
      const next = normalized.states.filter((s) => s !== value);
      handleFilterChange({
        ...filters,
        states: next.length ? next : undefined,
        state: next.length === 1 ? next[0] : undefined,
      });
    } else if (prefix === "location") {
      const next = normalized.locations.filter((l) => l !== value);
      handleFilterChange({
        ...filters,
        locationMode: next.length ? "specific" : "all_australia",
        locations: next.length ? next : undefined,
        city: next.length === 1 ? next[0] : undefined,
      });
    } else if (prefix === "category") {
      const next = normalized.categories.filter((c) => c !== value);
      handleFilterChange({
        ...filters,
        categories: next.length ? next : undefined,
        category: next.length === 1 ? next[0] : undefined,
      });
    } else if (prefix === "seat") {
      const next = normalized.seatOptions.filter((s) => String(s) !== value);
      handleFilterChange({
        ...filters,
        seatOptions: next.length ? next : undefined,
        seats: next.length === 1 ? next[0] : undefined,
      });
    } else if (prefix === "transmission") {
      const next = normalized.transmissions.filter((t) => t !== value);
      handleFilterChange({
        ...filters,
        transmissions: next.length ? next : undefined,
        transmission: next.length === 1 ? next[0] : undefined,
      });
    } else if (prefix === "fuel") {
      const next = normalized.fuels.filter((f) => f !== value);
      handleFilterChange({
        ...filters,
        fuels: next.length ? next : undefined,
        fuel: next.length === 1 ? next[0] : undefined,
      });
    } else if (prefix === "feature") {
      const next = normalized.features.filter((f) => f !== value);
      handleFilterChange({ ...filters, features: next.length ? next : undefined });
    } else if (prefix === "providerType") {
      const next = normalized.providerTypes.filter((p) => p !== value);
      handleFilterChange({ ...filters, providerTypes: next.length ? next : undefined });
    } else if (prefix === "inclusion") {
      const next = normalized.inclusions.filter((i) => i !== value);
      handleFilterChange({ ...filters, inclusions: next.length ? next : undefined });
    } else if (prefix === "availability") {
      const next = normalized.availability.filter((a) => a !== value);
      handleFilterChange({ ...filters, availability: next.length ? next : undefined });
    } else if (chipKey === "rentalPeriod") {
      handleFilterChange({ ...filters, rentalPeriod: "any" });
    } else {
      handleFilterChange({ ...filters, [chipKey]: undefined });
    }
  };

  // Location badge display matching Image 1
  const locationIndicatorText =
    normalized.locations.length > 0
      ? normalized.locations.length === 1
        ? normalized.locations[0]
        : `${normalized.locations.length} Locations`
      : normalized.states.length > 0
        ? normalized.states.join(", ")
        : "Australia Wide";

  const availabilitySubtext =
    normalized.locations.length > 0
      ? `Available in ${normalized.locations.join(", ")}`
      : normalized.states.length > 0
        ? `Available across ${normalized.states.join(", ")}`
        : "Available across Australia";

  // Build enquiry query params to preserve pickup/return/location on VehicleCard CTA
  const enquirySearchContext = useMemo(() => {
    const p = new URLSearchParams();
    if (normalized.pickup) p.set("pickup", normalized.pickup);
    if (normalized.returnDate) p.set("return", normalized.returnDate);
    if (normalized.locations.length === 1) p.set("location", normalized.locations[0]);
    const qs = p.toString();
    return qs ? `?${qs}` : "";
  }, [normalized.pickup, normalized.returnDate, normalized.locations]);

  const visiblePages = (() => {
    const range: number[] = [];
    const delta = 2;
    const left = Math.max(1, page - delta);
    const right = Math.min(totalPages, page + delta);
    for (let i = left; i <= right; i++) range.push(i);
    return range;
  })();

  return (
    <div className="min-h-screen bg-slate-50/60">
      {/* Search Bar (Desktop) */}
      <div className="hidden md:block bg-white border-b border-slate-200 shadow-sm py-4 relative z-20">
        <div className="mx-auto flex justify-center px-4 sm:px-6 lg:px-8">
          <SearchWidget variant="compact" />
        </div>
      </div>

      {/* Mobile Search Pill */}
      <div className="md:hidden bg-white relative z-10 shadow-[var(--shadow-sm)] border-b border-border py-3 px-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMobileSearchModalOpen(true)}
            className="flex-1 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] transition-all rounded-full py-2.5 px-4 flex items-center gap-3 border border-slate-200 shadow-sm min-w-0"
          >
            <Search className="h-4 w-4 text-primary shrink-0" />
            <div className="flex flex-col items-start min-w-0 flex-1">
              <span className="text-sm font-bold text-slate-900 truncate w-full text-left">
                {locationIndicatorText}
              </span>
              <span className="text-xs font-medium text-slate-500 truncate w-full text-left">
                {normalized.pickup && normalized.returnDate ? "Dates selected" : "Add dates"} •{" "}
                {normalized.categories.length > 0 ? normalized.categories.join(", ") : "Any vehicle"}
              </span>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(true)}
            aria-label="Open filters"
            className="shrink-0 bg-white hover:bg-slate-50 active:scale-[0.98] transition-all rounded-full p-3 border border-slate-200 shadow-[var(--shadow-sm)] flex items-center justify-center relative"
          >
            <SlidersHorizontal className="h-4 w-4 text-slate-600" />
            {activeCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#ea580c] text-[9px] text-white font-bold">
                {activeCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <main className="mx-auto max-w-[1480px] px-4 py-6 sm:px-6 lg:px-8">
        {/* Breadcrumb & Image 1 Header */}
        <div className="mb-6">
          <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-3 font-medium">
            <Link href="/" className="hover:text-foreground transition-colors">
              Home
            </Link>
            <span className="text-border">/</span>
            <span className="text-foreground">Search</span>
            {locationIndicatorText !== "Australia Wide" && (
              <>
                <span className="text-border">/</span>
                <span className="text-foreground">{locationIndicatorText}</span>
              </>
            )}
          </nav>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-black text-slate-950 tracking-tight">
                {isLoading ? (
                  <span className="inline-block h-10 w-56 bg-slate-200 rounded-lg animate-pulse" />
                ) : (
                  <>
                    {total} vehicle{total !== 1 ? "s" : ""}
                  </>
                )}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-medium text-slate-600">
                  <Globe className="h-4 w-4 text-slate-700" />
                  {availabilitySubtext}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-bold text-[#c2410c]">
                  <MapPin className="h-3.5 w-3.5 text-[#ea580c]" />
                  {locationIndicatorText}
                </span>
              </div>
            </div>
          </div>

          {(normalized.pickup || normalized.returnDate) && (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-50 border border-amber-200 px-4 py-1.5 text-sm font-medium text-amber-800">
              Dates selected
              {normalized.pickup && ` · Pickup ${normalized.pickup}`}
              {normalized.returnDate && ` · Return ${normalized.returnDate}`}
              <span className="text-amber-600 text-xs">(confirm availability with vendor)</span>
            </p>
          )}
        </div>

        <div className="flex gap-6 lg:gap-7 items-start">
          {/* Desktop Advanced Filter Sidebar */}
          <div className="hidden lg:block w-[320px] xl:w-[340px] shrink-0">
            <div className="sticky top-[88px] max-h-[calc(100vh-100px)] overflow-y-auto pr-0.5">
              <FilterSidebar
                currentFilters={filters}
                onFilterChange={handleFilterChange}
                totalResults={total}
                facetCounts={facetCounts}
                mobileOpen={isMobileFilterOpen}
                onMobileClose={() => setIsMobileFilterOpen(false)}
                onShowResults={() =>
                  resultsTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
              />
            </div>
          </div>

          {/* Results Column */}
          <div ref={resultsTopRef} className="flex-1 min-w-0">
            {/* Active Filter Chips */}
            {activeFilterChips.length > 0 && (
              <div className="mb-4">
                <FilterChips filters={activeFilterChips} onRemove={handleRemoveChip} />
              </div>
            )}

            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5 p-2.5 bg-white rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center gap-3 pl-2">
                <button
                  type="button"
                  onClick={() => setIsMobileFilterOpen(true)}
                  className="lg:hidden flex items-center gap-2 px-3.5 py-2 bg-slate-100 text-slate-800 rounded-lg text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Filters
                  {activeCount > 0 && (
                    <span className="rounded-full bg-[#ea580c] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {activeCount}
                    </span>
                  )}
                </button>

                {!isLoading && (
                  <span className="text-sm font-medium text-slate-500">
                    Showing{" "}
                    <span className="font-bold text-slate-900">
                      {showingFrom}–{showingTo}
                    </span>{" "}
                    of <span className="font-bold text-slate-900">{total}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5 pr-1">
                {/* Sort Dropdown */}
                <div className="relative z-20">
                  <button
                    type="button"
                    onClick={() => setIsSortOpen(!isSortOpen)}
                    className="flex items-center gap-2 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    <ArrowUpDown className="h-4 w-4 text-slate-500" />
                    {sortOptions.find((o) => o.value === sortBy)?.label}
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform ${
                        isSortOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isSortOpen && (
                    <div className="absolute right-0 top-full mt-2 w-52 bg-white rounded-xl border border-slate-200 shadow-lg z-50 overflow-hidden py-1">
                      {sortOptions.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => {
                            setSortBy(option.value);
                            setIsSortOpen(false);
                            setPage(1);
                          }}
                          className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${
                            sortBy === option.value
                              ? "text-[#ea580c] font-bold bg-orange-50/70"
                              : "text-slate-700 hover:bg-slate-50 font-medium"
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* View Toggle */}
                <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-100 p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    className={`p-2 rounded-md transition-all ${
                      viewMode === "grid"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                    title="Grid view"
                    aria-label="Grid view"
                  >
                    <Grid3X3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    className={`p-2 rounded-md transition-all ${
                      viewMode === "list"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                    title="List view"
                    aria-label="List view"
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Mobile Filter Drawer */}
            <div className="lg:hidden">
              <FilterSidebar
                currentFilters={filters}
                onFilterChange={handleFilterChange}
                totalResults={total}
                facetCounts={facetCounts}
                mobileOpen={isMobileFilterOpen}
                onMobileClose={() => setIsMobileFilterOpen(false)}
                mobileOnly
              />
            </div>

            {/* Error State */}
            {error && (
              <ErrorState
                title="Search could not be completed"
                message={error}
                onRetry={() => fetchVehicles(filters, page, sortBy, queryText)}
                showHomeLink={true}
                className="bg-white rounded-xl border border-slate-200 shadow-xs mb-6"
              />
            )}

            {/* Results Grid / Skeleton / Empty */}
            {isLoading ? (
              <SkeletonGrid />
            ) : !error && vehicles.length === 0 ? (
              <div className="text-center py-20 px-6 bg-white rounded-2xl border border-slate-200 shadow-xs">
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-orange-50 border border-orange-100 mb-5">
                  <MapPin className="h-7 w-7 text-[#ea580c]" />
                </div>
                <h3 className="!text-xl !font-bold !leading-snug text-slate-900 mb-2">
                  No vehicles match your filters
                </h3>
                <p className="text-slate-500 max-w-md mx-auto mb-6 text-sm">
                  Try widening your price range, switching to All Australia, or clearing some filters to see available vehicles.
                </p>
                <button
                  type="button"
                  onClick={() => handleFilterChange({})}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-[#ea580c] text-white rounded-xl font-bold text-sm hover:bg-[#d94e07] transition-colors shadow-sm"
                >
                  Clear All Filters
                </button>
              </div>
            ) : !error ? (
              <>
                <div
                  className={
                    viewMode === "grid"
                      ? "grid gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                      : "space-y-4"
                  }
                >
                  {vehicles.map((vehicle, index) => (
                    <div key={vehicle.id} className="h-full">
                      <VehicleCard
                        vehicle={vehicle}
                        priority={index < 4}
                        variant={viewMode}
                        enquiryQuery={enquirySearchContext}
                      />
                    </div>
                  ))}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <nav
                    aria-label="Search results pagination"
                    className="mt-10 flex items-center justify-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => handlePageChange(page - 1)}
                      disabled={page === 1}
                      aria-label="Previous page"
                      className="flex items-center gap-1.5 px-4 py-2.5 border border-slate-200 bg-white rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition-colors"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Prev
                    </button>

                    {visiblePages[0] > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePageChange(1)}
                          aria-label="Page 1"
                          className="w-10 h-10 rounded-lg text-sm font-bold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs transition-colors"
                        >
                          1
                        </button>
                        {visiblePages[0] > 2 && (
                          <span className="text-slate-400 px-1">…</span>
                        )}
                      </>
                    )}

                    {visiblePages.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => handlePageChange(p)}
                        aria-label={`Page ${p}`}
                        aria-current={p === page ? "page" : undefined}
                        className={`w-10 h-10 rounded-lg text-sm font-bold shadow-xs transition-colors ${
                          p === page
                            ? "bg-[#ea580c] text-white"
                            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {p}
                      </button>
                    ))}

                    {visiblePages[visiblePages.length - 1] < totalPages && (
                      <>
                        {visiblePages[visiblePages.length - 1] < totalPages - 1 && (
                          <span className="text-slate-400 px-1">…</span>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePageChange(totalPages)}
                          aria-label={`Page ${totalPages}`}
                          className="w-10 h-10 rounded-lg text-sm font-bold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs transition-colors"
                        >
                          {totalPages}
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => handlePageChange(page + 1)}
                      disabled={page === totalPages}
                      aria-label="Next page"
                      className="flex items-center gap-1.5 px-4 py-2.5 border border-slate-200 bg-white rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition-colors"
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </nav>
                )}
              </>
            ) : null}
          </div>
        </div>
      </main>

      {/* Mobile Search Modal */}
      <Dialog open={isMobileSearchModalOpen} onOpenChange={setIsMobileSearchModalOpen}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-slate-50 border-0 rounded-2xl w-[95vw]">
          <DialogHeader className="p-4 bg-white border-b border-slate-100">
            <DialogTitle className="text-center font-bold text-slate-800">
              Edit Search
            </DialogTitle>
          </DialogHeader>
          <div className="p-4 overflow-y-auto max-h-[70vh]">
            <SearchWidget
              variant="sidebar"
              onSubmit={() => setIsMobileSearchModalOpen(false)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
