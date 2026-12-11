"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, useMemo, useRef, useEffect } from "react";
import { MapPin, Plus, Minus, Crosshair, Loader2, AlertCircle } from "lucide-react";
import {
  AUSTRALIAN_STATES,
  normalizeAustralianState,
  resolveSuburbEntry,
} from "@/lib/locations/australia";

export type CoordinatePrecision = "exact" | "approximate" | "none";

interface BranchLocationMapProps {
  suburb: string;
  city: string;
  state: string;
  postcode: string;
  address?: string;
  latitude: number | null;
  longitude: number | null;
  coordinatePrecision?: CoordinatePrecision;
  isGeocoding?: boolean;
  geocodeError?: string | null;
  serviceSuburbs: string[];
}

const MIN_ZOOM = 10;
const MAX_ZOOM = 17;

function isValidAustralianLatLng(lat: number | null, lng: number | null): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -44 &&
    lat <= -10 &&
    lng >= 112.5 &&
    lng <= 154.5
  );
}

export function latLngToTile(lat: number, lng: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const xFloat = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return {
    x: Math.floor(xFloat),
    y: Math.floor(yFloat),
    offsetX: (xFloat - Math.floor(xFloat)) * 256,
    offsetY: (yFloat - Math.floor(yFloat)) * 256,
  };
}

