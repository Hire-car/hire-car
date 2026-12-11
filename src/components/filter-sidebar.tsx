"use client";

import { useCallback, useState, useEffect, useRef, useMemo, type ReactNode } from "react";
import {
  ChevronDown,
  X,
  RotateCcw,
  MapPin,
  Search,
  Car,
  Calendar,
  Tag,
  Users,
  Settings,
  Fuel,
  Wrench,
  Star,
  ShieldCheck,
  SlidersHorizontal,
  Info,
  Loader2,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AUSTRALIAN_STATES,
  buildLocationSuggestions,
  normalizeAustralianState,
  type AustralianStateCode,
  type LocationSelection,
} from "@/lib/locations/australia";
import {
  AVAILABILITY_OPTIONS,
  FUEL_FILTER_OPTIONS,
  INCLUSION_OPTIONS,
  PRIMARY_VEHICLE_TYPE_OPTIONS,
  PROVIDER_TYPE_OPTIONS,
  SEAT_FILTER_OPTIONS,
  TRANSMISSION_FILTER_OPTIONS,
  countActiveFilters,
  normalizeFilters,
  type AdvancedSearchFilters,
  type AvailabilityFilter,
  type InclusionFilter,
  type LocationMode,
  type PriceModeFilter,
  type ProviderTypeFilter,
  type RentalPeriodFilter,
  type SearchFacetCounts,
} from "@/lib/search/filter-engine";
import { VEHICLE_FEATURES } from "@/lib/vehicle-badges";

interface FilterSidebarProps {
  currentFilters: AdvancedSearchFilters;
  onFilterChange: (filters: AdvancedSearchFilters) => void;
  totalResults: number;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  mobileOnly?: boolean;
  facetCounts?: SearchFacetCounts;
  onShowResults?: () => void;
}

const DAILY_PRICE_MAX = 2000;
const WEEKLY_PRICE_MAX = 10000;

function VehicleTypeIcon({ type, active }: { type: string; active: boolean }) {
  const stroke = active ? "#ea580c" : "#334155";
  const key = type.toLowerCase();

  if (key === "suv") {
    return (
      <svg viewBox="0 0 36 22" className="h-5 w-8" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 14h28v-3.5l-3-1.5-3.5-4.5H11L8 9H5l-1 1.5V14z" />
        <circle cx="10" cy="15.5" r="2.5" fill="white" />
        <circle cx="26" cy="15.5" r="2.5" fill="white" />
      </svg>
    );
  }
  if (key === "people mover") {
    return (
      <svg viewBox="0 0 36 22" className="h-5 w-8" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 14.5h28V9l-3.5-4.5H8.5L5 9v5.5z" />
        <path d="M12 4.5v4.5M20 4.5v4.5M6 9h24" />
        <circle cx="10" cy="15.5" r="2.5" fill="white" />
        <circle cx="26" cy="15.5" r="2.5" fill="white" />
      </svg>
    );
  }
  if (key === "van") {
    return (
      <svg viewBox="0 0 36 22" className="h-5 w-8" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 14.5h28V8.5L27 4.5H5.5a1.5 1.5 0 00-1.5 1.5v8.5z" />
        <path d="M23 4.5v5h8.5" />
        <circle cx="10" cy="15.5" r="2.5" fill="white" />
        <circle cx="26" cy="15.5" r="2.5" fill="white" />
      </svg>
    );
  }
  if (key === "ute") {
    return (
      <svg viewBox="0 0 36 22" className="h-5 w-8" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 14.5h29v-3.5l-3.5-1.5-3.5-4.5h-7v5h-15v4.5z" />
        <circle cx="10" cy="15.5" r="2.5" fill="white" />
        <circle cx="26" cy="15.5" r="2.5" fill="white" />
      </svg>
    );
  }
  if (key === "luxury") {
    return (
      <svg viewBox="0 0 36 22" className="h-5 w-8" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 14.5h30v-2.5l-4-2-5-4.5H13l-4.5 4.5-5.5 2v2.5z" />
        <circle cx="10" cy="15.5" r="2.5" fill="white" />
        <circle cx="26" cy="15.5" r="2.5" fill="white" />
      </svg>
    );
  }
  // All / Sedan silhouette
  return (
    <svg viewBox="0 0 36 22" className="h-5 w-8" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 14.5h28v-3l-4-1.5-4-4.5H12.5L8.5 10 4 11.5v3z" />
      <circle cx="10" cy="15.5" r="2.5" fill="white" />
      <circle cx="26" cy="15.5" r="2.5" fill="white" />
    </svg>
  );
}

interface FilterSectionProps {
  title: string;
  subtitle?: string;
  countBadge?: number | null;
  icon: ReactNode;
  trailingInfo?: string;
  sectionKey: string;
  expandedSections: string[];
  toggleSection: (section: string) => void;
  children: ReactNode;
}

