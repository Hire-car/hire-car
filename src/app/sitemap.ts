import type { MetadataRoute } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAllPublishedArticleSlugs } from "@/lib/blog/queries";
import { getIndexableSitemapUrls } from "@/lib/seo/discovery";
import { SEO_BASE_URL } from "@/lib/seo/constants";
import { isCrawlablePublicSitemapPath } from "@/lib/seo/indexing";
import { getActiveSubscribedOrgIds } from "@/lib/billing/subscription-visibility";

const PAGE_SIZE = 5000;
const base = SEO_BASE_URL;
const STATIC_FALLBACK_DATE = new Date("2025-06-01T00:00:00Z");

async function countApprovedPublicVehicles(): Promise<number> {
  const supabase = createAdminClient();
  const initialCount = await supabase
    .from("vehicles")
    .select("id, branches!inner(status, is_deleted), organizations!inner(status)", {
      count: "exact",
      head: true,
    })
    .eq("status", "approved")
    .neq("is_deleted", true)
    .eq("branches.status", "approved")
    .neq("branches.is_deleted", true)
    .eq("organizations.status", "approved");

  let count = initialCount.count;
  const error = initialCount.error;

  if (
    error &&
    (error.code === "42703" ||
      error.code === "PGRST204" ||
      error.message.includes("is_deleted"))
  ) {
    const legacy = await supabase
      .from("vehicles")
      .select("id", { count: "exact", head: true })
      .eq("status", "approved");
    count = legacy.count;
  }

  return count || 0;
}

export async function generateSitemaps() {
  try {
    const totalVehicles = await countApprovedPublicVehicles();
    const vehicleChunks = Math.ceil(totalVehicles / PAGE_SIZE) || 1;

    // 0: static + blog + pSEO (cities, categories, suburbs, suburb-categories)
    // 1: approved vendors
    // 2+: approved non-deleted vehicles
    const chunks = [{ id: 0 }, { id: 1 }];
    for (let i = 0; i < vehicleChunks; i++) {
      chunks.push({ id: 2 + i });
    }
    return chunks;
  } catch {
    return [{ id: 0 }, { id: 1 }, { id: 2 }];
  }
}

/**
 * Next.js 16 passes `id` as a `Promise<string>` when `generateSitemaps()` is exported.
 * Awaiting `props.id` and parsing as an integer restores vendor (`1`) and vehicle (`2+`)
 * sitemap chunks that previously fell back to `0`.
 */
