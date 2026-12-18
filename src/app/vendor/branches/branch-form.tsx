"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Store,
  MapPin,
  Search,
  X,
  Phone,
  MessageCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  Target,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { createBranch, updateBranch } from "./actions";
import { BranchLocationMap, type CoordinatePrecision } from "./branch-map";
import {
  AUSTRALIAN_STATES,
  CITIES_BY_STATE,
  dedupeServiceSuburbs,
  findNearbySuburbs,
  isPostcodeValidForState,
  isValidAustralianPostcode,
  normalizeAustralianState,
  resolveSuburbEntry,
  searchAustralianSuburbs,
  type AustralianStateCode,
  type AustralianSuburbEntry,
} from "@/lib/locations/australia";

export type BranchData = {
  id: string;
  name: string;
  city: string;
  state: string;
  suburb?: string | null;
  postcode?: string | null;
  address: string;
  phone?: string | null;
  whatsapp?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  serviceSuburbs?: string[] | null;
};

type GeocodeSuggestion = {
  label: string;
  suburb?: string;
  city?: string;
  state?: AustralianStateCode | null;
  postcode?: string;
  lat?: number;
  lng?: number;
  precision?: CoordinatePrecision;
};

function isValidAustralianLatLng(lat: unknown, lng: unknown): boolean {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  return (
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -44 &&
    latNum <= -10 &&
    lngNum >= 112.5 &&
    lngNum <= 154.5
  );
}

function mapPhotonFeatureToSuggestion(f: any): GeocodeSuggestion | null {
  const p = f?.properties ?? {};
  const coords = Array.isArray(f?.geometry?.coordinates) ? f.geometry.coordinates : null;
  // Photon GeoJSON uses [longitude, latitude] — convert strictly to { lat, lng }
  const lng = coords ? Number(coords[0]) : undefined;
  const lat = coords ? Number(coords[1]) : undefined;
  if (!isValidAustralianLatLng(lat, lng)) return null;

  const streetPart = [p.housenumber, p.street].filter(Boolean).join(" ");
  const suburbPart = p.locality || p.district || p.suburb || p.city || p.name;
  const st = normalizeAustralianState(p.state);
  const parts = [
    streetPart || p.name,
    suburbPart,
    [st, p.postcode].filter(Boolean).join(" "),
  ].filter(Boolean);
  const label = Array.from(new Set(parts)).join(", ");
  if (label.length < 4) return null;

  const precision: CoordinatePrecision =
    p.precision === "exact" || Boolean(p.housenumber || p.street)
      ? "exact"
      : "approximate";

  return {
    label,
    suburb: suburbPart,
    city: p.city || undefined,
    state: st,
    postcode: p.postcode && isValidAustralianPostcode(p.postcode) ? p.postcode : undefined,
    lat,
    lng,
    precision,
  };
}