function FilterSection({
  title,
  subtitle,
  countBadge,
  icon,
  trailingInfo,
  sectionKey,
  expandedSections,
  toggleSection,
  children,
}: FilterSectionProps) {
  const isExpanded = expandedSections.includes(sectionKey);

  return (
    <div className="border-b border-slate-100 last:border-0">
      <button
        type="button"
        onClick={() => toggleSection(sectionKey)}
        aria-expanded={isExpanded}
        className="flex w-full items-center justify-between py-3.5 text-left group"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-slate-700 shrink-0">{icon}</span>
          <span className="font-semibold text-sm text-slate-900 truncate">
            {title}
          </span>
          {subtitle && (
            <span className="text-xs font-medium text-slate-500 truncate">
              {subtitle}
            </span>
          )}
          {countBadge !== undefined && countBadge !== null && (
            <span className="text-xs font-medium text-slate-400 shrink-0">
              ({countBadge})
            </span>
          )}
          {trailingInfo && (
            <span title={trailingInfo} className="text-slate-400 hover:text-slate-600">
              <Info className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 text-slate-400 shrink-0 transition-transform ${
            isExpanded ? "rotate-180" : ""
          }`}
        />
      </button>
      {isExpanded && <div className="pb-4 pt-0.5">{children}</div>}
    </div>
  );
}

export function FilterSidebar({
  currentFilters,
  onFilterChange,
  totalResults,
  mobileOpen = false,
  onMobileClose,
  mobileOnly = false,
  facetCounts,
  onShowResults,
}: FilterSidebarProps) {
  const [expandedSections, setExpandedSections] = useState<string[]>([
    "location",
    "category",
    "rentalPeriod",
    "price",
  ]);

  const normalized = useMemo(() => normalizeFilters(currentFilters), [currentFilters]);
  const activeCount = useMemo(() => countActiveFilters(currentFilters), [currentFilters]);

  // Location search autocomplete state
  const [locationQuery, setLocationQuery] = useState("");
  const [locationOpen, setLocationOpen] = useState(false);
  const [remoteLocations, setRemoteLocations] = useState<LocationSelection[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const locationBoxRef = useRef<HTMLDivElement>(null);

  // Price inputs & slider state: decouple 60fps live drag values from committed URL/API filters
  const priceMode: PriceModeFilter = normalized.priceMode;
  const maxCeiling = priceMode === "weekly" ? WEEKLY_PRICE_MAX : DAILY_PRICE_MAX;
  const sliderStep = priceMode === "weekly" ? 25 : 5;
  const committedMin = normalized.minPrice ?? 0;
  const committedMax = Math.min(normalized.maxPrice ?? maxCeiling, maxCeiling);

  const [liveRange, setLiveRange] = useState<{
    mode: PriceModeFilter;
    min: number;
    max: number;
  } | null>(null);
  const activeLiveRange = liveRange && liveRange.mode === priceMode ? liveRange : null;
  const displayMin = activeLiveRange
    ? Math.max(0, Math.min(activeLiveRange.min, maxCeiling))
    : committedMin;
  const displayMax = activeLiveRange
    ? Math.max(displayMin, Math.min(activeLiveRange.max, maxCeiling))
    : committedMax;

  const [draftMin, setDraftMin] = useState<string | null>(null);
  const [draftMax, setDraftMax] = useState<string | null>(null);
  const minInput = draftMin ?? String(displayMin);
  const maxInput = draftMax ?? String(displayMax);

  const priceCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRangeRef = useRef<{ mode: PriceModeFilter; min: number; max: number } | null>(null);

  const clearPendingPriceCommit = useCallback(() => {
    if (priceCommitTimerRef.current !== null) {
      clearTimeout(priceCommitTimerRef.current);
      priceCommitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPendingPriceCommit();
    };
  }, [clearPendingPriceCommit]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (locationBoxRef.current && !locationBoxRef.current.contains(e.target as Node)) {
        setLocationOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const localLocationSuggestions = useMemo(
    () => buildLocationSuggestions(locationQuery, 8),
    [locationQuery],
  );

  // Photon geocode fallback for suburbs not in built-in directory
  useEffect(() => {
    const q = locationQuery.trim();
    if (!locationOpen || q.length < 3 || localLocationSuggestions.length >= 4) {
      const clearId = setTimeout(() => setRemoteLocations([]), 0);
      return () => clearTimeout(clearId);
    }

    const timer = setTimeout(async () => {
      setRemoteLoading(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&limit=5`);
        if (!res.ok) return;
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        const mapped: LocationSelection[] = [];
        for (const f of features) {
          const p = f?.properties ?? {};
          const name = p.locality || p.district || p.name || p.city;
          const st = normalizeAustralianState(p.state);
          if (!name) continue;
          mapped.push({
            label: `${name}${st ? `, ${st}` : ""}${p.postcode ? ` ${p.postcode}` : ""}`,
            type: "suburb",
            suburb: name,
            state: st ?? undefined,
            postcode: p.postcode,
          });
        }
        setRemoteLocations(mapped);
      } catch {
        setRemoteLocations([]);
      } finally {
        setRemoteLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [locationQuery, locationOpen, localLocationSuggestions.length]);

  const toggleSection = (section: string) => {
    setExpandedSections((prev) =>
      prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section],
    );
  };

  const applyFilters = (patch: Partial<AdvancedSearchFilters>) => {
    onFilterChange({
      ...currentFilters,
      ...patch,
    });
  };

  const clearAllFilters = () => {
    clearPendingPriceCommit();
    pendingRangeRef.current = null;
    setLiveRange(null);
    setDraftMin(null);
    setDraftMax(null);
    setLocationQuery("");
    onFilterChange({});
  };

  const handleLocationModeChange = (mode: LocationMode) => {
    if (mode === "all_australia") {
      applyFilters({
        locationMode: "all_australia",
        locations: undefined,
        city: undefined,
      });
    } else {
      applyFilters({
        locationMode: "specific",
        states: undefined,
        state: undefined,
      });
    }
  };

  const toggleState = (code: AustralianStateCode) => {
    const exists = normalized.states.includes(code);
    const next = exists
      ? normalized.states.filter((s) => s !== code)
      : [...normalized.states, code];
    applyFilters({
      locationMode: "all_australia",
      states: next.length > 0 ? next : undefined,
      state: next.length === 1 ? next[0] : undefined,
      locations: undefined,
      city: undefined,
    });
  };

  const addSpecificLocation = (sel: LocationSelection) => {
    if (sel.type === "state" && sel.state) {
      toggleState(sel.state);
      setLocationQuery("");
      setLocationOpen(false);
      return;
    }
    const label = sel.label.trim();
    if (!label) return;
    const exists = normalized.locations.some(
      (l) => l.toLowerCase() === label.toLowerCase(),
    );
    const next = exists ? normalized.locations : [...normalized.locations, label];
    applyFilters({
      locationMode: "specific",
      locations: next,
      city: next.length === 1 ? next[0] : undefined,
      states: undefined,
      state: undefined,
    });
    setLocationQuery("");
    setLocationOpen(false);
  };

  const removeSpecificLocation = (loc: string) => {
    const next = normalized.locations.filter(
      (l) => l.toLowerCase() !== loc.toLowerCase(),
    );
    applyFilters({
      locationMode: next.length > 0 ? "specific" : "all_australia",
      locations: next.length > 0 ? next : undefined,
      city: next.length === 1 ? next[0] : undefined,
    });
  };

  const toggleCategory = (catValue: string | "ALL") => {
    if (catValue === "ALL") {
      applyFilters({ categories: undefined, category: undefined });
      return;
    }
    const exists = normalized.categories.some(
      (c) => c.toLowerCase() === catValue.toLowerCase(),
    );
    const next = exists
      ? normalized.categories.filter((c) => c.toLowerCase() !== catValue.toLowerCase())
      : [...normalized.categories, catValue];
    applyFilters({
      categories: next.length > 0 ? next : undefined,
      category: next.length === 1 ? next[0] : undefined,
    });
  };

  const handleRentalPeriodChange = (period: RentalPeriodFilter) => {
    const nextPriceMode: PriceModeFilter =
      period === "weekly" ? "weekly" : period === "daily" ? "daily" : priceMode;
    applyFilters({
      rentalPeriod: period,
      priceMode: nextPriceMode,
      ...(nextPriceMode !== priceMode ? { minPrice: undefined, maxPrice: undefined } : {}),
    });
  };

  const handlePriceModeChange = (mode: PriceModeFilter) => {
    if (mode === priceMode) return;
    clearPendingPriceCommit();
    pendingRangeRef.current = null;
    setLiveRange(null);
    setDraftMin(null);
    setDraftMax(null);
    applyFilters({
      priceMode: mode,
      minPrice: undefined,
      maxPrice: undefined,
    });
  };

  const commitPriceRange = (nextMin: number, nextMax: number) => {
    clearPendingPriceCommit();
    pendingRangeRef.current = null;
    const safeMin = Math.max(0, Math.min(Math.floor(nextMin), maxCeiling));
    const safeMax = Math.max(safeMin, Math.min(Math.floor(nextMax), maxCeiling));
    setLiveRange(null);
    setDraftMin(null);
    setDraftMax(null);
    if (safeMin === committedMin && safeMax === committedMax) {
      return;
    }
    applyFilters({
      priceMode,
      minPrice: safeMin > 0 ? safeMin : undefined,
      maxPrice: safeMax < maxCeiling ? safeMax : undefined,
    });
  };

  const schedulePriceCommit = (nextMin: number, nextMax: number, delayMs = 280) => {
    const safeMin = Math.max(0, Math.min(Math.floor(nextMin), maxCeiling));
    const safeMax = Math.max(safeMin, Math.min(Math.floor(nextMax), maxCeiling));
    const nextRange = { mode: priceMode, min: safeMin, max: safeMax };
    setLiveRange(nextRange);
    pendingRangeRef.current = nextRange;
    clearPendingPriceCommit();
    priceCommitTimerRef.current = setTimeout(() => {
      priceCommitTimerRef.current = null;
      const pending = pendingRangeRef.current;
      if (pending && pending.mode === priceMode) {
        commitPriceRange(pending.min, pending.max);
      }
    }, delayMs);
  };

  const flushPendingPriceCommit = () => {
    clearPendingPriceCommit();
    const pending = pendingRangeRef.current;
    if (pending && pending.mode === priceMode) {
      commitPriceRange(pending.min, pending.max);
    }
  };

  const toggleSeat = (seatVal: number) => {
    const exists = normalized.seatOptions.includes(seatVal);
    const next = exists
      ? normalized.seatOptions.filter((s) => s !== seatVal)
      : [...normalized.seatOptions, seatVal];
    applyFilters({
      seatOptions: next.length > 0 ? next : undefined,
      seats: next.length === 1 ? next[0] : undefined,
    });
  };

  const toggleTransmission = (val: string) => {
    const exists = normalized.transmissions.includes(val);
    const next = exists
      ? normalized.transmissions.filter((t) => t !== val)
      : [...normalized.transmissions, val];
    applyFilters({
      transmissions: next.length > 0 ? next : undefined,
      transmission: next.length === 1 ? next[0] : undefined,
    });
  };

  const toggleFuel = (val: string) => {
    const exists = normalized.fuels.includes(val);
    const next = exists
      ? normalized.fuels.filter((f) => f !== val)
      : [...normalized.fuels, val];
    applyFilters({
      fuels: next.length > 0 ? next : undefined,
      fuel: next.length === 1 ? next[0] : undefined,
    });
  };

  const toggleFeature = (val: string) => {
    const exists = normalized.features.includes(val);
    const next = exists
      ? normalized.features.filter((f) => f !== val)
      : [...normalized.features, val];
    applyFilters({ features: next.length > 0 ? next : undefined });
  };

  const toggleProviderType = (val: ProviderTypeFilter) => {
    const exists = normalized.providerTypes.includes(val);
    const next = exists
      ? normalized.providerTypes.filter((p) => p !== val)
      : [...normalized.providerTypes, val];
    applyFilters({ providerTypes: next.length > 0 ? next : undefined });
  };

  const toggleInclusion = (val: InclusionFilter) => {
    const exists = normalized.inclusions.includes(val);
    const next = exists
      ? normalized.inclusions.filter((i) => i !== val)
      : [...normalized.inclusions, val];
    applyFilters({ inclusions: next.length > 0 ? next : undefined });
  };

  const toggleAvailability = (val: AvailabilityFilter) => {
    const exists = normalized.availability.includes(val);
    const next = exists
      ? normalized.availability.filter((a) => a !== val)
      : [...normalized.availability, val];
    applyFilters({ availability: next.length > 0 ? next : undefined });
  };

  const allAustraliaCount =
    typeof facetCounts?.allAustralia === "number" ? facetCounts.allAustralia : totalResults;
  const stateFacet = (facetCounts?.state ?? {}) as Record<string, number>;
  const categoryFacet = useMemo(
    () => (facetCounts?.category ?? {}) as Record<string, number>,
    [facetCounts?.category],
  );
  const vehicleTypeCards = useMemo(() => {
    const primaryList: Array<{ value: string; label: string }> = [
      ...PRIMARY_VEHICLE_TYPE_OPTIONS,
    ];
    const primaryKeys = new Set(primaryList.map((c) => c.value.toLowerCase()));
    const extraFromInventory = Object.entries(categoryFacet)
      .filter(([cat, count]) => count > 0 && !primaryKeys.has(cat.toLowerCase()))
      .map(([cat]) => ({ value: cat, label: cat }));
    // Also keep any currently selected non-primary category visible
    for (const sel of normalized.categories) {
      if (
        !primaryKeys.has(sel.toLowerCase()) &&
        !extraFromInventory.some((e) => e.value.toLowerCase() === sel.toLowerCase())
      ) {
        extraFromInventory.push({ value: sel, label: sel });
      }
    }
    return [...primaryList, ...extraFromInventory];
  }, [categoryFacet, normalized.categories]);
  const rentalFacet = (facetCounts?.rentalPeriod ?? {}) as Record<string, number>;
  const seatsFacet = (facetCounts?.seats ?? {}) as Record<string, number>;
  const transmissionFacet = (facetCounts?.transmission ?? {}) as Record<string, number>;
  const fuelFacet = useMemo(
    () => (facetCounts?.fuel ?? {}) as Record<string, number>,
    [facetCounts?.fuel],
  );
  const featuresFacet = useMemo(
    () => (facetCounts?.features ?? {}) as Record<string, number>,
    [facetCounts?.features],
  );
  const providerFacet = (facetCounts?.providerType ?? {}) as Record<string, number>;
  const inclusionFacet = (facetCounts?.inclusions ?? {}) as Record<string, number>;
  const availabilityFacet = (facetCounts?.availability ?? {}) as Record<string, number>;

  const totalCategoryCount = Object.values(categoryFacet).reduce((acc, n) => acc + n, 0) || totalResults;
  const anyPeriodCount = rentalFacet.any ?? totalResults;
  const dailyPeriodCount = rentalFacet.daily ?? totalResults;
  const weeklyPeriodCount = rentalFacet.weekly ?? 0;

  // Populate Features list from real inventory features + core VEHICLE_FEATURES
  const featureOptionsToDisplay = useMemo(() => {
    const withCounts = VEHICLE_FEATURES.filter((f) => (featuresFacet[f] ?? 0) > 0);
    if (withCounts.length > 0) {
      // Include any currently selected feature even if count is 0
      const merged = Array.from(new Set([...withCounts, ...normalized.features]));
      return merged;
    }
    return VEHICLE_FEATURES.slice(0, 12);
  }, [featuresFacet, normalized.features]);

  const fuelOptionsToDisplay = useMemo(() => {
    return FUEL_FILTER_OPTIONS.filter(
      (f) =>
        ["Petrol", "Diesel", "Hybrid", "Electric"].includes(f.value) ||
        (fuelFacet[f.value] ?? 0) > 0 ||
        normalized.fuels.includes(f.value),
    );
  }, [fuelFacet, normalized.fuels]);

  // Dual slider percentage positions (bound to live drag values for 60fps feedback)
  const minPercent = Math.round((displayMin / maxCeiling) * 100);
  const maxPercent = Math.round((displayMax / maxCeiling) * 100);

  const locationScopeLabel =
    normalized.locationMode === "specific" && normalized.locations.length > 0
      ? `(${normalized.locations.length} selected)`
      : normalized.states.length > 0
        ? `(${normalized.states.join(", ")})`
        : "(Australia Wide)";

  const handleClose = () => {
    onMobileClose?.();
  };

  const handleBottomAction = () => {
    if (mobileOnly) {
      handleClose();
    } else {
      onShowResults?.();
    }
  };

  const filterBody = (
    <div className="flex-1 overflow-y-auto lg:overflow-visible px-4">
      {/* ── 1. LOCATION ──────────────────────────────────────────────────── */}
      <FilterSection
        title="Location"
        subtitle={locationScopeLabel}
        countBadge={totalResults}
        icon={<MapPin className="h-4 w-4" />}
        sectionKey="location"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-3">
          {/* Segmented All Australia / Specific Locations toggle */}
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => handleLocationModeChange("all_australia")}
              className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-all ${
                normalized.locationMode === "all_australia"
                  ? "bg-[#ea580c] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All Australia ({allAustraliaCount})
            </button>
            <button
              type="button"
              onClick={() => handleLocationModeChange("specific")}
              className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-all ${
                normalized.locationMode === "specific"
                  ? "bg-[#ea580c] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Specific Locations
              {normalized.locations.length > 0 ? ` (${normalized.locations.length})` : ""}
            </button>
          </div>

          {/* Search Suburb / City / Postcode / State */}
          <div ref={locationBoxRef} className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={locationQuery}
              onFocus={() => setLocationOpen(true)}
              onChange={(e) => {
                setLocationQuery(e.target.value);
                setLocationOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && locationQuery.trim().length >= 2) {
                  e.preventDefault();
                  const first = localLocationSuggestions[0] ?? remoteLocations[0];
                  if (first) {
                    addSpecificLocation(first);
                  } else {
                    addSpecificLocation({
                      label: locationQuery.trim(),
                      type: "suburb",
                      suburb: locationQuery.trim(),
                    });
                  }
                }
              }}
              placeholder="Search suburb, city, postcode or state"
              aria-label="Search suburb, city, postcode or state"
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
            />
            {remoteLoading && (
              <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-slate-400" />
            )}

            {locationOpen &&
              locationQuery.trim().length > 0 &&
              (localLocationSuggestions.length > 0 || remoteLocations.length > 0) && (
                <ul
                  role="listbox"
                  aria-label="Location suggestions"
                  className="absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
                >
                  {[...localLocationSuggestions, ...remoteLocations].map((sel, idx) => (
                    <li key={`${sel.type}-${sel.label}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => addSpecificLocation(sel)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-orange-50 transition-colors"
                      >
                        <span className="font-medium text-slate-900 truncate">
                          {sel.label}
                        </span>
                        <span className="ml-2 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                          {sel.type}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </div>

          {/* All Australia mode: 2-column state checklist matching Image 1 */}
          {normalized.locationMode === "all_australia" ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-0.5">
              {AUSTRALIAN_STATES.map((st) => {
                const count = stateFacet[st.code] ?? 0;
                const checked = normalized.states.includes(st.code);
                return (
                  <label
                    key={st.code}
                    className="flex items-center gap-2 cursor-pointer group text-xs"
                    title={st.name}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleState(st.code)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#ea580c] accent-[#ea580c] focus:ring-[#ea580c]"
                    />
                    <span className="font-semibold text-slate-700 group-hover:text-slate-950">
                      {st.code}
                    </span>
                    <span className="text-slate-400">({count})</span>
                  </label>
                );
              })}
            </div>
          ) : (
            /* Specific Locations mode: selected chips */
            <div className="space-y-2">
              {normalized.locations.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {normalized.locations.map((loc) => (
                    <span
                      key={loc}
                      className="inline-flex items-center gap-1 rounded-full bg-orange-50 border border-orange-200 px-2.5 py-1 text-xs font-semibold text-[#c2410c]"
                    >
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span className="max-w-[180px] truncate">{loc}</span>
                      <button
                        type="button"
                        onClick={() => removeSpecificLocation(loc)}
                        aria-label={`Remove location ${loc}`}
                        className="rounded-full p-0.5 hover:bg-orange-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Search above to pick one or more suburbs, cities, or postcodes.
                </p>
              )}
            </div>
          )}
        </div>
      </FilterSection>

      {/* ── 2. VEHICLE TYPE ──────────────────────────────────────────────── */}
      <FilterSection
        title="Vehicle Type"
        countBadge={totalCategoryCount}
        icon={<Car className="h-4 w-4" />}
        sectionKey="category"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="grid grid-cols-4 gap-1.5">
          {/* "All" Card */}
          <button
            type="button"
            onClick={() => toggleCategory("ALL")}
            aria-pressed={normalized.categories.length === 0}
            className={`flex flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition-all ${
              normalized.categories.length === 0
                ? "border-[#ea580c] bg-orange-50/70 text-[#ea580c] shadow-xs"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
            }`}
          >
            <VehicleTypeIcon type="All" active={normalized.categories.length === 0} />
            <span className="mt-1 text-[10px] font-bold leading-tight">All</span>
            <span className="text-[9px] text-slate-400">({totalCategoryCount})</span>
          </button>

          {vehicleTypeCards.map((cat) => {
            const active = normalized.categories.some(
              (c) => c.toLowerCase() === cat.value.toLowerCase(),
            );
            const count = categoryFacet[cat.value] ?? 0;
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => toggleCategory(cat.value)}
                aria-pressed={active}
                className={`flex flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition-all ${
                  active
                    ? "border-[#ea580c] bg-orange-50/70 text-[#ea580c] shadow-xs"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <VehicleTypeIcon type={cat.value} active={active} />
                <span className="mt-1 text-[10px] font-semibold leading-tight line-clamp-2">
                  {cat.label}
                </span>
                <span className="text-[9px] text-slate-400">({count})</span>
              </button>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 3. RENTAL PERIOD ─────────────────────────────────────────────── */}
      <FilterSection
        title="Rental Period"
        countBadge={anyPeriodCount}
        icon={<Calendar className="h-4 w-4" />}
        sectionKey="rentalPeriod"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { value: "any", label: "Any", count: anyPeriodCount },
              { value: "daily", label: "Daily", count: dailyPeriodCount },
              { value: "weekly", label: "Weekly", count: weeklyPeriodCount },
            ] as const
          ).map((opt) => {
            const active = normalized.rentalPeriod === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleRentalPeriodChange(opt.value)}
                aria-pressed={active}
                className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-all text-center ${
                  active
                    ? "border-[#ea580c] bg-orange-50/80 text-[#c2410c]"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                {opt.label} ({opt.count})
              </button>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 4. PRICE RANGE ───────────────────────────────────────────────── */}
      <FilterSection
        title="Price Range"
        icon={<Tag className="h-4 w-4" />}
        sectionKey="price"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-3.5">
          {/* Daily Rate / Weekly Rate mode switch */}
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => handlePriceModeChange("daily")}
              className={`rounded-md py-1.5 text-xs font-semibold transition-all ${
                priceMode === "daily"
                  ? "bg-[#ea580c] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Daily Rate
            </button>
            <button
              type="button"
              onClick={() => handlePriceModeChange("weekly")}
              className={`rounded-md py-1.5 text-xs font-semibold transition-all ${
                priceMode === "weekly"
                  ? "bg-[#ea580c] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Weekly Rate
            </button>
          </div>

          {/* Min / Max AUD inputs */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="filter-price-min"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Min ($/{priceMode === "weekly" ? "week" : "day"})
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
                  $
                </span>
                <input
                  id="filter-price-min"
                  type="number"
                  min={0}
                  max={displayMax}
                  step={sliderStep}
                  value={minInput}
                  onBlur={() => {
                    setDraftMin(null);
                    flushPendingPriceCommit();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      flushPendingPriceCommit();
                    }
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setDraftMin(raw);
                    if (raw === "") {
                      schedulePriceCommit(0, displayMax, 300);
                      return;
                    }
                    const parsed = Number(raw);
                    if (Number.isFinite(parsed) && parsed >= 0) {
                      schedulePriceCommit(Math.min(parsed, displayMax), displayMax, 300);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white pl-6 pr-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="filter-price-max"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Max ($/{priceMode === "weekly" ? "week" : "day"})
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
                  $
                </span>
                <input
                  id="filter-price-max"
                  type="number"
                  min={displayMin}
                  max={maxCeiling}
                  step={sliderStep}
                  value={maxInput}
                  onBlur={() => {
                    setDraftMax(null);
                    flushPendingPriceCommit();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      flushPendingPriceCommit();
                    }
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setDraftMax(raw);
                    if (raw === "") {
                      schedulePriceCommit(displayMin, maxCeiling, 300);
                      return;
                    }
                    const parsed = Number(raw);
                    if (Number.isFinite(parsed) && parsed >= 0) {
                      schedulePriceCommit(displayMin, Math.max(parsed, displayMin), 300);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white pl-6 pr-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
                />
              </div>
            </div>
          </div>

          {/* Dual-Ended Synchronised Range Slider */}
          <div className="relative h-6 flex items-center pt-1">
            <div className="relative h-1.5 w-full rounded-full bg-slate-200">
              <div
                className="absolute h-full rounded-full bg-[#ea580c]"
                style={{
                  left: `${minPercent}%`,
                  width: `${Math.max(0, maxPercent - minPercent)}%`,
                }}
              />
            </div>
            <input
              type="range"
              aria-label={`Minimum ${priceMode} price`}
              min={0}
              max={maxCeiling}
              step={sliderStep}
              value={displayMin}
              onChange={(e) => {
                const nextMin = Math.min(Number(e.target.value), displayMax);
                setDraftMin(null);
                schedulePriceCommit(nextMin, displayMax);
              }}
              onPointerUp={flushPendingPriceCommit}
              onMouseUp={flushPendingPriceCommit}
              onTouchEnd={flushPendingPriceCommit}
              onKeyUp={flushPendingPriceCommit}
              onBlur={flushPendingPriceCommit}
              className="pointer-events-none absolute inset-x-0 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#ea580c] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#ea580c] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
            />
            <input
              type="range"
              aria-label={`Maximum ${priceMode} price`}
              min={0}
              max={maxCeiling}
              step={sliderStep}
              value={displayMax}
              onChange={(e) => {
                const nextMax = Math.max(Number(e.target.value), displayMin);
                setDraftMax(null);
                schedulePriceCommit(displayMin, nextMax);
              }}
              onPointerUp={flushPendingPriceCommit}
              onMouseUp={flushPendingPriceCommit}
              onTouchEnd={flushPendingPriceCommit}
              onKeyUp={flushPendingPriceCommit}
              onBlur={flushPendingPriceCommit}
              className="pointer-events-none absolute inset-x-0 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#ea580c] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#ea580c] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
            />
          </div>
          <p className="text-[11px] text-slate-400">
            AUD · {priceMode === "weekly" ? "Uses actual stored weekly rates" : "Daily rental rates"}
          </p>
        </div>
      </FilterSection>

      {/* ── 5. SEATS ─────────────────────────────────────────────────────── */}
      <FilterSection
        title="Seats"
        countBadge={SEAT_FILTER_OPTIONS.length}
        icon={<Users className="h-4 w-4" />}
        sectionKey="seats"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="flex flex-wrap gap-1.5">
          {SEAT_FILTER_OPTIONS.map((opt) => {
            const active = normalized.seatOptions.includes(opt.value);
            const count = seatsFacet[String(opt.value)] ?? 0;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => toggleSeat(opt.value)}
                aria-pressed={active}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-[#ea580c] bg-orange-50 text-[#c2410c] font-semibold"
                    : "border-slate-200 text-slate-700 hover:border-slate-300"
                }`}
              >
                {opt.label} <span className="text-slate-400">({count})</span>
              </button>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 6. TRANSMISSION ──────────────────────────────────────────────── */}
      <FilterSection
        title="Transmission"
        countBadge={TRANSMISSION_FILTER_OPTIONS.length}
        icon={<Settings className="h-4 w-4" />}
        sectionKey="transmission"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-2">
          {TRANSMISSION_FILTER_OPTIONS.map((tr) => {
            const checked = normalized.transmissions.includes(tr.value);
            const count = transmissionFacet[tr.value] ?? 0;
            return (
              <label key={tr.value} className="flex items-center gap-2.5 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleTransmission(tr.value)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#ea580c]"
                />
                <span className="flex-1 text-slate-700 font-medium">{tr.label}</span>
                <span className="text-slate-400">({count})</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 7. FUEL TYPE ─────────────────────────────────────────────────── */}
      <FilterSection
        title="Fuel Type"
        countBadge={fuelOptionsToDisplay.length}
        icon={<Fuel className="h-4 w-4" />}
        sectionKey="fuel"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-2">
          {fuelOptionsToDisplay.map((f) => {
            const checked = normalized.fuels.includes(f.value);
            const count = fuelFacet[f.value] ?? 0;
            return (
              <label key={f.value} className="flex items-center gap-2.5 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleFuel(f.value)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#ea580c]"
                />
                <span className="flex-1 text-slate-700 font-medium">{f.label}</span>
                <span className="text-slate-400">({count})</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 8. FEATURES ──────────────────────────────────────────────────── */}
      <FilterSection
        title="Features"
        countBadge={featureOptionsToDisplay.length}
        icon={<Wrench className="h-4 w-4" />}
        sectionKey="features"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
          {featureOptionsToDisplay.map((feat) => {
            const checked = normalized.features.includes(feat);
            const count = featuresFacet[feat] ?? 0;
            return (
              <label key={feat} className="flex items-center gap-2.5 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleFeature(feat)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#ea580c]"
                />
                <span className="flex-1 text-slate-700 font-medium">{feat}</span>
                <span className="text-slate-400">({count})</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 9. PROVIDER TYPE ─────────────────────────────────────────────── */}
      <FilterSection
        title="Provider Type"
        countBadge={PROVIDER_TYPE_OPTIONS.length}
        icon={<Star className="h-4 w-4" />}
        trailingInfo="Filter by verified Australian rental businesses, Super Hosts, or Instant Book operators"
        sectionKey="providerType"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-2.5">
          {PROVIDER_TYPE_OPTIONS.map((pt) => {
            const checked = normalized.providerTypes.includes(pt.value);
            const count = providerFacet[pt.value] ?? 0;
            return (
              <label key={pt.value} className="flex items-start gap-2.5 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleProviderType(pt.value)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-[#ea580c]"
                />
                <span className="flex-1">
                  <span className="block text-slate-700 font-medium">{pt.label}</span>
                  <span className="block text-[10px] text-slate-400">{pt.description}</span>
                </span>
                <span className="text-slate-400">({count})</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 10. INSURANCE & INCLUSIONS ───────────────────────────────────── */}
      <FilterSection
        title="Insurance & Inclusions"
        countBadge={INCLUSION_OPTIONS.length}
        icon={<ShieldCheck className="h-4 w-4" />}
        sectionKey="inclusions"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-2">
          {INCLUSION_OPTIONS.map((inc) => {
            const checked = normalized.inclusions.includes(inc.value);
            const count = inclusionFacet[inc.value] ?? 0;
            return (
              <label key={inc.value} className="flex items-center gap-2.5 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleInclusion(inc.value)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#ea580c]"
                />
                <span className="flex-1 text-slate-700 font-medium">{inc.label}</span>
                <span className="text-slate-400">({count})</span>
              </label>
            );
          })}
        </div>
      </FilterSection>

      {/* ── 11. AVAILABILITY ─────────────────────────────────────────────── */}
      <FilterSection
        title="Availability"
        countBadge={AVAILABILITY_OPTIONS.length}
        icon={<SlidersHorizontal className="h-4 w-4" />}
        sectionKey="availability"
        expandedSections={expandedSections}
        toggleSection={toggleSection}
      >
        <div className="space-y-2">
          {AVAILABILITY_OPTIONS.map((av) => {
            const checked = normalized.availability.includes(av.value);
            const count = availabilityFacet[av.value] ?? 0;
            return (
              <label key={av.value} className="flex items-center gap-2.5 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleAvailability(av.value)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#ea580c]"
                />
                <span className="flex-1 text-slate-700 font-medium">{av.label}</span>
                <span className="text-slate-400">({count})</span>
              </label>
            );
          })}
        </div>
      </FilterSection>
    </div>
  );

  const showButtonLabel = `Show ${totalResults} ${totalResults === 1 ? "Vehicle" : "Vehicles"}`;

  if (mobileOnly) {
    return (
      <Sheet open={mobileOpen} onOpenChange={(open) => !open && handleClose()}>
        <SheetContent
          side="right"
          className="w-[90vw] sm:max-w-[360px] p-0 flex flex-col bg-white"
        >
          <SheetHeader className="p-4 border-b border-slate-100 text-left flex flex-row items-center justify-between shrink-0">
            <div>
              <div className="flex items-center gap-2">
                <SheetTitle className="text-lg font-bold text-slate-900">
                  Filters
                </SheetTitle>
                {activeCount > 0 && (
                  <span className="rounded-full bg-[#ea580c] px-2 py-0.5 text-[11px] font-bold text-white">
                    {activeCount} active
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {totalResults} {totalResults === 1 ? "result" : "results"}
              </p>
            </div>
            <button
              type="button"
              onClick={clearAllFilters}
              disabled={activeCount === 0}
              className="mr-8 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear All
            </button>
          </SheetHeader>

          {filterBody}

          <div className="shrink-0 p-4 border-t border-slate-100 bg-white pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleBottomAction}
              className="w-full flex items-center justify-center gap-2 py-3 bg-[#ea580c] hover:bg-[#d94e07] text-white font-bold text-sm rounded-xl shadow-sm transition-colors"
            >
              <Search className="h-4 w-4" />
              {showButtonLabel}
            </button>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <aside className="hidden lg:block bg-transparent">
      <div className="flex flex-col bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Card Header matching Image 1 */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="!text-lg !font-bold !leading-tight text-slate-900">Filters</h2>
              {activeCount > 0 && (
                <span className="rounded-full bg-[#ea580c] px-2 py-0.5 text-[11px] font-bold text-white">
                  {activeCount} active
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {totalResults} {totalResults === 1 ? "result" : "results"}
            </p>
          </div>
          <button
            type="button"
            onClick={clearAllFilters}
            disabled={activeCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear All
          </button>
        </div>

        {filterBody}

        {/* Bottom CTA Button matching Image 1 */}
        <div className="shrink-0 p-4 border-t border-slate-100 bg-white">
          <button
            type="button"
            onClick={handleBottomAction}
            className="w-full flex items-center justify-center gap-2 py-3 bg-[#ea580c] hover:bg-[#d94e07] text-white font-bold text-sm rounded-xl shadow-sm transition-colors"
          >
            <Search className="h-4 w-4" />
            {showButtonLabel}
          </button>
        </div>
      </div>
    </aside>
  );
}
