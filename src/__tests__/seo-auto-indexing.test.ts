import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

// Mock Supabase admin + blog + discovery for deterministic sitemap/robots tests
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "organizations") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({
                  data: [
                    {
                      slug: "techtonika-autolink-pty-ltd-nsj95",
                      updated_at: "2026-12-10T00:00:00Z",
                      created_at: "2026-06-01T00:00:00Z",
                    },
                    {
                      slug: "new-approved-vendor-sydney",
                      updated_at: "2026-12-18T00:00:00Z",
                      created_at: "2026-12-18T00:00:00Z",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "vehicles") {
        const rangeResult = {
          data: [
            {
              slug: "2024-toyota-camry-sydney",
              updated_at: "2026-12-17T00:00:00Z",
              is_deleted: false,
            },
          ],
          error: null,
        };
        const countResult = { count: 12, error: null };
        const chain: Record<string, unknown> = {
          eq: () => chain,
          neq: () => chain,
          order: () => ({
            range: async () => rangeResult,
          }),
          then: (resolve: (v: unknown) => void) => resolve(countResult),
        };
        return {
          select: () => chain,
        };
      }
      return {
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
      };
    },
  }),
}));

vi.mock("@/lib/blog/queries", () => ({
  getAllPublishedArticleSlugs: async () => [
    { slug: "sydney-car-hire-guide", updated_at: "2026-12-12T00:00:00Z" },
  ],
}));

vi.mock("@/lib/seo/discovery", () => ({
  SUBURB_BANNER_CATEGORIES: ["Sedan", "SUV", "Van", "Luxury"],
  getIndexableSitemapUrls: async () => ({
    cityUrls: ["/locations/sydney"],
    categoryUrls: ["/categories/suv"],
    cityCategoryUrls: ["/locations/sydney/suv"],
    airportUrls: ["/locations/sydney/airport"],
    intentUrls: ["/car-hire/cheap"],
    suburbUrls: [
      "/locations/sydney/suburbs/blacktown",
      "/locations/sydney/suburbs/bankstown",
    ],
    suburbCategoryUrls: [
      "/locations/sydney/suburbs/bankstown/suv",
    ],
    lastModByPath: new Map([
      ["/locations/sydney", "2026-12-15T00:00:00Z"],
      ["/locations/sydney/suburbs/blacktown", "2026-12-15T00:00:00Z"],
      ["/locations/sydney/suburbs/bankstown", "2026-12-15T00:00:00Z"],
    ]),
    latestInventoryDate: "2026-12-15T00:00:00Z",
  }),
}));

import {
  getPublicPageRobots,
  buildCanonicalUrl,
  isPrivateNoIndexPath,
  isCrawlablePublicSitemapPath,
} from "@/lib/seo/indexing";
import { evaluateSuburbIndexing } from "@/lib/seo/suburbs";
import sitemap, { generateSitemaps } from "@/app/sitemap";
import robots from "@/app/robots";
import { middleware } from "../../middleware";

const rootDir = process.cwd();

