import { NextResponse, type NextRequest } from "next/server";
export const dynamic = "force-dynamic";
import { searchVehicles } from "@/lib/search/typesense";
import {
  normalizeTransmissionValue,
  parseFiltersFromSearchParams,
} from "@/lib/search/filter-engine";
import { clientIp } from "@/lib/security/rate-limit";
import { rateLimitSlidingWindow } from "@/lib/security/rate-limit-redis";
import { z } from "zod";

const searchParamsSchema = z
  .object({
    q: z.string().max(100).optional().default(""),
    city: z.string().max(120).optional(),
    state: z.string().max(40).optional(),
    states: z.string().max(80).optional(),
    locations: z.string().max(600).optional(),
    locationMode: z.enum(["all_australia", "specific"]).optional(),
    category: z.string().trim().max(60).optional(),
    categories: z.string().max(300).optional(),
    type: z.string().trim().max(300).optional(),
    make: z.string().max(80).optional(),
    rentalPeriod: z.enum(["any", "daily", "weekly"]).optional(),
    priceMode: z.enum(["daily", "weekly"]).optional(),
    minPrice: z.coerce.number().int().min(0).max(20000).optional(),
    maxPrice: z.coerce.number().int().min(0).max(20000).optional(),
    seats: z
      .union([
        z.enum(["2-5", "6-9", "10+"]),
        z.coerce.number().int().min(2).max(12),
      ])
      .optional(),
    seatOptions: z.string().max(60).optional(),
    seatRanges: z.string().max(60).optional(),
    transmission: z
      .preprocess(
        (val) => (typeof val === "string" ? normalizeTransmissionValue(val) : val),
        z.enum(["Automatic", "Manual"]).optional(),
      ),
    transmissions: z.string().max(60).optional(),
    fuel: z.enum(["Petrol", "Diesel", "Hybrid", "Electric", "PHEV", "LPG"]).optional(),
    fuels: z.string().max(120).optional(),
    features: z.string().max(600).optional(),
    providerTypes: z.string().max(120).optional(),
    inclusions: z.string().max(200).optional(),
    availability: z.string().max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    perPage: z.coerce.number().int().min(1).max(100).default(20),
    sortBy: z
      .enum([
        "price_per_day_aud:asc",
        "price_per_day_aud:desc",
        "weekly_rate_aud:asc",
        "weekly_rate_aud:desc",
        "year:desc",
        "avg_rating:desc",
      ])
      .optional()
      .default("price_per_day_aud:asc"),
    pickup: z.string().max(20).optional(),
    return: z.string().max(20).optional(),
  })
  .refine(
    (data) =>
      data.minPrice === undefined ||
      data.maxPrice === undefined ||
      data.minPrice <= data.maxPrice,
    { message: "Minimum price cannot exceed maximum price", path: ["minPrice"] },
  );

export async function GET(request: NextRequest) {
  const ip = clientIp(request.headers);
  const limit = await rateLimitSlidingWindow(`search:${ip}`, 60, 60_000);

  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many search requests",
        retryAfter: limit.retryAfter,
      },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter || 60) } },
    );
  }

  const { searchParams } = new URL(request.url);

  const parsed = searchParamsSchema.safeParse({
    q: searchParams.get("q") ?? undefined,
    city: searchParams.get("city") ?? undefined,
    state: searchParams.get("state") ?? undefined,
    states: searchParams.get("states") ?? undefined,
    locations: searchParams.get("locations") ?? undefined,
    locationMode: searchParams.get("locationMode") ?? undefined,
    category: searchParams.get("category") ?? undefined,
    categories: searchParams.get("categories") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    make: searchParams.get("make") ?? undefined,
    rentalPeriod: searchParams.get("rentalPeriod") ?? undefined,
    priceMode: searchParams.get("priceMode") ?? undefined,
    minPrice: searchParams.get("minPrice") ?? undefined,
    maxPrice: searchParams.get("maxPrice") ?? undefined,
    seats: searchParams.get("seats") ?? undefined,
    seatOptions: searchParams.get("seatOptions") ?? undefined,
    seatRanges: searchParams.get("seatRanges") ?? undefined,
    transmission: searchParams.get("transmission") ?? undefined,
    transmissions: searchParams.get("transmissions") ?? undefined,
    fuel: searchParams.get("fuel") ?? undefined,
    fuels: searchParams.get("fuels") ?? undefined,
    features: searchParams.get("features") ?? undefined,
    providerTypes: searchParams.get("providerTypes") ?? undefined,
    inclusions: searchParams.get("inclusions") ?? undefined,
    availability: searchParams.get("availability") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    perPage: searchParams.get("perPage") ?? undefined,
    sortBy: searchParams.get("sortBy") ?? undefined,
    pickup: searchParams.get("pickup") ?? undefined,
    return: searchParams.get("return") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid search parameters", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const params = parsed.data;
  const filters = parseFiltersFromSearchParams((key) => searchParams.get(key));

  try {
    const results = await searchVehicles(params.q, filters, {
      page: params.page,
      perPage: params.perPage,
      sortBy: params.sortBy,
      includeFacets: true,
    });

    return NextResponse.json(
      {
        ...results,
        dateRange:
          params.pickup || params.return
            ? { pickup: params.pickup, return: params.return }
            : undefined,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
        },
      },
    );
  } catch (error) {
    console.error("Search error:", error);
    return NextResponse.json(
      { error: "Search failed", message: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 },
    );
  }
}