export function BranchForm({
  organizationId,
  branch,
  onSuccess,
  showHeader = false,
  disabledReason = null,
}: {
  organizationId: string;
  branch?: BranchData;
  onSuccess?: () => void;
  showHeader?: boolean;
  disabledReason?: string | null;
}) {
  const isCreationBlocked = !branch && Boolean(disabledReason);
  const router = useRouter();
  const actionToUse = branch ? updateBranch : createBranch;
  const submitInFlightRef = useRef(false);
  const [state, formAction, isPending] = useActionState<any, FormData>(actionToUse, {
    error: null,
    success: false,
  });

  const initialStateCode: AustralianStateCode =
    normalizeAustralianState(branch?.state) ?? "NSW";
  const initialSuburb = branch?.suburb || "";
  const initialPostcode = branch?.postcode || "";
  const initialServiceSuburbs = dedupeServiceSuburbs(
    branch?.serviceSuburbs && branch.serviceSuburbs.length > 0
      ? branch.serviceSuburbs
      : initialSuburb
        ? [initialSuburb]
        : [],
  );

  const [branchName, setBranchName] = useState(branch?.name ?? "");
  const [selectedState, setSelectedState] = useState<AustralianStateCode>(initialStateCode);
  const [city, setCity] = useState(branch?.city ?? CITIES_BY_STATE[initialStateCode][0] ?? "");
  const [suburb, setSuburb] = useState(initialSuburb);
  const [suburbInput, setSuburbInput] = useState(
    initialSuburb
      ? `${initialSuburb}, ${initialStateCode}${initialPostcode ? ` ${initialPostcode}` : ""}`
      : "",
  );
  const [postcode, setPostcode] = useState(initialPostcode);
  const [address, setAddress] = useState(branch?.address ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const [whatsapp, setWhatsapp] = useState(branch?.whatsapp ?? "");
  const [latitude, setLatitude] = useState<number | null>(branch?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(branch?.longitude ?? null);
  const [coordinatePrecision, setCoordinatePrecision] = useState<CoordinatePrecision>(
    isValidAustralianLatLng(branch?.latitude, branch?.longitude)
      ? "exact"
      : initialSuburb
        ? "approximate"
        : "none",
  );
  const [confirmedAddress, setConfirmedAddress] = useState<string>(branch?.address ?? "");
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const [serviceSuburbs, setServiceSuburbs] = useState<string[]>(initialServiceSuburbs);

  // Suburb autocomplete state
  const [suburbOpen, setSuburbOpen] = useState(false);
  const [suburbRemote, setSuburbRemote] = useState<GeocodeSuggestion[]>([]);
  const [suburbLoading, setSuburbLoading] = useState(false);
  const suburbBoxRef = useRef<HTMLDivElement>(null);

  // Address autocomplete state
  const [addressOpen, setAddressOpen] = useState(false);
  const [addressSuggestions, setAddressSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [addressLoading, setAddressLoading] = useState(false);
  const addressBoxRef = useRef<HTMLDivElement>(null);

  // Service-area multi-suburb selector state
  const [serviceQuery, setServiceQuery] = useState("");
  const [serviceOpen, setServiceOpen] = useState(false);
  const [serviceRemote, setServiceRemote] = useState<GeocodeSuggestion[]>([]);
  const serviceBoxRef = useRef<HTMLDivElement>(null);

  const [clientError, setClientError] = useState<string | null>(null);

  useEffect(() => {
    if (!isPending) {
      submitInFlightRef.current = false;
    }
  }, [isPending]);

  useEffect(() => {
    if (state?.success) {
      startTransition(() => {
        router.refresh();
      });
      if (onSuccess) {
        onSuccess();
      }
    }
  }, [state, onSuccess, router]);

  // Reset form after successful creation (when not editing an existing branch)
  useEffect(() => {
    if (state?.success && !branch) {
      const id = setTimeout(() => {
        setBranchName("");
        setSuburb("");
        setSuburbInput("");
        setPostcode("");
        setAddress("");
        setPhone("");
        setWhatsapp("");
        setLatitude(null);
        setLongitude(null);
        setServiceSuburbs([]);
        setClientError(null);
      }, 0);
      return () => clearTimeout(id);
    }
  }, [state?.success, branch]);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (suburbBoxRef.current && !suburbBoxRef.current.contains(target)) {
        setSuburbOpen(false);
      }
      if (addressBoxRef.current && !addressBoxRef.current.contains(target)) {
        setAddressOpen(false);
      }
      if (serviceBoxRef.current && !serviceBoxRef.current.contains(target)) {
        setServiceOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Local official suburb matches for primary suburb picker
  const localSuburbMatches = useMemo(() => {
    const cleanQuery = suburbInput.split(",")[0]?.trim() ?? "";
    return searchAustralianSuburbs(cleanQuery, { state: selectedState, limit: 8 });
  }, [suburbInput, selectedState]);

  // Geocode fallback for primary suburb search (when user types a suburb not in local list)
  useEffect(() => {
    const cleanQuery = suburbInput.split(",")[0]?.trim() ?? "";
    if (!suburbOpen || cleanQuery.length < 3 || localSuburbMatches.length >= 4) {
      const clearId = setTimeout(() => setSuburbRemote([]), 0);
      return () => clearTimeout(clearId);
    }

    const timer = setTimeout(async () => {
      setSuburbLoading(true);
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(`${cleanQuery} ${selectedState} Australia`)}&limit=5`,
        );
        if (!res.ok) return;
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        const mapped: GeocodeSuggestion[] = [];
        for (const f of features) {
          const p = f?.properties ?? {};
          const name = p.locality || p.district || p.name || p.city;
          const st = normalizeAustralianState(p.state);
          if (!name) continue;
          if (st && st !== selectedState) continue;
          const coords = Array.isArray(f?.geometry?.coordinates) ? f.geometry.coordinates : null;
          mapped.push({
            label: `${name}, ${st || selectedState}${p.postcode ? ` ${p.postcode}` : ""}`,
            suburb: name,
            city: p.city || city,
            state: st || selectedState,
            postcode: p.postcode && isValidAustralianPostcode(p.postcode) ? p.postcode : undefined,
            lng: coords ? Number(coords[0]) : undefined,
            lat: coords ? Number(coords[1]) : undefined,
          });
        }
        setSuburbRemote(mapped);
      } catch {
        setSuburbRemote([]);
      } finally {
        setSuburbLoading(false);
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [suburbInput, suburbOpen, selectedState, localSuburbMatches.length, city]);

  // Re-geocode saved branch physical address when editing an existing branch without stored lat/lng
  useEffect(() => {
    if (!branch?.address || isValidAustralianLatLng(branch.latitude, branch.longitude)) {
      return;
    }
    const trimmedAddr = branch.address.trim();
    if (trimmedAddr.length < 5) return;

    const controller = new AbortController();
    const stateHint = normalizeAustralianState(branch.state) ?? "";
    const query = trimmedAddr.toLowerCase().includes("australia")
      ? trimmedAddr
      : `${trimmedAddr}${stateHint && !trimmedAddr.toUpperCase().includes(stateHint) ? ` ${stateHint}` : ""} Australia`;

    const timer = setTimeout(async () => {
      setAddressLoading(true);
      setGeocodeError(null);
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(query)}&limit=3`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          setGeocodeError("Could not verify saved address location on map.");
          return;
        }
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        const mapped = features
          .map(mapPhotonFeatureToSuggestion)
          .filter((item: GeocodeSuggestion | null): item is GeocodeSuggestion => Boolean(item));
        const best = mapped.find((m: GeocodeSuggestion) => m.precision === "exact") ?? mapped[0];
        if (best && typeof best.lat === "number" && typeof best.lng === "number") {
          setLatitude(best.lat);
          setLongitude(best.lng);
          setCoordinatePrecision(best.precision ?? "approximate");
          setConfirmedAddress(trimmedAddr);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setGeocodeError("Geocoding service unavailable — showing approximate area.");
        }
      } finally {
        setAddressLoading(false);
      }
    }, 100);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [branch?.id, branch?.address, branch?.state, branch?.latitude, branch?.longitude]);

  // Geocode suggestions for physical street address
  useEffect(() => {
    const q = address.trim();
    if (!addressOpen || q.length < 5) {
      const clearId = setTimeout(() => setAddressSuggestions([]), 0);
      return () => clearTimeout(clearId);
    }

    const controller = new AbortController();
    const hasStateInQuery = q.toUpperCase().includes(selectedState);
    const hasAustraliaInQuery = q.toLowerCase().includes("australia");
    const fullQuery = `${q}${hasStateInQuery ? "" : ` ${selectedState}`}${hasAustraliaInQuery ? "" : " Australia"}`;

    const timer = setTimeout(async () => {
      setAddressLoading(true);
      setGeocodeError(null);
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(fullQuery)}&limit=5`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          setAddressSuggestions([]);
          setGeocodeError("Address autocomplete temporarily unavailable.");
          return;
        }
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        const mapped: GeocodeSuggestion[] = features
          .map(mapPhotonFeatureToSuggestion)
          .filter((item: GeocodeSuggestion | null): item is GeocodeSuggestion => Boolean(item));
        setAddressSuggestions(mapped);
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setAddressSuggestions([]);
          setGeocodeError("Address autocomplete unavailable — check connection.");
        }
      } finally {
        setAddressLoading(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [address, addressOpen, selectedState]);

  // Service-area suburb candidates (nearby suggestions when query empty, search when typing)
  const serviceSuburbOptions = useMemo(() => {
    const selectedSet = new Set(serviceSuburbs.map((s) => s.toLowerCase()));
    let pool: AustralianSuburbEntry[];
    if (serviceQuery.trim().length > 0) {
      pool = searchAustralianSuburbs(serviceQuery, { state: selectedState, limit: 12 });
    } else if (suburb) {
      const nearby = findNearbySuburbs(suburb, selectedState, 10);
      pool = nearby.length > 0 ? nearby : searchAustralianSuburbs("", { state: selectedState, limit: 10 });
    } else {
      pool = searchAustralianSuburbs("", { state: selectedState, limit: 10 });
    }
    return pool.filter((entry) => !selectedSet.has(entry.suburb.toLowerCase()));
  }, [serviceQuery, selectedState, suburb, serviceSuburbs]);

  // Remote geocode fallback for service-area suburb search
  useEffect(() => {
    const q = serviceQuery.trim();
    if (!serviceOpen || q.length < 3 || serviceSuburbOptions.length >= 4) {
      const clearId = setTimeout(() => setServiceRemote([]), 0);
      return () => clearTimeout(clearId);
    }

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(`${q} ${selectedState} Australia`)}&limit=5`,
        );
        if (!res.ok) return;
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        const selectedSet = new Set(serviceSuburbs.map((s) => s.toLowerCase()));
        const mapped: GeocodeSuggestion[] = [];
        for (const f of features) {
          const p = f?.properties ?? {};
          const name = p.locality || p.district || p.name;
          const st = normalizeAustralianState(p.state);
          if (!name || selectedSet.has(String(name).toLowerCase())) continue;
          if (st && st !== selectedState) continue;
          mapped.push({
            label: `${name}, ${st || selectedState}${p.postcode ? ` ${p.postcode}` : ""}`,
            suburb: name,
            state: st || selectedState,
            postcode: p.postcode,
          });
        }
        setServiceRemote(mapped);
      } catch {
        setServiceRemote([]);
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [serviceQuery, serviceOpen, selectedState, serviceSuburbOptions.length, serviceSuburbs]);

  const stateCities = useMemo(() => {
    const list = [...CITIES_BY_STATE[selectedState]];
    if (city && !list.includes(city)) {
      list.unshift(city);
    }
    return list;
  }, [selectedState, city]);

  const handleStateChange = (nextState: AustralianStateCode) => {
    setSelectedState(nextState);
    const defaultCity = CITIES_BY_STATE[nextState][0] ?? "";
    setCity(defaultCity);
    // Clear suburb/postcode if no longer consistent with state
    if (postcode && !isPostcodeValidForState(postcode, nextState)) {
      setPostcode("");
      setSuburb("");
      setSuburbInput("");
      setLatitude(null);
      setLongitude(null);
    }
  };

  const handleSelectPrimarySuburb = (entry: {
    suburb: string;
    city?: string;
    state?: AustralianStateCode | null;
    postcode?: string;
    lat?: number;
    lng?: number;
  }) => {
    const st = entry.state ?? selectedState;
    setSuburb(entry.suburb);
    setSelectedState(st);
    if (entry.city) setCity(entry.city);
    if (entry.postcode) setPostcode(entry.postcode);
    if (typeof entry.lat === "number" && typeof entry.lng === "number") {
      setLatitude(entry.lat);
      setLongitude(entry.lng);
      setCoordinatePrecision("approximate");
    } else {
      const known = resolveSuburbEntry(entry.suburb, st);
      if (known) {
        setLatitude(known.lat);
        setLongitude(known.lng);
        setCoordinatePrecision("approximate");
        if (!entry.postcode) setPostcode(known.postcode);
      }
    }
    const pc = entry.postcode || postcode;
    setSuburbInput(`${entry.suburb}, ${st}${pc ? ` ${pc}` : ""}`);
    setSuburbOpen(false);
    setClientError(null);

    // Ensure the primary suburb is also included in service suburbs by default
    setServiceSuburbs((prev) => dedupeServiceSuburbs([entry.suburb, ...prev]));
  };

  const addServiceSuburb = (name: string) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    setServiceSuburbs((prev) => dedupeServiceSuburbs([...prev, cleaned]));
    setServiceQuery("");
    setClientError(null);
  };

  const removeServiceSuburb = (name: string) => {
    setServiceSuburbs((prev) =>
      prev.filter((s) => s.toLowerCase() !== name.toLowerCase()),
    );
  };

  const postcodeError =
    postcode.length > 0 && !isValidAustralianPostcode(postcode)
      ? "Enter a valid 4-digit Australian postcode"
      : postcode.length === 4 && !isPostcodeValidForState(postcode, selectedState)
        ? `Postcode ${postcode} does not match ${selectedState}`
        : null;

  const summaryLocation = [
    suburb || city,
    [selectedState, postcode].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    if (isCreationBlocked) {
      e.preventDefault();
      setClientError(disabledReason || "Adding a branch is currently unavailable.");
      return;
    }
    if (submitInFlightRef.current || isPending) {
      e.preventDefault();
      return;
    }

    setClientError(null);
    const effectiveSuburb = suburb.trim() || suburbInput.split(",")[0]?.trim() || "";
    if (!branchName.trim()) {
      e.preventDefault();
      setClientError("Branch name is required.");
      return;
    }
    if (!effectiveSuburb) {
      e.preventDefault();
      setClientError("Please select a branch suburb.");
      return;
    }
    if (!isValidAustralianPostcode(postcode)) {
      e.preventDefault();
      setClientError("Please enter a valid 4-digit Australian postcode.");
      return;
    }
    if (!isPostcodeValidForState(postcode, selectedState)) {
      e.preventDefault();
      setClientError(`Postcode ${postcode} is not valid for ${selectedState}.`);
      return;
    }
    if (address.trim().length < 6) {
      e.preventDefault();
      setClientError("Please enter the full physical street address.");
      return;
    }
    if (serviceSuburbs.length === 0) {
      // Auto-include primary suburb if vendor cleared all chips
      setServiceSuburbs([effectiveSuburb]);
    }

    submitInFlightRef.current = true;
  };

  const effectiveServiceSuburbsForSubmit =
    serviceSuburbs.length > 0
      ? serviceSuburbs
      : suburb.trim()
        ? [suburb.trim()]
        : [];

  return (
    <form action={formAction} onSubmit={handleFormSubmit} className="space-y-6">
      <input type="hidden" name="organizationId" value={organizationId} />
      {branch && <input type="hidden" name="id" value={branch.id} />}
      <input type="hidden" name="suburb" value={suburb || suburbInput.split(",")[0]?.trim() || ""} />
      <input type="hidden" name="latitude" value={latitude ?? ""} />
      <input type="hidden" name="longitude" value={longitude ?? ""} />
      <input
        type="hidden"
        name="serviceSuburbs"
        value={JSON.stringify(effectiveServiceSuburbsForSubmit)}
      />

      {showHeader && (
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-50 border border-orange-100 text-[#ea580c]">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h2 className="!text-xl !font-bold !leading-tight text-slate-900">
              {branch ? "Edit Branch" : "Add New Branch"}
            </h2>
            <p className="text-sm text-slate-500">
              {branch
                ? "Update your branch details and service area"
                : "Set up your branch details and suburbs you service"}
            </p>
          </div>
        </div>
      )}

      {(state?.error || clientError) && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 flex items-center gap-2.5"
        >
          <AlertCircle className="h-4.5 w-4.5 shrink-0" />
          <span>{clientError || state?.error}</span>
        </div>
      )}

      {state?.success && !branch && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600" />
          <span>Branch saved successfully. Your vehicles can now be assigned to this branch and service area.</span>
        </div>
      )}

      {/* Two-Column Responsive Layout matching Reference Image 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Branch Details + Service Area */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">
          {/* Card 1: Branch Details */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-visible">
            <div className="flex items-center gap-2.5 px-6 py-4 border-b border-slate-100">
              <Store className="h-4.5 w-4.5 text-slate-700" />
              <h3 className="!text-base !font-bold !leading-snug text-slate-900">Branch Details</h3>
            </div>

            <div className="p-6 space-y-5">
              {/* Row 1: Branch Name + State */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label htmlFor={`branch-name-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    Branch name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id={`branch-name-${branch?.id ?? "new"}`}
                    name="name"
                    type="text"
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="e.g. Saint Marys Branch"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor={`branch-state-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    State <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id={`branch-state-${branch?.id ?? "new"}`}
                      name="state"
                      required
                      value={selectedState}
                      onChange={(e) => handleStateChange(e.target.value as AustralianStateCode)}
                      className="w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                    >
                      {AUSTRALIAN_STATES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.code} — {st.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  </div>
                </div>
              </div>

              {/* Row 2: City / Region + Suburb Autocomplete */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label htmlFor={`branch-city-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    City / Region <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id={`branch-city-${branch?.id ?? "new"}`}
                      name="city"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                    >
                      {stateCities.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  </div>
                  <p className="text-xs text-slate-500">
                    Main city (e.g. Sydney, Newcastle, Wollongong)
                  </p>
                </div>

                <div ref={suburbBoxRef} className="space-y-1.5 relative">
                  <label htmlFor={`branch-suburb-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    Suburb <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id={`branch-suburb-${branch?.id ?? "new"}`}
                      type="text"
                      required
                      autoComplete="off"
                      value={suburbInput}
                      onFocus={() => setSuburbOpen(true)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSuburbInput(val);
                        setSuburb(val.split(",")[0]?.trim() ?? "");
                        setSuburbOpen(true);
                      }}
                      placeholder="Search suburb (e.g. Saint Marys)"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                    />
                    {suburbLoading ? (
                      <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-slate-400" />
                    ) : suburbInput ? (
                      <button
                        type="button"
                        aria-label="Clear suburb"
                        onClick={() => {
                          setSuburb("");
                          setSuburbInput("");
                          setSuburbOpen(true);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-500">
                    Start typing and select from the official suburb list
                  </p>

                  {suburbOpen && (localSuburbMatches.length > 0 || suburbRemote.length > 0) && (
                    <ul
                      role="listbox"
                      aria-label="Suburb suggestions"
                      className="absolute left-0 right-0 top-[calc(100%-16px)] z-40 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl"
                    >
                      {localSuburbMatches.map((entry) => (
                        <li key={`${entry.suburb}-${entry.state}-${entry.postcode}`}>
                          <button
                            type="button"
                            onClick={() => handleSelectPrimarySuburb(entry)}
                            className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-orange-50 transition-colors"
                          >
                            <span className="font-medium text-slate-900">
                              {entry.suburb}
                            </span>
                            <span className="text-xs text-slate-500">
                              {entry.city}, {entry.state} {entry.postcode}
                            </span>
                          </button>
                        </li>
                      ))}
                      {suburbRemote.map((item, idx) => (
                        <li key={`remote-${idx}-${item.label}`}>
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectPrimarySuburb({
                                suburb: item.suburb || item.label,
                                city: item.city,
                                state: item.state,
                                postcode: item.postcode,
                                lat: item.lat,
                                lng: item.lng,
                              })
                            }
                            className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-orange-50 transition-colors"
                          >
                            <span className="font-medium text-slate-900">{item.suburb}</span>
                            <span className="text-xs text-slate-500">{item.label}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Row 3: Postcode + Physical Address */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5">
                <div className="sm:col-span-4 space-y-1.5">
                  <label htmlFor={`branch-postcode-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    Postcode <span className="text-red-500">*</span>
                  </label>
                  <input
                    id={`branch-postcode-${branch?.id ?? "new"}`}
                    name="postcode"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={postcode}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                      setPostcode(digits);
                    }}
                    placeholder="e.g. 2760"
                    aria-invalid={Boolean(postcodeError)}
                    className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-all ${
                      postcodeError
                        ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                        : "border-slate-200 focus:border-[#ea580c] focus:ring-[#ea580c]/20"
                    }`}
                  />
                  {postcodeError ? (
                    <p className="text-xs font-medium text-red-600">{postcodeError}</p>
                  ) : (
                    <p className="text-xs text-slate-500">Australian postcode (4 digits)</p>
                  )}
                </div>

                <div ref={addressBoxRef} className="sm:col-span-8 space-y-1.5 relative">
                  <label htmlFor={`branch-address-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    Address <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id={`branch-address-${branch?.id ?? "new"}`}
                      name="address"
                      type="text"
                      required
                      value={address}
                      onFocus={() => setAddressOpen(true)}
                      onChange={(e) => {
                        setAddress(e.target.value);
                        setAddressOpen(true);
                      }}
                      placeholder="e.g. 38 Australia Street, Saint Marys NSW 2760"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                    />
                    {addressLoading && (
                      <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-slate-400" />
                    )}
                  </div>
                  {addressOpen && addressSuggestions.length > 0 && (
                    <ul className="absolute left-0 right-0 top-full mt-1 z-40 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl">
                      {addressSuggestions.map((item, idx) => (
                        <li key={`addr-${idx}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setAddress(item.label);
                              setConfirmedAddress(item.label);
                              setGeocodeError(null);
                              if (isValidAustralianLatLng(item.lat, item.lng)) {
                                setLatitude(item.lat!);
                                setLongitude(item.lng!);
                                setCoordinatePrecision(item.precision ?? "approximate");
                              }
                              if (item.state) {
                                setSelectedState(item.state);
                              }
                              if (item.postcode && isPostcodeValidForState(item.postcode, item.state ?? selectedState) && !postcode) {
                                setPostcode(item.postcode);
                              }
                              setAddressOpen(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-sm text-slate-800 hover:bg-orange-50"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <MapPin className="h-3.5 w-3.5 text-[#ea580c] shrink-0" />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                item.precision === "exact"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {item.precision === "exact" ? "Exact" : "Approx."}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Row 4: Phone + WhatsApp (optional, retains existing validation) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label htmlFor={`branch-phone-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    Phone
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id={`branch-phone-${branch?.id ?? "new"}`}
                      name="phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 0452653745"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor={`branch-whatsapp-${branch?.id ?? "new"}`} className="block text-sm font-semibold text-slate-800">
                    WhatsApp
                  </label>
                  <div className="relative">
                    <MessageCircle className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id={`branch-whatsapp-${branch?.id ?? "new"}`}
                      name="whatsapp"
                      type="tel"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="e.g. +61434930437"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20 transition-all"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Service Area */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-visible">
            <div className="flex items-center gap-2.5 px-6 py-4 border-b border-slate-100">
              <MapPin className="h-4.5 w-4.5 text-slate-700" />
              <h3 className="!text-base !font-bold !leading-snug text-slate-900">Service Area</h3>
            </div>

            <div className="p-6 space-y-5">
              <div ref={serviceBoxRef} className="space-y-2 relative">
                <label
                  htmlFor={`branch-service-suburbs-${branch?.id ?? "new"}`}
                  className="block text-sm font-semibold text-slate-800"
                >
                  Suburbs you service from this branch <span className="text-red-500">*</span>
                </label>

                {/* Chip Container + Search Input */}
                <div
                  onClick={() => setServiceOpen(true)}
                  className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 flex flex-wrap items-center gap-2 focus-within:border-[#ea580c] focus-within:ring-2 focus-within:ring-[#ea580c]/20 transition-all cursor-text"
                >
                  {serviceSuburbs.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
                    >
                      {item}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeServiceSuburb(item);
                        }}
                        aria-label={`Remove ${item} from service area`}
                        className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}

                  <input
                    id={`branch-service-suburbs-${branch?.id ?? "new"}`}
                    type="text"
                    value={serviceQuery}
                    onFocus={() => setServiceOpen(true)}
                    onChange={(e) => {
                      setServiceQuery(e.target.value);
                      setServiceOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (serviceSuburbOptions.length > 0) {
                          addServiceSuburb(serviceSuburbOptions[0].suburb);
                        } else if (serviceQuery.trim().length >= 2) {
                          addServiceSuburb(serviceQuery.trim());
                        }
                      }
                    }}
                    placeholder={
                      serviceSuburbs.length === 0
                        ? "Search and add suburbs (e.g. Saint Marys, St Clair)..."
                        : "Add another suburb..."
                    }
                    className="flex-1 min-w-[140px] bg-transparent px-1.5 py-0.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none !outline-none"
                  />
                  <ChevronDown className="h-4 w-4 text-slate-400 shrink-0 mr-1" />
                </div>

                {/* Dropdown Suggestions */}
                {serviceOpen && (serviceSuburbOptions.length > 0 || serviceRemote.length > 0) && (
                  <div className="absolute left-0 right-0 top-[calc(100%-18px)] z-40 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl">
                    <div className="px-3.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {serviceQuery.trim()
                        ? `Matching suburbs in ${selectedState}`
                        : suburb
                          ? `Nearby suburbs around ${suburb}`
                          : `Popular suburbs in ${selectedState}`}
                    </div>
                    {serviceSuburbOptions.map((entry) => (
                      <button
                        key={`svc-${entry.suburb}-${entry.postcode}`}
                        type="button"
                        onClick={() => addServiceSuburb(entry.suburb)}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-orange-50 transition-colors"
                      >
                        <span className="font-medium text-slate-900">{entry.suburb}</span>
                        <span className="text-xs text-slate-500">
                          {entry.state} {entry.postcode}
                        </span>
                      </button>
                    ))}
                    {serviceRemote.map((item, idx) => (
                      <button
                        key={`svc-remote-${idx}-${item.label}`}
                        type="button"
                        onClick={() => addServiceSuburb(item.suburb || item.label)}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-orange-50 transition-colors"
                      >
                        <span className="font-medium text-slate-900">{item.suburb}</span>
                        <span className="text-xs text-slate-500">{item.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                <p className="text-xs text-slate-500">
                  Add multiple suburbs to ensure your vehicles appear in all relevant areas (e.g. Penrith, Mount Druitt, Blacktown).
                </p>
              </div>

              {/* How this helps callout (Image 2) */}
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4 flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
                  <Target className="h-4.5 w-4.5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-indigo-950">How this helps</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-indigo-900/80">
                    Customers searching in any of the selected suburbs will see your vehicles, even if they are based at this branch.
                  </p>
                </div>
              </div>

              {/* Submit / Cancel Buttons */}
              {isCreationBlocked && disabledReason && (
                <div
                  role="alert"
                  data-testid="branch-creation-blocked-notice"
                  className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>{disabledReason}</span>
                </div>
              )}
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={isPending || isCreationBlocked}
                  title={isCreationBlocked ? (disabledReason ?? undefined) : undefined}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#ea580c] hover:bg-[#d94e07] px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  {isPending
                    ? branch
                      ? "Saving..."
                      : "Creating..."
                    : branch
                      ? "Update Branch"
                      : "Save Branch"}
                </button>
                {onSuccess && (
                  <button
                    type="button"
                    onClick={onSuccess}
                    disabled={isPending}
                    className="rounded-xl border border-slate-200 bg-white px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors w-full sm:w-auto disabled:opacity-50"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Branch Location Map + Branch Summary + Tips */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-5">
          {/* Interactive Branch Location Map */}
          <BranchLocationMap
            suburb={suburb}
            city={city}
            state={selectedState}
            postcode={postcode}
            address={confirmedAddress || address}
            latitude={latitude}
            longitude={longitude}
            coordinatePrecision={coordinatePrecision}
            isGeocoding={addressLoading}
            geocodeError={geocodeError}
            serviceSuburbs={serviceSuburbs}
          />

          {/* Branch Summary Card */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-100">
              <Store className="h-4.5 w-4.5 text-slate-700" />
              <h3 className="!text-base !font-bold !leading-snug text-slate-900">Branch Summary</h3>
            </div>
            <dl className="p-5 space-y-3.5 text-sm">
              <div className="flex items-start justify-between gap-4">
                <dt className="font-semibold text-slate-600 shrink-0">Location</dt>
                <dd className="text-right font-medium text-slate-900">
                  {summaryLocation || "Not set yet"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="font-semibold text-slate-600 shrink-0">Service area</dt>
                <dd className="font-medium text-slate-900">
                  {effectiveServiceSuburbsForSubmit.length}{" "}
                  {effectiveServiceSuburbsForSubmit.length === 1 ? "suburb" : "suburbs"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
                <dt className="font-semibold text-slate-600 shrink-0">Vehicle visibility</dt>
                <dd>
                  {effectiveServiceSuburbsForSubmit.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      Shown in all selected suburbs
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-semibold text-amber-700">
                      Add suburbs to expand visibility
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          {/* Tips for better visibility */}
          <section className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-5 space-y-3">
            <div className="flex items-center gap-2 text-slate-900">
              <Info className="h-4.5 w-4.5 text-sky-600 shrink-0" />
              <h3 className="!text-sm !font-bold !leading-snug">Tips for better visibility</h3>
            </div>
            <ul className="space-y-2 text-xs text-slate-700">
              {[
                "Select the correct suburb and postcode.",
                "Add all suburbs you service (e.g. St Clair, Erskine Park, etc.).",
                "Use a physical address for accurate map location.",
                "Vehicles will appear in search results for all selected suburbs.",
              ].map((tip) => (
                <li key={tip} className="flex items-start gap-2">
                  <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </form>
  );
}