describe("Workstream A — Central Automatic SEO Indexability, Next 16 Sitemap & Private Protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("defaults published eligible public pages to index, follow and protects drafts/filtered/private pages", () => {
    expect(getPublicPageRobots({ isPublished: true, isEligible: true })).toMatchObject({
      index: true,
      follow: true,
    });
    expect(getPublicPageRobots({ isPublished: true, isEligible: true, hasFilters: true })).toMatchObject({
      index: false,
      follow: true,
    });
    expect(getPublicPageRobots({ isPublished: false, isEligible: true })).toMatchObject({
      index: false,
      follow: false,
    });
  });

  it("canonicalizes URLs consistently without query params, trailing slashes, or uppercase drift", () => {
    expect(buildCanonicalUrl("/")).toBe("https://www.hirecarmarketplace.com.au");
    expect(buildCanonicalUrl("/Locations/Sydney/Suburbs/Blacktown/?type=suv")).toBe(
      "https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/blacktown",
    );
    expect(buildCanonicalUrl("/vendors/techtonika-autolink-pty-ltd-nsj95/")).toBe(
      "https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95",
    );
  });

  it("distinguishes private routes from public /vendors/* and /locations/* routes strictly", () => {
    expect(isPrivateNoIndexPath("/admin")).toBe(true);
    expect(isPrivateNoIndexPath("/admin/reviews")).toBe(true);
    expect(isPrivateNoIndexPath("/admin-login")).toBe(true);
    expect(isPrivateNoIndexPath("/vendor/dashboard")).toBe(true);
    expect(isPrivateNoIndexPath("/customer/saved")).toBe(true);
    expect(isPrivateNoIndexPath("/messages/123")).toBe(true);
    expect(isPrivateNoIndexPath("/auth/sign-in")).toBe(true);
    expect(isPrivateNoIndexPath("/account/reset-password")).toBe(true);

    // Public routes MUST NOT be treated as private
    expect(isPrivateNoIndexPath("/")).toBe(false);
    expect(isPrivateNoIndexPath("/vendors")).toBe(false);
    expect(isPrivateNoIndexPath("/vendors/techtonika-autolink-pty-ltd-nsj95")).toBe(false);
    expect(isPrivateNoIndexPath("/locations/sydney")).toBe(false);
    expect(isPrivateNoIndexPath("/locations/sydney/suburbs/blacktown")).toBe(false);
    expect(isPrivateNoIndexPath("/locations/sydney/suburbs/bankstown")).toBe(false);
    expect(isPrivateNoIndexPath("/cars/2024-toyota-camry-sydney")).toBe(false);

    // Search & private paths excluded from sitemap eligibility
    expect(isCrawlablePublicSitemapPath("/search")).toBe(false);
    expect(isCrawlablePublicSitemapPath("/admin/vendors")).toBe(false);
    expect(isCrawlablePublicSitemapPath("/locations/sydney?type=suv")).toBe(false);
    expect(isCrawlablePublicSitemapPath("/locations/sydney/suburbs/blacktown")).toBe(true);
  });

  it("indexes Blacktown and newly published suburbs with metro or local inventory while keeping zero-inventory areas noindex", () => {
    expect(
      evaluateSuburbIndexing({
        localInventoryCount: 0,
        hasVerifiedCoverage: false,
        metroInventoryCount: 47,
      }),
    ).toEqual({ index: true, follow: true });

    expect(
      evaluateSuburbIndexing({
        localInventoryCount: 0,
        hasVerifiedCoverage: false,
        metroInventoryCount: 0,
      }),
    ).toEqual({ index: false, follow: true });
  });

  it("resolves Next.js 16 Promise<string> chunk ids cleanly across sitemap/0, sitemap/1 (vendors), and sitemap/2 (vehicles)", async () => {
    const chunks = await generateSitemaps();
    expect(chunks.map((c) => c.id)).toEqual([0, 1, 2]);

    const chunk0 = await sitemap({ id: Promise.resolve("0") });
    const urls0 = chunk0.map((e) => e.url);
    expect(urls0).toContain("https://www.hirecarmarketplace.com.au");
    expect(urls0).toContain("https://www.hirecarmarketplace.com.au/locations/sydney");
    expect(urls0).toContain("https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/blacktown");
    expect(urls0).toContain("https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/bankstown");
    expect(urls0).toContain("https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/bankstown/suv");
    expect(urls0).toContain("https://www.hirecarmarketplace.com.au/blog/sydney-car-hire-guide");
    // /search must NOT be submitted in sitemap because robots.ts disallows /search
    expect(urls0).not.toContain("https://www.hirecarmarketplace.com.au/search");

    // Chunk 1 MUST return approved vendors (previously broken in Next 16)
    const chunk1 = await sitemap({ id: Promise.resolve("1") });
    const urls1 = chunk1.map((e) => e.url);
    expect(urls1).toContain("https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95");
    expect(urls1).toContain("https://www.hirecarmarketplace.com.au/vendors/new-approved-vendor-sydney");
    expect(urls1).not.toContain("https://www.hirecarmarketplace.com.au");

    // Chunk 2 MUST return approved vehicles (previously broken in Next 16)
    const chunk2 = await sitemap({ id: Promise.resolve("2") });
    const urls2 = chunk2.map((e) => e.url);
    expect(urls2).toEqual(["https://www.hirecarmarketplace.com.au/cars/2024-toyota-camry-sydney"]);
  });

  it("robots.ts allows public pages, disallows private/search paths, and lists dynamic sitemap URLs", async () => {
    const config = await robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const wildcard = rules.find((r) => r.userAgent === "*");
    expect(wildcard?.allow).toBe("/");
    expect(wildcard?.disallow).toContain("/admin/");
    expect(wildcard?.disallow).toContain("/vendor/");
    expect(wildcard?.disallow).toContain("/auth/");
    expect(wildcard?.disallow).toContain("/customer/");
    expect(wildcard?.disallow).toContain("/search");
    expect(config.sitemap).toContain("https://www.hirecarmarketplace.com.au/sitemap/0.xml");
    expect(config.sitemap).toContain("https://www.hirecarmarketplace.com.au/sitemap/1.xml");
    expect(config.sitemap).toContain("https://www.hirecarmarketplace.com.au/sitemap/2.xml");
  });

  it("middleware sets X-Robots-Tag: noindex, nofollow on private/auth routes and omits it on public vendor/location routes", async () => {
    const authRes = await middleware(
      new NextRequest("https://www.hirecarmarketplace.com.au/auth/sign-in"),
    );
    expect(authRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

    const publicVendorRes = await middleware(
      new NextRequest("https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95"),
    );
    expect(publicVendorRes.headers.get("X-Robots-Tag")).toBeNull();

    const blacktownRes = await middleware(
      new NextRequest("https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/blacktown"),
    );
    expect(blacktownRes.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("enforces explicit PRIVATE_NOINDEX_ROBOTS in all private zone layouts", () => {
    const privateLayouts = [
      "src/app/admin/layout.tsx",
      "src/app/vendor/layout.tsx",
      "src/app/customer/layout.tsx",
      "src/app/messages/layout.tsx",
      "src/app/auth/layout.tsx",
      "src/app/account/layout.tsx",
    ];
    for (const rel of privateLayouts) {
      const src = fs.readFileSync(path.join(rootDir, rel), "utf-8");
      expect(src).toContain("PRIVATE_NOINDEX_ROBOTS");
    }
  });
});
