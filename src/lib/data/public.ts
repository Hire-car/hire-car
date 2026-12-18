import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Vehicle } from "@/lib/types";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { getActiveSubscribedOrgIds } from "@/lib/billing/subscription-visibility";

export const getCachedVehicleDetails = unstable_cache(
  async function getCachedVehicleDetails(slug: string) {
    const supabase = createAdminClient();
    const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug);

    const runExtended = () => {
      const q = supabase
        .from("vehicles")
        .select(`
          id, slug, title, notes, make, model, year, seats, fuel, transmission, category,
          price_per_day_aud, weekly_rate_aud, offer_price_aud, offer_label, daily_distance_limit_km, extra_distance_fee_aud, instant_book, no_hidden_fees, status, is_deleted, is_public, organization_id, branch_id, views_count,
          organizations(id, name, slug, status, verified_at),
          branches(name, city, state, suburb, postcode, status, is_deleted, phone, whatsapp),
          vehicle_images(id, storage_path, alt_text, sort_order, approved),
          vehicle_features(feature)
        `)
        .eq("status", "approved");
      return (isUuid ? q.eq("id", cleanSlug) : q.ilike("slug", cleanSlug)).maybeSingle();
    };

    const runLegacy = () => {
      const q = supabase
        .from("vehicles")
        .select(`
          id, slug, title, notes, make, model, year, seats, fuel, transmission, category,
          price_per_day_aud, weekly_rate_aud, offer_price_aud, offer_label, daily_distance_limit_km, extra_distance_fee_aud, instant_book, status, organization_id, branch_id, views_count,
          organizations(id, name, slug, status, verified_at),
          branches(name, city, state, status, phone, whatsapp),
          vehicle_images(id, storage_path, alt_text, sort_order, approved),
          vehicle_features(feature)
        `)
        .eq("status", "approved");
      return (isUuid ? q.eq("id", cleanSlug) : q.ilike("slug", cleanSlug)).maybeSingle();
    };

    const primaryRes = await runExtended();
    let vehicle: NonNullable<typeof primaryRes.data> | null = primaryRes.data;
    let error = primaryRes.error;
    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        error.message.includes("suburb") ||
        error.message.includes("postcode") ||
        error.message.includes("is_deleted") ||
        error.message.includes("is_public") ||
        error.message.includes("no_hidden_fees"))
    ) {
      const fallback = await runLegacy();
      vehicle = fallback.data as unknown as typeof vehicle;
      error = fallback.error;
    }

    if (error) {
      console.error("[getCachedVehicleDetails] Query error for slug", slug, error);
      return null;
    }

    if (!vehicle) {
      return null;
    }

    // Strict public visibility gate: exclude vehicles whose organization or branch is not approved
    // or soft-deleted (hides pending, suspended, rejected, archived, and soft-deleted branches/vendors from SEO pages)
    const vehicleRow = vehicle as unknown as {
      is_deleted?: boolean | null;
      is_public?: boolean | null;
      organizations?: { status?: string } | null;
      branches?: { status?: string; is_deleted?: boolean | null } | null;
    };
    if (
      vehicleRow.is_deleted === true ||
      vehicleRow.is_public === false ||
      vehicleRow.organizations?.status !== "approved" ||
      vehicleRow.branches?.status !== "approved" ||
      vehicleRow.branches?.is_deleted === true
    ) {
      return null;
    }

    const [effectivePlan, reviewsRes] = await Promise.all([
      getEffectiveVendorPlan({
        organizationId: vehicle.organization_id,
        branchId: (vehicle as { branch_id?: string | null }).branch_id ?? null,
        supabase,
      }),
      supabase
        .from("reviews")
        .select("id, customer_name, rating, body, created_at")
        .eq("organization_id", vehicle.organization_id)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(20)
    ]);

    // Policy 1: Strict payment enforcement — hide vehicle detail page if subscription is inactive/expired
    if (effectivePlan.requiresPayment || !effectivePlan.planCode) {
      return null;
    }

    return {
      vehicle,
      vendorSub: effectivePlan.planCode
        ? { plan_code: effectivePlan.planCode, status: effectivePlan.status ?? "active" }
        : null,
      reviews: reviewsRes.data ?? []
    };
  },
  ["public-vehicle-details-v5"],
  { revalidate: 3600, tags: ["vehicles", "public"] }
);

