import { NextResponse, type NextRequest } from "next/server";

import { clientIp, rateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

// Geographic bounds covering mainland Australia & Tasmania
const AU_MIN_LAT = -44.0;
const AU_MAX_LAT = -10.0;
const AU_MIN_LNG = 112.5;
const AU_MAX_LNG = 154.5;

type PhotonFeature = {
  type?: string;
  geometry?: {
    type?: string;
    coordinates?: [number, number];
  };
  properties?: {
    countrycode?: string;
    country?: string;
    state?: string;
    city?: string;
    locality?: string;
    district?: string;
    suburb?: string;
    postcode?: string;
    street?: string;
    housenumber?: string;
    name?: string;
    osm_value?: string;
    precision?: "exact" | "approximate";
  };
};

function isValidAustralianCoordinate(coords: unknown): coords is [number, number] {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  return (
    lat >= AU_MIN_LAT &&
    lat <= AU_MAX_LAT &&
    lng >= AU_MIN_LNG &&
    lng <= AU_MAX_LNG
  );
}

export async function GET(request: NextRequest) {
  const ip = clientIp(request.headers);
  const limited = rateLimit(`geocode:${ip}`, 60, 60_000);

  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many geocoding requests", features: [] },
      { status: 429 },
    );
  }

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const requestedLimit = Number(request.nextUrl.searchParams.get("limit") ?? "5");
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 10)
    : 5;

  if (q.length < 2) {
    return NextResponse.json({ features: [] });
  }

  if (q.length > 160) {
    return NextResponse.json(
      { error: "Query is too long", features: [] },
      { status: 400 },
    );
  }

  try {
    // Request with Australia bounding box (minLon,minLat,maxLon,maxLat) and 6s timeout
    const upstream = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=40&bbox=112.9,-43.6,153.6,-10.6`,
      {
        headers: {
          "User-Agent": "Hire Car/1.0 (geocode-proxy)",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      },
    );

    if (!upstream.ok) {
      return NextResponse.json(
        { error: "Upstream geocoding service error", features: [] },
        { status: upstream.status },
      );
    }

    const data = await upstream.json();

    // Hard restrict to Australia with validated finite coordinates and explicit precision flag
    if (data.features && Array.isArray(data.features)) {
      data.features = (data.features as PhotonFeature[])
        .filter((f) => {
          const isAu =
            f.properties?.countrycode === "AU" ||
            f.properties?.country === "Australia";
          return isAu && isValidAustralianCoordinate(f.geometry?.coordinates);
        })
        .slice(0, limit)
        .map((f) => {
          const p = f.properties ?? {};
          const hasStreetPrecision = Boolean(p.housenumber || p.street);
          return {
            ...f,
            properties: {
              ...p,
              precision: hasStreetPrecision ? "exact" : "approximate",
            },
          };
        });
    } else {
      data.features = [];
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("[geocode] Upstream fetch failed:", error);
    return NextResponse.json(
      { error: "Geocoding unavailable", features: [] },
      { status: 502 },
    );
  }
}
