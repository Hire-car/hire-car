"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, useMemo } from "react";
import { MapPin, Plus, Minus } from "lucide-react";
import {
  AUSTRALIAN_STATES,
  normalizeAustralianState,
  resolveSuburbEntry,
} from "@/lib/locations/australia";

interface BranchLocationMapProps {
  suburb: string;
  city: string;
  state: string;
  postcode: string;
  latitude: number | null;
  longitude: number | null;
  serviceSuburbs: string[];
}

function latLngToTile(lat: number, lng: number, zoom: number) {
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
  latitude,
  longitude,
  serviceSuburbs,
}: BranchLocationMapProps) {
  const [zoom, setZoom] = useState(12);
  const [tilesFailed, setTilesFailed] = useState(false);

  const coords = useMemo(() => {
    if (
      typeof latitude === "number" &&
      typeof longitude === "number" &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude)
    ) {
      return { lat: latitude, lng: longitude };
    }
    const known = resolveSuburbEntry(suburb || city, state);
    if (known) {
      return { lat: known.lat, lng: known.lng };
    }
    const stateCode = normalizeAustralianState(state);
    const stateInfo = AUSTRALIAN_STATES.find((s) => s.code === stateCode);
    return stateInfo?.defaultCenter ?? { lat: -33.8688, lng: 151.2093 };
  }, [latitude, longitude, suburb, city, state]);

  const tileGrid = useMemo(() => {
    const center = latLngToTile(coords.lat, coords.lng, zoom);
    const tiles: Array<{ key: string; url: string; dx: number; dy: number }> = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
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
  }, [coords.lat, coords.lng, zoom]);

  // Plot up to 4 surrounding service-area suburb labels around the service circle
  const surroundingLabels = useMemo(() => {
    const primaryLower = (suburb || "").trim().toLowerCase();
    const others = serviceSuburbs
      .filter((s) => s.trim().toLowerCase() !== primaryLower)
      .slice(0, 4);

    // Pre-balanced anchor positions around the service ring matching Image 2
    const fallbackPositions = [
      { top: "14%", left: "48%" }, // top (e.g. Werrington)
      { top: "54%", left: "16%" }, // left (e.g. Claremont Meadows)
      { top: "54%", left: "80%" }, // right (e.g. St Clair)
      { top: "82%", left: "50%" }, // bottom (e.g. Erskine Park)
    ];

    return others.map((name, idx) => ({
      name,
      pos: fallbackPositions[idx % fallbackPositions.length],
    }));
  }, [serviceSuburbs, suburb]);

  const displayLabel = suburb || city || "Branch Location";
  const ringScale = Math.max(0.75, Math.min(1.25, (zoom - 9) * 0.18 + 0.5));

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <MapPin className="h-4.5 w-4.5 text-slate-700" />
          <h3 className="!text-base !font-bold !leading-snug text-slate-900">Branch Location</h3>
        </div>
        {postcode && (
          <span className="text-xs font-medium text-slate-500">
            {state} {postcode}
          </span>
        )}
      </div>

      <div className="p-4">
        <div
          className="relative h-60 w-full overflow-hidden rounded-xl border border-slate-200 bg-[#e8f0e4] select-none"
          role="region"
          aria-label={`Map preview for ${displayLabel}`}
        >
          {/* Clean vector fallback backdrop (always visible behind tiles or if offline) */}
          <svg
            viewBox="0 0 400 240"
            className="absolute inset-0 h-full w-full"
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

          {/* Esri World Street Map Slippy Tile Layer (zero API key, graceful SVG fallback) */}
          {!tilesFailed && (
            <div
              className="absolute left-1/2 top-1/2 pointer-events-none"
              style={{
                width: 768,
                height: 768,
                marginLeft: -(256 + tileGrid.center.offsetX),
                marginTop: -(256 + tileGrid.center.offsetY),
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
                    left: (tile.dx + 1) * 256,
                    top: (tile.dy + 1) * 256,
                  }}
                />
              ))}
            </div>
          )}

          {/* Service Area Coverage Circle */}
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#ea580c]/60 bg-[#fb923c]/15 transition-transform duration-200"
            style={{
              width: 176,
              height: 176,
              transform: `translate(-50%, -50%) scale(${ringScale})`,
            }}
          />

          {/* Surrounding Service-Area Suburb Labels */}
          {surroundingLabels.map((item) => (
            <div
              key={item.name}
              style={{ top: item.pos.top, left: item.pos.left }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-slate-800 shadow-sm border border-slate-200/80 whitespace-nowrap max-w-[115px] truncate"
            >
              {item.name}
            </div>
          ))}

          {/* Primary Branch Pin Marker + Label */}
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[85%] flex items-center gap-1.5 z-10">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-[#ea580c] text-white shadow-lg ring-4 ring-white/90">
              <MapPin className="h-4.5 w-4.5 fill-white text-[#ea580c]" />
            </div>
            <span className="rounded-md bg-white/95 px-2.5 py-1 text-xs font-bold text-slate-900 shadow-md border border-slate-200/90 whitespace-nowrap max-w-[130px] truncate">
              {displayLabel}
            </span>
          </div>

          {/* Zoom Controls */}
          <div className="absolute bottom-3 right-3 z-20 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(15, z + 1))}
              disabled={zoom >= 15}
              aria-label="Zoom in map"
              className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors border-b border-slate-200"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(10, z - 1))}
              disabled={zoom <= 10}
              aria-label="Zoom out map"
              className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors"
            >
              <Minus className="h-4 w-4" />
            </button>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
          <span>Visual preview — search matches your selected service-area suburbs</span>
          <span>Map © Esri</span>
        </p>
      </div>
    </div>
  );
}