export const getCachedVehicleMetadata = unstable_cache(
  async function getCachedVehicleMetadata(slug: string) {
    const supabase = createAdminClient();
    const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug);

    const runMetaExtended = () => {
      const q = supabase
        .from("vehicles")
        .select(
          "title, make, model, year, category, price_per_day_aud, organization_id, is_deleted, is_public, vehicle_images(storage_path, approved, sort_order), branches(name, city, state, suburb, status, is_deleted), organizations(status)",
        )
        .eq("status", "approved");
      return (isUuid ? q.eq("id", cleanSlug) : q.ilike("slug", cleanSlug)).maybeSingle();
    };

    const runMetaLegacy = () => {
      const q = supabase
        .from("vehicles")
        .select(
          "title, make, model, year, category, price_per_day_aud, organization_id, vehicle_images(storage_path, approved, sort_order), branches(name, city, state, status), organizations(status)",
        )
        .eq("status", "approved");
      return (isUuid ? q.eq("id", cleanSlug) : q.ilike("slug", cleanSlug)).maybeSingle();
    };

    const metaPrimary = await runMetaExtended();
    let data: NonNullable<typeof metaPrimary.data> | null = metaPrimary.data;
    let error = metaPrimary.error;
    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        error.message.includes("suburb") ||
        error.message.includes("is_deleted") ||
        error.message.includes("is_public"))
    ) {
      const fallback = await runMetaLegacy();
      data = fallback.data as unknown as typeof data;
      error = fallback.error;
    }

    if (error || !data) return null;

    const metaRow = data as unknown as {
      organization_id?: string | null;
      is_deleted?: boolean | null;
      is_public?: boolean | null;
      organizations?: { status?: string } | null;
      branches?: { status?: string; is_deleted?: boolean | null } | null;
    };
    if (
      metaRow.is_deleted === true ||
      metaRow.is_public === false ||
      metaRow.organizations?.status !== "approved" ||
      metaRow.branches?.status !== "approved" ||
      metaRow.branches?.is_deleted === true
    ) {
      return null;
    }

    if (metaRow.organization_id) {
      const activeOrgIds = await getActiveSubscribedOrgIds(supabase, [metaRow.organization_id]);
      if (activeOrgIds && !activeOrgIds.has(metaRow.organization_id)) {
        return null;
      }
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
        price_per_day_aud, offer_price_aud, weekly_rate_aud, status, is_deleted, is_public, organization_id, instant_book, no_hidden_fees,
        organizations!inner(name, slug, status),
        branches!inner(name, city, state, suburb, status, is_deleted),
        vehicle_images(storage_path, approved, sort_order)
      `;
      const selectLegacy = `
        id, slug, title, make, model, year, seats, fuel, transmission, category,
        price_per_day_aud, offer_price_aud, weekly_rate_aud, status, organization_id, instant_book,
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
        .limit(limitCount * 2);

      if (
        res.error &&
        (res.error.code === "42703" ||
          res.error.code === "PGRST204" ||
          res.error.message.includes("suburb") ||
          res.error.message.includes("is_deleted") ||
          res.error.message.includes("is_public") ||
          res.error.message.includes("no_hidden_fees"))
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
          .limit(limitCount * 2)) as typeof res;
      }
      const rawRows = (res.data ?? []).filter((row) => {
        const r = row as unknown as {
          is_deleted?: boolean | null;
          is_public?: boolean | null;
          branches?: { is_deleted?: boolean | null } | null;
        };
        return r.is_deleted !== true && r.is_public !== false && r.branches?.is_deleted !== true;
      });
      const orgIds = rawRows
        .map((r) => (r as unknown as { organization_id?: string | null }).organization_id)
        .filter((id): id is string => Boolean(id));
      const activeOrgIds = orgIds.length > 0 ? await getActiveSubscribedOrgIds(supabase, orgIds) : null;
      const filteredRows = activeOrgIds
        ? rawRows.filter((r) => {
            const oid = (r as unknown as { organization_id?: string | null }).organization_id;
            return !oid || activeOrgIds.has(oid);
          })
        : rawRows;
      return filteredRows.slice(0, limitCount);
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
        noHiddenFees: (v as { no_hidden_fees?: boolean | null }).no_hidden_fees === true,
        imageCount: imgs.length || 1,
      };
    });
  },
  ["similar-vehicles-v1"],
  { revalidate: 3600, tags: ["vehicles", "public"] }
);