export function BranchLocationMap({
  suburb,
  city,
  state,
  postcode,
  address,
  latitude,
  longitude,
  coordinatePrecision = "none",
  isGeocoding = false,
  geocodeError = null,
  serviceSuburbs,
}: BranchLocationMapProps) {
  const [zoom, setZoom] = useState(coordinatePrecision === "exact" ? 15 : 12);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const [isDragging, setIsDragging] = useState(false);

  const resolvedLocation = useMemo<{
    lat: number;
    lng: number;
    precision: CoordinatePrecision;
  }>(() => {
    if (isValidAustralianLatLng(latitude, longitude)) {
      return {
        lat: latitude!,
        lng: longitude!,
        precision: coordinatePrecision === "exact" ? "exact" : "approximate",
      };
    }
    const known = resolveSuburbEntry(suburb || city, state);
    if (known) {
      return { lat: known.lat, lng: known.lng, precision: "approximate" };
    }
    const stateCode = normalizeAustralianState(state);
    const stateInfo = AUSTRALIAN_STATES.find((s) => s.code === stateCode);
    if (stateInfo?.defaultCenter) {
      return {
        lat: stateInfo.defaultCenter.lat,
        lng: stateInfo.defaultCenter.lng,
        precision: "none",
      };
    }
    // National geographic fallback only when no state/suburb/address has been entered yet
    return { lat: -25.2744, lng: 133.7751, precision: "none" };
  }, [latitude, longitude, coordinatePrecision, suburb, city, state]);

  // Reset pan offset and switch to street-level zoom when exact coordinates resolve
  useEffect(() => {
    const id = setTimeout(() => {
      setPanOffset({ x: 0, y: 0 });
      setTilesFailed(false);
      if (resolvedLocation.precision === "exact") {
        setZoom((z) => (z < 15 ? 15 : z));
      }
    }, 0);
    return () => clearTimeout(id);
  }, [resolvedLocation.lat, resolvedLocation.lng, resolvedLocation.precision]);

  const tileGrid = useMemo(() => {
    const center = latLngToTile(resolvedLocation.lat, resolvedLocation.lng, zoom);
    const tiles: Array<{ key: string; url: string; dx: number; dy: number }> = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = center.x + dx;
        const ty = center.y + dy;
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`,
          dx,
          dy,
        });
      }
    }
    return { center, tiles };
  }, [resolvedLocation.lat, resolvedLocation.lng, zoom]);

  // Plot up to 4 surrounding service-area suburb labels around the service circle
  const surroundingLabels = useMemo(() => {
    const primaryLower = (suburb || "").trim().toLowerCase();
    const others = serviceSuburbs
      .filter((s) => s.trim().toLowerCase() !== primaryLower)
      .slice(0, 4);

    const fallbackPositions = [
      { top: "14%", left: "48%" },
      { top: "54%", left: "16%" },
      { top: "54%", left: "80%" },
      { top: "82%", left: "50%" },
    ];

    return others.map((name, idx) => ({
      name,
      pos: fallbackPositions[idx % fallbackPositions.length],
    }));
  }, [serviceSuburbs, suburb]);

  const displayLabel = suburb || city || "Branch Location";
  const ringScale = Math.max(0.75, Math.min(1.25, (zoom - 10) * 0.12 + 0.65));
  const isPanned = Math.abs(panOffset.x) > 2 || Math.abs(panOffset.y) > 2;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: panOffset.x,
      origY: panOffset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    // Clamp pan to ±240px so the 5x5 tile grid always covers the viewport seamlessly
    setPanOffset({
      x: Math.max(-240, Math.min(240, dragRef.current.origX + dx)),
      y: Math.max(-240, Math.min(240, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    setIsDragging(false);
  };

  return (
    <div
      className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
      data-testid="branch-location-map"
      data-lat={resolvedLocation.lat.toFixed(5)}
      data-lng={resolvedLocation.lng.toFixed(5)}
      data-precision={resolvedLocation.precision}
      data-zoom={zoom}
    >
      <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="h-4.5 w-4.5 text-slate-700 shrink-0" />
          <h3 className="!text-base !font-bold !leading-snug text-slate-900 truncate">
            Branch Location
          </h3>
        </div>
        <span
          data-testid="map-precision-badge"
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
            resolvedLocation.precision === "exact"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : resolvedLocation.precision === "approximate"
                ? "bg-amber-50 text-amber-800 border-amber-200"
                : "bg-slate-50 text-slate-600 border-slate-200"
          }`}
        >
          {resolvedLocation.precision === "exact"
            ? "Exact street pin"
            : resolvedLocation.precision === "approximate"
              ? "Approximate suburb"
              : postcode
                ? `${state} ${postcode}`
                : "Pin not set"}
        </span>
      </div>

      <div className="p-4">
        <div
          className={`relative h-64 w-full overflow-hidden rounded-xl border border-slate-200 bg-[#e8f0e4] select-none touch-none ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
          role="region"
          aria-label={`Map preview for ${displayLabel}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Clean vector fallback backdrop (always visible behind tiles or if offline) */}
          <svg
            viewBox="0 0 400 240"
            className="absolute inset-0 h-full w-full pointer-events-none"
            aria-hidden="true"
          >
            <rect width="400" height="240" fill="#eef4ec" />
            <path d="M0 40 Q120 75 240 50 T400 85" fill="none" stroke="#ffffff" strokeWidth="8" />
            <path d="M0 165 Q160 140 280 175 T400 155" fill="none" stroke="#fde68a" strokeWidth="6" />
            <path d="M70 0 L110 240 M250 0 L220 240 M330 0 L360 240" stroke="#ffffff" strokeWidth="5" />
            <path d="M0 110 L400 120" stroke="#ffffff" strokeWidth="4" />
            <rect x="20" y="15" width="70" height="40" rx="8" fill="#d9ead3" />
            <rect x="290" y="165" width="85" height="55" rx="8" fill="#d9ead3" />
            <rect x="260" y="20" width="90" height="35" rx="8" fill="#d9ead3" />
          </svg>

          {/* Pannable Map Layer (tiles + anchored branch pin + service circle move together) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)`,
            }}
          >
            {/* Esri World Street Map Slippy Tile Layer (5x5 grid for smooth panning, zero API key) */}
            {!tilesFailed && (
              <div
                className="absolute left-1/2 top-1/2 pointer-events-none"
                style={{
                  width: 1280,
                  height: 1280,
                  marginLeft: -(512 + tileGrid.center.offsetX),
                  marginTop: -(512 + tileGrid.center.offsetY),
                }}
              >
                {tileGrid.tiles.map((tile) => (
                  <img
                    key={tile.key}
                    src={tile.url}
                    alt=""
                    width={256}
                    height={256}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setTilesFailed(true)}
                    className="absolute block h-[256px] w-[256px] opacity-95"
                    style={{
                      left: (tile.dx + 2) * 256,
                      top: (tile.dy + 2) * 256,
                    }}
                  />
                ))}
              </div>
            )}

            {/* Service Area Coverage Circle */}
            {resolvedLocation.precision !== "none" && (
              <div
                className="pointer-events-none absolute left-1/2 top-1/2 rounded-full border-2 border-[#ea580c]/60 bg-[#fb923c]/15 transition-transform duration-200"
                style={{
                  width: 176,
                  height: 176,
                  transform: `translate(-50%, -50%) scale(${ringScale})`,
                }}
              />
            )}

            {/* Primary Branch Pin Marker + Label (anchored to exact resolved lat/lng) */}
            <div
              data-testid="branch-map-marker"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[85%] flex items-center gap-1.5 z-10"
            >
              <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-[#ea580c] text-white shadow-lg ring-4 ring-white/90">
                <MapPin className="h-4.5 w-4.5 fill-white text-[#ea580c]" />
              </div>
              <span className="rounded-md bg-white/95 px-2.5 py-1 text-xs font-bold text-slate-900 shadow-md border border-slate-200/90 whitespace-nowrap max-w-[140px] truncate">
                {displayLabel}
              </span>
            </div>
          </div>

          {/* Surrounding Service-Area Suburb Labels (visible at suburb zoom) */}
          {zoom <= 13 &&
            surroundingLabels.map((item) => (
              <div
                key={item.name}
                style={{ top: item.pos.top, left: item.pos.left }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-slate-800 shadow-sm border border-slate-200/80 whitespace-nowrap max-w-[115px] truncate"
              >
                {item.name}
              </div>
            ))}

          {/* Geocoding Loading Overlay */}
          {isGeocoding && (
            <div
              data-testid="map-loading-indicator"
              className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-md border border-slate-200"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ea580c]" />
              Locating address…
            </div>
          )}

          {/* Tile Fallback Notice */}
          {tilesFailed && (
            <div
              data-testid="map-tile-fallback-notice"
              className="absolute bottom-3 left-3 z-20 rounded-md bg-white/95 px-2 py-1 text-[11px] font-medium text-slate-600 shadow-sm border border-slate-200"
            >
              Map tiles offline — showing schematic preview
            </div>
          )}

          {/* Map Controls: Recentre + Zoom */}
          <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1.5">
            {isPanned && (
              <button
                type="button"
                onClick={() => setPanOffset({ x: 0, y: 0 })}
                aria-label="Recentre map on branch"
                title="Recentre on branch"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 shadow-md transition-colors"
              >
                <Crosshair className="h-4 w-4" />
              </button>
            )}
            <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in map"
                className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors border-b border-slate-200"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out map"
                className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors"
              >
                <Minus className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Confirmed Physical Address & Precision Details */}
        <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5 text-xs space-y-1">
          <div className="flex items-start gap-2">
            <MapPin className="h-3.5 w-3.5 text-[#ea580c] shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-800 break-words" data-testid="map-confirmed-address">
                {address?.trim() ||
                  [suburb || city, state, postcode].filter(Boolean).join(", ") ||
                  "Enter a physical Australian address to pin your branch"}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {resolvedLocation.precision === "exact"
                  ? `Street-level coordinates (${resolvedLocation.lat.toFixed(4)}, ${resolvedLocation.lng.toFixed(4)}) · Drag map to pan`
                  : resolvedLocation.precision === "approximate"
                    ? `Approximate suburb centre (${resolvedLocation.lat.toFixed(4)}, ${resolvedLocation.lng.toFixed(4)}) — select an address suggestion for exact street pin`
                    : "Select an Australian street address from autocomplete to pin exact branch location"}
              </p>
            </div>
          </div>

          {geocodeError && (
            <div
              role="alert"
              data-testid="map-geocode-error"
              className="flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-[11px] font-medium text-red-700 mt-1.5"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{geocodeError}</span>
            </div>
          )}
        </div>

        <p className="mt-2 text-[11px] text-slate-400 flex items-center justify-between gap-2">
          <span>Search matches your selected service-area suburbs</span>
          <span className="shrink-0">Map © Esri</span>
        </p>
      </div>
    </div>
  );
}