export default async function sitemap(props: {
  id: Promise<string> | string | number;
}): Promise<MetadataRoute.Sitemap> {
  const resolvedId = await Promise.resolve(props?.id);
  const parsedId =
    typeof resolvedId === "number"
      ? resolvedId
      : Number.parseInt(String(resolvedId ?? "0"), 10);
  const chunkId = Number.isFinite(parsedId) && parsedId >= 0 ? parsedId : 0;

  if (chunkId === 0) {
    let blogRoutes: MetadataRoute.Sitemap = [];
    let latestBlogDate = STATIC_FALLBACK_DATE;
    try {
      const articles = await getAllPublishedArticleSlugs();
      blogRoutes = articles
        .filter((a) => isCrawlablePublicSitemapPath(`/blog/${a.slug}`))
        .map((a) => {
          const dt = a.updated_at ? new Date(a.updated_at) : STATIC_FALLBACK_DATE;
          if (dt > latestBlogDate) latestBlogDate = dt;
          return {
            url: `${base}/blog/${a.slug}`,
            lastModified: dt,
            changeFrequency: "weekly" as const,
            priority: 0.7,
          };
        });
    } catch {
      // graceful fallback
    }

    let pseoRoutes: MetadataRoute.Sitemap = [];
    let latestInventoryDate = STATIC_FALLBACK_DATE;
    try {
      const {
        cityUrls,
        categoryUrls,
        cityCategoryUrls,
        airportUrls,
        intentUrls,
        suburbUrls,
        suburbCategoryUrls,
        lastModByPath,
        latestInventoryDate: invIso,
      } = await getIndexableSitemapUrls();

      latestInventoryDate = invIso ? new Date(invIso) : STATIC_FALLBACK_DATE;
      const toDate = (path: string) => {
        const iso = lastModByPath.get(path);
        return iso ? new Date(iso) : latestInventoryDate;
      };

      const cityMapped = cityUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "daily" as const,
          priority: 0.8,
        }));
      const categoryMapped = categoryUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "weekly" as const,
          priority: 0.75,
        }));
      const cityCategoryMapped = cityCategoryUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "daily" as const,
          priority: 0.7,
        }));
      const airportMapped = airportUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "daily" as const,
          priority: 0.85,
        }));
      const intentMapped = intentUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "weekly" as const,
          priority: 0.8,
        }));
      const suburbMapped = suburbUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "weekly" as const,
          priority: 0.65,
        }));
      const suburbCategoryMapped = suburbCategoryUrls
        .filter(isCrawlablePublicSitemapPath)
        .map((path) => ({
          url: `${base}${path}`,
          lastModified: toDate(path),
          changeFrequency: "weekly" as const,
          priority: 0.6,
        }));

      // Limit pSEO to 45,000 URLs to stay safely under Google's 50k limit per file
      pseoRoutes = [
        ...cityMapped,
        ...categoryMapped,
        ...cityCategoryMapped,
        ...airportMapped,
        ...intentMapped,
        ...suburbMapped,
        ...suburbCategoryMapped,
      ].slice(0, 45000);
    } catch {
      // graceful fallback
    }

    const staticRoutes: MetadataRoute.Sitemap = [
      // Core public pages — use real content/inventory lastmod instead of deploy time
      { url: base, lastModified: latestInventoryDate, changeFrequency: "daily", priority: 1 },
      { url: `${base}/locations`, lastModified: latestInventoryDate, changeFrequency: "daily", priority: 0.85 },
      { url: `${base}/vendors`, lastModified: latestInventoryDate, changeFrequency: "weekly", priority: 0.7 },
      { url: `${base}/categories`, lastModified: latestInventoryDate, changeFrequency: "weekly", priority: 0.7 },

      // Conversion pages
      { url: `${base}/for-vendors`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "weekly", priority: 0.8 },
      { url: `${base}/for-vendors/api`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.5 },
      { url: `${base}/pricing`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "weekly", priority: 0.75 },

      // Trust / content pages
      { url: `${base}/about`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.6 },
      { url: `${base}/how-it-works`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.65 },
      { url: `${base}/faq`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "weekly", priority: 0.6 },
      { url: `${base}/contact`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.5 },
      { url: `${base}/success-stories`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.5 },
      { url: `${base}/press`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.4 },
      { url: `${base}/careers`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.4 },

      // Blog index
      { url: `${base}/blog`, lastModified: latestBlogDate, changeFrequency: "daily", priority: 0.75 },

      // Legal
      { url: `${base}/legal/privacy`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.3 },
      { url: `${base}/legal/terms`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.3 },
      { url: `${base}/legal/rules`, lastModified: STATIC_FALLBACK_DATE, changeFrequency: "monthly", priority: 0.3 },
    ];

    return [...staticRoutes, ...blogRoutes, ...pseoRoutes];
  }

  if (chunkId === 1) {
    try {
      const supabase = createAdminClient();
      const { data: vendors } = await supabase
        .from("organizations")
        .select("slug, updated_at, created_at")
        .eq("status", "approved")
        .order("updated_at", { ascending: false })
        .limit(45000);

      if (vendors) {
        return vendors
          .filter((v) => v.slug && isCrawlablePublicSitemapPath(`/vendors/${v.slug}`))
          .map((v) => ({
            url: `${base}/vendors/${v.slug}`,
            lastModified: v.updated_at
              ? new Date(v.updated_at)
              : v.created_at
                ? new Date(v.created_at)
                : STATIC_FALLBACK_DATE,
            changeFrequency: "weekly" as const,
            priority: 0.65,
          }));
      }
    } catch {
      // graceful fallback
    }
    return [];
  }

  // chunkId >= 2 are approved, non-deleted public Vehicles (triple-gated)
  try {
    const supabase = createAdminClient();
    const vehicleChunkIndex = chunkId - 2;
    const start = vehicleChunkIndex * PAGE_SIZE;
    const end = start + PAGE_SIZE - 1;

    let vehiclesRes = await supabase
      .from("vehicles")
      .select(
        "slug, updated_at, organization_id, is_deleted, is_public, branches!inner(status, is_deleted), organizations!inner(status)",
      )
      .eq("status", "approved")
      .neq("is_deleted", true)
      .eq("branches.status", "approved")
      .neq("branches.is_deleted", true)
      .eq("organizations.status", "approved")
      .order("updated_at", { ascending: false })
      .range(start, end);

    if (vehiclesRes.error) {
      vehiclesRes = (await supabase
        .from("vehicles")
        .select("slug, updated_at, organization_id")
        .eq("status", "approved")
        .order("updated_at", { ascending: false })
        .range(start, end)) as typeof vehiclesRes;
    }

    const rawVehicles = (vehiclesRes.data ?? []).filter((v) => {
      const row = v as { slug?: string | null; is_deleted?: boolean | null; is_public?: boolean | null };
      return (
        Boolean(row.slug) &&
        row.is_deleted !== true &&
        row.is_public !== false &&
        isCrawlablePublicSitemapPath(`/cars/${row.slug}`)
      );
    });
    const orgIds = rawVehicles
      .map((v) => (v as { organization_id?: string | null }).organization_id)
      .filter((oid): oid is string => Boolean(oid));
    const activeOrgIds = orgIds.length > 0 ? await getActiveSubscribedOrgIds(supabase, orgIds) : null;
    const vehicles = activeOrgIds
      ? rawVehicles.filter((v) => {
          const oid = (v as { organization_id?: string | null }).organization_id;
          return !oid || activeOrgIds.has(oid);
        })
      : rawVehicles;

    if (vehicles.length > 0) {
      return vehicles.map((v) => ({
        url: `${base}/cars/${v.slug}`,
        lastModified: v.updated_at ? new Date(v.updated_at) : STATIC_FALLBACK_DATE,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      }));
    }
  } catch {
    // graceful fallback
  }

  return [];
}
