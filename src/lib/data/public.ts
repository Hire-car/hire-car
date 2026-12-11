import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Vehicle } from "@/lib/types";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";

export const getCachedVehicleDetails = unstable_cache(
  async function getCachedVehicleDetails(slug: string) {
    const supabase = createAdminClient();
    const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug);

    let query = supabase
      .from("vehicles")
      .select(`
        id, slug, title, notes, make, model, year, seats, fuel, transmission, category,
        price_per_day_aud, weekly_rate_aud, offer_price_aud, offer_label, daily_distance_limit_km, extra_distance_fee_aud, instant_book, status, organization_id, views_count,
        organizations(id, name, slug, status, verified_at),
        branches(name, city, state, status, phone, whatsapp),
        vehicle_images(id, storage_path, alt_text, sort_order, approved),
        vehicle_features(feature)
      `)
      .eq("status", "approved");

    if (isUuid) {
      query = query.eq("id", cleanSlug);
    } else {
      query = query.ilike("slug", cleanSlug);
    }

    const { data: vehicle, error } = await query.maybeSingle();

    if (error) {
      console.error("[getCachedVehicleDetails] Query error for slug", slug, error);
      return null;
    }

    if (!vehicle) {
      return null;
    }

    // Strict public visibility gate: exclude vehicles whose organization or branch is not approved
    // (hides pending, suspended, rejected, archived, and soft-deleted branches/vendors from SEO pages)
    const vehicleOrg = vehicle.organizations as unknown as { status?: string } | null;
    const vehicleBranch = vehicle.branches as unknown as { status?: string } | null;
    if (vehicleOrg?.status !== "approved" || vehicleBranch?.status !== "approved") {
      return null;
    }

    const [vendorSubRes, reviewsRes] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("plan_code, status, stripe_subscription_id, current_period_end")
        .eq("organization_id", vehicle.organization_id)
        .eq("status", "active")
        .maybeSingle(),
      supabase
        .from("reviews")
        .select("id, customer_name, rating, body, created_at")
        .eq("organization_id", vehicle.organization_id)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(20)
    ]);

    const isValidSub = Boolean(
      vendorSubRes.data?.stripe_subscription_id &&
      (!vendorSubRes.data.current_period_end ||
        new Date(vendorSubRes.data.current_period_end).getTime() > Date.now())
    );

    return {
      vehicle,
      vendorSub: isValidSub ? vendorSubRes.data : null,
      reviews: reviewsRes.data ?? []
    };
  },
  ["public-vehicle-details-v4"],
  { revalidate: 3600, tags: ["vehicles", "public"] }
);

export const getCachedVehicleMetadata = unstable_cache(
  async function getCachedVehicleMetadata(slug: string) {
    const supabase = createAdminClient();
    const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug);

    let query = supabase
      .from("vehicles")
      .select("title, make, model, year, category, price_per_day_aud, vehicle_images(storage_path, approved, sort_order), branches(city, state, status), organizations(status)")
      .eq("status", "approved");

    if (isUuid) {
      query = query.eq("id", cleanSlug);
    } else {
      query = query.ilike("slug", cleanSlug);
    }

    const { data } = await query.maybeSingle();
    if (!data) return null;

    const metaOrg = data.organizations as unknown as { status?: string } | null;
    const metaBranch = data.branches as unknown as { status?: string } | null;
    if (metaOrg?.status !== "approved" || metaBranch?.status !== "approved") {
      return null;
    }

    return data;
  },
  ["public-vehicle-metadata-v4"],
  { revalidate: 3600, tags: ["vehicles", "public"] }
);

export const getCachedSimilarVehicles = unstable_cache(
  async function getCachedSimilarVehicles(
    currentVehicleId: string,
    city: string,
    category: string,
    make: string
  ): Promise<Vehicle[]> {
    const supabase = createAdminClient();

    const runSimilarQuery = async (
      filterCol: "category" | "make",
      filterVal: string,
      limitCount: number,
    ) => {
      const selectWithSuburb = `
        id, slug, title, make, model, year, seats, fuel, transmission, category,
        price_per_day_aud, offer_price_aud, weekly_rate_aud, status, instant_book,
        organizations!inner(name, slug, status),
        branches!inner(name, city, state, suburb, status),
        vehicle_images(storage_path, approved, sort_order)
      `;
      const selectLegacy = `
        id, slug, title, make, model, year, seats, fuel, transmission, category,
        price_per_day_aud, offer_price_aud, weekly_rate_aud, status, instant_book,
        organizations!inner(name, slug, status),
        branches!inner(name, city, state, status),
        vehicle_images(storage_path, approved, sort_order)
      `;

      let res = await supabase
        .from("vehicles")
        .select(selectWithSuburb)
        .eq("status", "approved")
        .eq("organizations.status", "approved")
        .eq("branches.status", "approved")
        .ilike("branches.city", city)
        .eq(filterCol, filterVal)
        .neq("id", currentVehicleId)
        .limit(limitCount);

      if (
        res.error &&
        (res.error.code === "42703" ||
          res.error.code === "PGRST204" ||
          res.error.message.includes("suburb"))
      ) {
        res = (await supabase
          .from("vehicles")
          .select(selectLegacy)
          .eq("status", "approved")
          .eq("organizations.status", "approved")
          .eq("branches.status", "approved")
          .ilike("branches.city", city)
          .eq(filterCol, filterVal)
          .neq("id", currentVehicleId)
          .limit(limitCount)) as typeof res;
      }
      return res.data ?? [];
    };

    // First try: same city + same category (most relevant)
    let data = await runSimilarQuery("category", category, 4);

    // Top up with same make if fewer than 4 results
    if (data.length < 4) {
      const existingIds = new Set([currentVehicleId, ...data.map((v) => v.id)]);
      const byMakeData = await runSimilarQuery("make", make, 4 - data.length);
      const extras = byMakeData.filter((v) => !existingIds.has(v.id));
      data = [...data, ...extras];
    }

    if (data.length === 0) {
      return [];
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;

    return data.map((v) => {
      const org = v.organizations as unknown as { name: string; slug: string };
      const branch = v.branches as unknown as { name: string; city: string; state: string; suburb?: string | null };
      const imgs = (v.vehicle_images as unknown as VehicleImageRecord[]) ?? [];

      return {
        id: v.id,
        slug: v.slug,
        title: v.title,
        make: v.make,
        model: v.model,
        year: v.year,
        seats: v.seats,
        fuel: v.fuel,
        transmission: v.transmission,
        category: v.category,
        pricePerDayAud: v.price_per_day_aud,
        offerPriceAud: (v as { offer_price_aud?: number | null }).offer_price_aud ?? null,
        weeklyRateAud: (v as { weekly_rate_aud?: number | null }).weekly_rate_aud ?? null,
        city: branch.city,
        state: branch.state,
        suburb: branch.suburb ?? null,
        imageUrl: resolveVehicleImage(supabaseUrl, imgs, v.category),
        vendorName: org.name,
        vendorSlug: org.slug,
        branchName: branch.name,
        verified: true,
        instantBook: v.instant_book || false,
        imageCount: imgs.length || 1,
      };
    });
  },
  ["similar-vehicles-v1"],
  { revalidate: 3600, tags: ["vehicles", "public"] }
);