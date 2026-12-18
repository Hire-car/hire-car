# SEO Verification Report — Crawlability, Sitemaps, Robots & Structured Data

**Verification Scope:** Local production Next.js 16 build (`npm run build` + `npx next start -p 3005`) backed by local Docker Supabase (`supabase_db_Carhire`), plus unit tests (`src/__tests__/seo-auto-indexing.test.ts`, `src/lib/seo/__tests__/suburb-accuracy.test.ts`, `src/lib/seo/__tests__/suburbs.test.ts`).

> **Important SEO Honesty Note:** Technical readiness (HTTP 200, `index, follow`, clean canonical URL, valid XML sitemap, aligned `robots.txt`) makes eligible public pages **crawlable and indexable**. It does **not** guarantee that Google has already indexed any URL; actual indexing occurs after production deployment and Googlebot crawling/Search Console processing.

---

## 1. Root Causes Identified & Resolved

1. **Next.js 16 `sitemap.ts` Chunk Bug (`id: Promise<string>`):**
   - Previous code checked `typeof id === "number"`, which failed in Next.js 16 because `sitemap({ id })` passes `id` as `Promise<string>` (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-sitemaps.md`).
   - Result: `/sitemap/1.xml` (vendors) and `/sitemap/2.xml` (vehicles) silently fell back to chunk `0`.
   - **Fix:** Awaited `Promise.resolve(props?.id)`, parsed integer `chunkId`, and verified all three chunks locally.
2. **Sitemap vs `robots.txt` Contradiction (`/search`):**
   - `/search` was previously emitted in `sitemap/0.xml` while carrying `noindex, follow`.
   - **Fix:** Removed `/search` from `sitemap/0.xml` and added `/search` + `/search/` to `robots.ts` `Disallow` rules.
3. **Blacktown / Suburb `noindex` Contradiction:**
   - Curated suburb pages (including `/locations/sydney/suburbs/blacktown`) emitted `noindex, follow` whenever no branch had an exact string match on `branches.suburb`, even when Greater Sydney operators served the suburb.
   - **Fix:** Extended `checkVerifiedVendorCoverage()` to check `branch_service_areas` and exclude soft-deleted branches, and updated `evaluateSuburbIndexing()` so published curated suburbs with local OR metro inventory default to `index, follow`.
4. **Private / Auth Routes Missing HTTP `X-Robots-Tag`:**
   - Auth/admin/vendor/customer/messages routes lacked a consistent server-level `X-Robots-Tag: noindex, nofollow` header.
   - **Fix:** Enforced `X-Robots-Tag: noindex, nofollow` in `next.config.ts` `headers()` AND `middleware.ts` (including unauthenticated 307 redirects) AND `<meta name="robots" content="noindex, nofollow">` in route layouts, with strict path boundaries so `/vendors/*` is never blocked.

---

## 2. Live Local HTTP & XML Verification Results (`http://localhost:3005`)

### A. `/robots.txt`
- Status: `200 OK`
- `Allow: /`
- `Disallow:` `/admin/`, `/admin-login`, `/vendor/`, `/auth/`, `/account/`, `/api/`, `/messages/`, `/customer/`, `/search`, `/search/`
- Declares:
  - `Sitemap: https://www.hirecarmarketplace.com.au/sitemap/0.xml`
  - `Sitemap: https://www.hirecarmarketplace.com.au/sitemap/1.xml`
  - `Sitemap: https://www.hirecarmarketplace.com.au/sitemap/2.xml`

### B. Dynamic Sitemap Chunks
| Endpoint | Status | Verified Content |
|---|---|---|
| `/sitemap/0.xml` | `200 OK` | **91 URLs** — static pages, cities, curated suburbs (including `/locations/sydney/suburbs/blacktown`, `/locations/sydney/suburbs/bankstown`), inventory-gated suburb categories (`/locations/sydney/suburbs/bankstown/sedan`), blog articles, categories. Confirmed `/search` is **excluded**. Real `lastmod` timestamps present. |
| `/sitemap/1.xml` | `200 OK` | **5 approved vendors** (`/vendors/sydney-prestige-cars`, `melbourne-drive-co`, `perth-luxury-fleet`, `adelaide-executive-fleet`, `brisbane-coastal-rentals`) with real `updated_at` `lastmod`. |
| `/sitemap/2.xml` | `200 OK` | **7 approved, non-deleted public vehicles** (triple-gated: approved vehicle + approved non-deleted branch + approved org). Confirmed `qa-deleted-branch-camry-2023` (on soft-deleted branch) is **excluded**. |

### C. Route-by-Route Robots & Canonical Matrix
| Route | HTTP Status | `X-Robots-Tag` Header | `<meta name="robots">` | `<link rel="canonical">` |
|---|---|---|---|---|
| `/` | `200 OK` | *(none)* | `index, follow` | `https://www.hirecarmarketplace.com.au` |
| `/locations/sydney` | `200 OK` | *(none)* | `index, follow` | `https://www.hirecarmarketplace.com.au/locations/sydney` |
| `/locations/sydney/suburbs/blacktown` | `200 OK` | *(none)* | `index, follow` | `https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/blacktown` |
| `/locations/sydney/suburbs/bankstown` | `200 OK` | *(none)* | `index, follow` | `https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/bankstown` |
| `/locations/sydney/suburbs/bankstown/sedan` | `200 OK` | *(none)* | `index, follow` | `https://www.hirecarmarketplace.com.au/locations/sydney/suburbs/bankstown/sedan` |
| `/vendors/sydney-prestige-cars` | `200 OK` | *(none)* | `index, follow` | `https://www.hirecarmarketplace.com.au/vendors/sydney-prestige-cars` |
| `/search` | `200 OK` | *(none)* | `noindex, follow` | `https://www.hirecarmarketplace.com.au/search` |
| `/auth/sign-in` | `200 OK` | `noindex, nofollow` | `noindex, nofollow` | — |
| `/account/reset-password` | `200 OK` | `noindex, nofollow` | `noindex, nofollow` | — |
| `/admin` | `200`/`307` | `noindex, nofollow` | `noindex, nofollow` | — |
| `/vendor/dashboard` | `200`/`307` | `noindex, nofollow` | `noindex, nofollow` | — |

### D. Structured Data (JSON-LD)
- Verified `AutoRental` JSON-LD on `/vendors/sydney-prestige-cars` includes `AggregateRating` ONLY when `reviewCount > 0` (`ratingValue: 5`, `reviewCount: 3` with local QA reviews).
- Confirmed unit tests assert `aggregateRating` is completely omitted when `reviewCount === 0` (zero fake ratings).
- Verified `BreadcrumbList` and `FAQPage` schemas on city, suburb, and suburb-category pages.

---

## 3. Production Live Probe Note
Direct CLI probes against `https://www.hirecarmarketplace.com.au/*` returned HTTP `429` (`X-Vercel-Mitigated: challenge` — Vercel Security Checkpoint). No attempt was made to bypass the challenge; live production SEO verification must be performed in an interactive browser or Google Search Console after deployment.
