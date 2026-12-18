# Vercel Preview Final QA Report — Location-Specific Vehicle Types Directory

- **Date:** 2026-12-19
- **QA Mode:** Strictly READ-ONLY (zero source file modifications, zero commits/pushes/merges/deployments, zero DB writes, zero bookings/payments, zero credentials exposed).
- **Feature Branch:** `feature/location-specific-vehicle-types-directory` (PR #42)
- **Commit SHA:** `2ee0edee186279ba91d4003ed891c12faff10406` (`2ee0ede`)
- **Exact Preview URL:** `https://hire-car-git-feature-location-specif-516c39-hire-car-s-projects.vercel.app`
- **Vercel Inspector URL:** `https://vercel.com/hire-car-s-projects/hire-car/3fEwdxA12oxo9SKddkpyupxiZMKq`
- **Production URL (comparison baseline):** `https://www.hirecarmarketplace.com.au/`

---

## 1. Deployment Verification — **PASS**

| Check | Result | Evidence |
|---|---|---|
| Vercel project identity | **PASS** | `hire-car` (`hire-car-s-projects/hire-car`, project ID `prj_zNZyPA1IGHEv8yu0BAnEY9U385fM`) |
| Deployment environment | **PASS** | `Preview` |
| Feature branch | **PASS** | `feature/location-specific-vehicle-types-directory` (confirmed in `vercel inspect --logs`: `Cloning github.com/Hire-car/hire-car (Branch: feature/location-specific-vehicle-types-directory, Commit: 2ee0ede)`) |
| Commit SHA | **PASS** | `2ee0edee186279ba91d4003ed891c12faff10406` (`2ee0ede`, matches PR #42 `headRefOid`) |
| Deployment status | **PASS** | `● Ready` (completed `2026-12-18T19:10:52Z`) |
| Build logs | **PASS** | `Next.js 16.2.6 (Turbopack)`, compiled in 40s, TypeScript finished in 33.7s with 0 errors, `134/134` static pages generated in 20.8s, `Build Completed in /vercel/output [2m]` |
| GitHub CI (`Lint, Typecheck & Test`) | **PASS** | `SUCCESS` (completed `2026-12-18T19:11:38Z`) |
| Runtime errors (`vercel logs`) | **PASS** | `recordsReturned: 0` runtime error logs across `2026-12-18T18:58:27Z` – `19:28:27Z` covering build + 31 authenticated Preview requests |
| Public vs Protected Preview Access | **WARNING** (expected Vercel security config) | Unauthenticated HTTP requests to the Preview URL return `302 -> https://vercel.com/sso-api` → `307 -> /login` (Vercel Deployment Protection / SSO enabled). All Preview HTTP/SSR checks below were executed via the official signed-in Vercel CLI (`adminhirecar`) using `vercel curl --deployment ...` (read-only GET). |

---

## 2. Database Safety Verification — **PASS (Shared Production DB — Read-Only Observed)**

| Check | Result | Evidence |
|---|---|---|
| Environment target mapping (`vercel env ls`, names only — zero values printed) | **PASS** | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are each shared across `Preview, Production`. |
| Supabase project hostname parity | **PASS** | Both Preview SSR HTML and live Production render vehicle assets from the exact same non-secret Supabase hostname: `nympjldhwuozfjawwwfy.supabase.co`. |
| Search backend parity | **PASS** | `TYPESENSE_*` env vars are scoped to `Production` only, so Preview always executes `fallbackDatabaseSearch()` directly against Supabase (identical to `/locations/[city]` in Production because `includeFacets: true` + `city` filter always runs `fallbackDatabaseSearch()`). |
| Database write safety | **PASS** | Zero writes, zero bookings, zero mutations performed. |

---

## 3. Location Page QA (Live Vercel Preview via `vercel curl`) — **PASS**

Tested 6 live Preview city pages (the 4 required cities plus Adelaide and Gold Coast):

| URL | HTTP | Redirect | Cache | H1 | Eligible Listings | Directory Count | Old Heading Absent | Rendered Vehicle Types (Exact Order) | Result |
|---|---|---|---|---|---|---|---|---|---|
| `/locations/sydney` | `200` | `none` | `PRERENDER` | `Car hire in Sydney, Australia` | `97` | `1` | Yes | **9 links:** Van (41), SUV (16), Luxury (12), Sedan (10), Hatchback (8), Ute (4), Minibus (2), Sports car (2), Truck (2) — sum = `97` | **PASS** |
| `/locations/melbourne` | `200` | `none` | `PRERENDER` | `Car hire in Melbourne, Australia` | `51` | `1` | Yes | **7 links:** SUV (24), Sedan (13), Ute (5), Hatchback (3), Luxury (2), People mover (2), Van (2) — sum = `51` | **PASS** |
| `/locations/brisbane` | `200` | `none` | `PRERENDER` | `Car hire in Brisbane, Australia` | `0` | `0` | Yes | *(Hidden cleanly — 0 eligible inventory)* | **PASS** |
| `/locations/perth` | `200` | `none` | `PRERENDER` | `Car hire in Perth, Australia` | `6` | `1` | Yes | **4 links:** SUV (3), Hatchback (1), Sedan (1), Ute (1) — sum = `6` | **PASS** |
| `/locations/adelaide` | `200` | `none` | `PRERENDER` | `Car hire in Adelaide, Australia` | `0` | `0` | Yes | *(Hidden cleanly — 0 eligible inventory)* | **PASS** |
| `/locations/gold-coast` | `200` | `none` | `PRERENDER` | `Car hire in Gold Coast, Australia` | `24` | `1` | Yes | **5 links:** SUV (9), People mover (7), Hatchback (4), Sedan (3), Minibus (1) — sum = `24` | **PASS** |

- All 6 pages returned `canonical = https://www.hirecarmarketplace.com.au/locations/<city>`, `robots = index, follow`, `duplicateCount = 0`, and `hasOldHeading = false`.

---

## 4. Category URL QA (All 25 Generated + Required Preview URLs) — **PASS**

Every single one of the **25** category links generated across the 6 Preview cities (including all 4 explicitly required URLs marked with ★) was verified directly on the Preview deployment:

| URL | HTTP | Redirect | Canonical | Robots | Title | Results (Cards / Desc Count) | Empty / Brand Fallback | Status |
|---|---|---|---|---|---|---|---|---|
| ★ `/locations/sydney/suv` | `200` | `none` | `.../locations/sydney/suv` | `index, follow` | `SUV Hire Sydney (From $48/day) \| Hire Car \| HireCar Marketplace` | `16` cards (`Find 16 SUV`) | `false` / `false` | **PASS** |
| ★ `/locations/melbourne/suv` | `200` | `none` | `.../locations/melbourne/suv` | `index, follow` | `SUV Hire Melbourne (From $38/day) \| Hire Car \| HireCar Marketplace` | `24` cards (`Find 24 SUV`) | `false` / `false` | **PASS** |
| ★ `/locations/melbourne/luxury` | `200` | `none` | `.../locations/melbourne/luxury` | `index, follow` | `Luxury Hire Melbourne (From $46/day) \| Hire Car \| HireCar Marketplace` | `2` cards (`Find 2 Luxury`) | `false` / `false` | **PASS** |
| ★ `/locations/melbourne/sedan` | `200` | `none` | `.../locations/melbourne/sedan` | `index, follow` | `Sedan Hire Melbourne (From $25/day) \| Hire Car \| HireCar Marketplace` | `13` cards (`Find 13 Sedan`) | `false` / `false` | **PASS** |
| `/locations/sydney/van` | `200` | `none` | `.../locations/sydney/van` | `index, follow` | `Van Hire Sydney (From $36/day) \| Hire Car \| HireCar Marketplace` | `24` cards page 1 (`Find 41 Van`) | `false` / `false` | **PASS** |
| `/locations/sydney/luxury` | `200` | `none` | `.../locations/sydney/luxury` | `index, follow` | `Premium & Luxury Car Hire Sydney - BMW,Ferrari , AUDI` | `12` cards (custom Sydney Luxury meta) | `false` / `false` | **PASS** |
| `/locations/sydney/sedan` | `200` | `none` | `.../locations/sydney/sedan` | `index, follow` | `Sedan Hire Sydney (From $42/day) \| Hire Car \| HireCar Marketplace` | `10` cards (`Find 10 Sedan`) | `false` / `false` | **PASS** |
| `/locations/sydney/hatchback` | `200` | `none` | `.../locations/sydney/hatchback` | `index, follow` | `Hatchback Hire Sydney (From $28/day) \| Hire Car \| HireCar Marketplace` | `8` cards (`Find 8 Hatchback`) | `false` / `false` | **PASS** |
| `/locations/sydney/ute` | `200` | `none` | `.../locations/sydney/ute` | `index, follow` | `Ute Hire Sydney (From $68/day) \| Hire Car \| HireCar Marketplace` | `4` cards (`Find 4 Ute`) | `false` / `false` | **PASS** |
| `/locations/sydney/minibus` | `200` | `none` | `.../locations/sydney/minibus` | `index, follow` | `Minibus Hire Sydney (From $145/day) \| Hire Car \| HireCar Marketplace` | `2` cards (`Find 2 Minibus`) | `false` / `false` | **PASS** |
| `/locations/sydney/sports-car` | `200` | `none` | `.../locations/sydney/sports-car` | `index, follow` | `Sports Car Hire Sydney, Compare Prices & Features (2026) \| HireCar Marketplace` | `2` cards (`Find 2 Sports car`) | `false` / `false` | **PASS** |
| `/locations/sydney/truck` | `200` | `none` | `.../locations/sydney/truck` | `index, follow` | `Truck Hire Sydney (From $140/day) \| Hire Car \| HireCar Marketplace` | `2` cards (`Find 2 Truck`) | `false` / `false` | **PASS** |
| `/locations/melbourne/ute` | `200` | `none` | `.../locations/melbourne/ute` | `index, follow` | `Ute Hire Melbourne (From $45/day) \| Hire Car \| HireCar Marketplace` | `5` cards (`Find 5 Ute`) | `false` / `false` | **PASS** |
| `/locations/melbourne/hatchback` | `200` | `none` | `.../locations/melbourne/hatchback` | `index, follow` | `Hatchback Hire Melbourne (From $37/day) \| Hire Car \| HireCar Marketplace` | `3` cards (`Find 3 Hatchback`) | `false` / `false` | **PASS** |
| `/locations/melbourne/people-mover` | `200` | `none` | `.../locations/melbourne/people-mover` | `index, follow` | `People mover Hire Melbourne (From $48/day) \| Hire Car \| HireCar Marketplace` | `2` cards (`Find 2 People mover`) | `false` / `false` | **PASS** |
| `/locations/melbourne/van` | `200` | `none` | `.../locations/melbourne/van` | `index, follow` | `Van Hire Melbourne (From $36/day) \| Hire Car \| HireCar Marketplace` | `2` cards (`Find 2 Van`) | `false` / `false` | **PASS** |
| `/locations/perth/suv` | `200` | `none` | `.../locations/perth/suv` | `index, follow` | `SUV Hire Perth (From $49/day) \| Hire Car \| HireCar Marketplace` | `3` cards (`Find 3 SUV`) | `false` / `false` | **PASS** |
| `/locations/perth/hatchback` | `200` | `none` | `.../locations/perth/hatchback` | `index, follow` | `Hatchback Hire Perth (From $35/day) \| Hire Car \| HireCar Marketplace` | `1` card (`Find 1 Hatchback`) | `false` / `false` | **PASS** |
| `/locations/perth/sedan` | `200` | `none` | `.../locations/perth/sedan` | `index, follow` | `Sedan Hire Perth (From $89/day) \| Hire Car \| HireCar Marketplace` | `1` card (`Find 1 Sedan`) | `false` / `false` | **PASS** |
| `/locations/perth/ute` | `200` | `none` | `.../locations/perth/ute` | `index, follow` | `Ute Hire Perth (From $85/day) \| Hire Car \| HireCar Marketplace` | `1` card (`Find 1 Ute`) | `false` / `false` | **PASS** |
| `/locations/gold-coast/suv` | `200` | `none` | `.../locations/gold-coast/suv` | `index, follow` | `SUV Hire Gold Coast (From $60/day) \| Hire Car \| HireCar Marketplace` | `9` cards (`Find 9 SUV`) | `false` / `false` | **PASS** |
| `/locations/gold-coast/people-mover` | `200` | `none` | `.../locations/gold-coast/people-mover` | `index, follow` | `People mover Hire Gold Coast (From $90/day) \| Hire Car \| HireCar Marketplace` | `7` cards (`Find 7 People mover`) | `false` / `false` | **PASS** |
| `/locations/gold-coast/hatchback` | `200` | `none` | `.../locations/gold-coast/hatchback` | `index, follow` | `Hatchback Hire Gold Coast (From $152/day) \| Hire Car \| HireCar Marketplace` | `4` cards (`Find 4 Hatchback`) | `false` / `false` | **PASS** |
| `/locations/gold-coast/sedan` | `200` | `none` | `.../locations/gold-coast/sedan` | `index, follow` | `Sedan Hire Gold Coast (From $120/day) \| Hire Car \| HireCar Marketplace` | `3` cards (`Find 3 Sedan`) | `false` / `false` | **PASS** |
| `/locations/gold-coast/minibus` | `200` | `none` | `.../locations/gold-coast/minibus` | `index, follow` | `Minibus Hire Gold Coast (From $120/day) \| Hire Car \| HireCar Marketplace` | `1` card (`Find 1 Minibus`) | `false` / `false` | **PASS** |

- **25/25 PASS** — zero 404s, zero redirect chains, zero empty states, zero `BrandCityPage` fallbacks, 100% canonical match.

---

## 5. Inventory & Taxonomy Verification — **PASS**

| Rule | Result | Evidence |
|---|---|---|
| Zero-inventory categories hidden | **PASS** | Sydney hides 5 zero-inventory categories; Melbourne hides 7; Perth hides 10; Gold Coast hides 9; Brisbane & Adelaide hide the entire directory (`directoryCount = 0`). |
| Category counts ordered highest-first | **PASS** | Verified exact descending order on Preview: Sydney (`41, 16, 12, 10, 8, 4, 2, 2, 2`), Melbourne (`24, 13, 5, 3, 2, 2, 2`), Gold Coast (`9, 7, 4, 3, 1`), Perth (`3, 1, 1, 1`). |
| `Sports` maps to `Sports car` → `/sports-car` | **PASS** | Preview `/locations/sydney` renders `Sports car hire in Sydney` → `/locations/sydney/sports-car` (2 cards, `Sports Car Hire Sydney` page), zero `/sports` link emitted. |
| No invalid categories appear | **PASS** | All 25 links match canonical `VEHICLE_CATEGORIES` slugs; sum of rendered category counts equals 100% of each city's total eligible listings (`97/97`, `51/51`, `24/24`, `6/6`). |
| Deleted vehicles, deleted branches & expired vendors excluded | **PASS** | Enforced by `searchVehicles()` (`fallbackDatabaseSearch` + `getActiveSubscribedOrgIds`), verified in automated unit tests (`location-vehicle-types-directory.test.tsx`, Test 1/5/6/7/8) and local Docker DB QA (deleted-branch Adelaide Sedan excluded, suspended Sydney Sedan excluded). Live Preview DB rows are not mutated in read-only QA. |

---

## 6. Design QA (Responsive Layout, Expansion Fixture & Console Checks)

| Check | Result | Evidence |
|---|---|---|
| Direct unauthenticated Playwright load of Vercel Preview URL | **NOT MEASURED** (blocked by Vercel SSO Deployment Protection) | Unauthenticated Chromium requests to `https://hire-car-git-feature-location-specif-516c39-hire-car-s-projects.vercel.app` redirect to `https://vercel.com/login` (`302 -> sso-api`). We did not bypass Deployment Protection in the browser; owner can visually eyeball the Preview URL directly in their Vercel-signed-in browser. |
| 8-viewport responsive matrix (`1440, 1280, 1024, 768, 430, 390, 360, 320`) on identical commit `2ee0ede` production build (`next start`) | **PASS** | Verified exact computed columns: `1440/1280/1024` = **5 cols**, `768` = **3 cols**, `430/390` = **2 cols** (`44px` touch targets), `360/320` = **1 col** (`44px` touch targets); `scrollWidth <= innerWidth` on all 8 viewports; zero React/hydration console errors. |
| `Show more` / `Show less` expansion with >10 categories (Test Fixture) | **PASS** | Actual Preview max categories per city is **9** (Sydney, `hasShowMore: false` — button correctly hidden when `<= 10`). Per Section 6 instructions, validated >10-category expansion via the 14-category test fixture in `src/__tests__/location-vehicle-types-directory.test.tsx` (Test 11/12/14/18): 10 visible initially → click `Show more` reveals all 14 (`aria-expanded="true"`) → click `Show less` collapses to 10 (`aria-expanded="false"`), zero console errors. |
| Visual screenshots (archived outside repository) | **PASS** | Before (live prod 14-pill block) & After (commit `2ee0ede` production build): `vehicle-types-before-sydney-1440.png`, `vehicle-types-after-sydney-1440.png`, `vehicle-types-before-sydney-390.png`, `vehicle-types-after-sydney-390.png` in `C:\Users\yadav\.gemini\antigravity\brain\22de9e38-6b18-4fd5-842a-7bb5a406689e\`. |

---

## 7. SEO QA (Live Preview SSR HTML) — **PASS**

| Check | Result | Evidence |
|---|---|---|
| Category links present in raw server-rendered HTML (no JS required) | **PASS** | All 25 links across Sydney, Melbourne, Perth, and Gold Coast were extracted directly from raw `vercel curl` SSR HTML inside `<nav aria-label="Vehicle types in {City}"><ul><li><a href="...">`. |
| Canonical city/category routes | **PASS** | 25/25 links point to exact canonical `/locations/[citySlug]/[categorySlug]` routes matching each destination's `<link rel="canonical">`. |
| Zero duplicate links | **PASS** | `duplicateCount = 0` on every tested city page. |
| Zero missing / empty destinations | **PASS** | 25/25 destinations return HTTP `200` with real vehicles (`renderedVehicleCards >= 1`, `hasEmptyState = false`). |
| Existing SEO config untouched | **PASS** | `robots.ts`, `sitemap.ts`, `guards.ts`, and canonical policies untouched. |

---

## 8. Production Comparison (`https://www.hirecarmarketplace.com.au/locations/sydney`) — **PASS**

Inspected live Production `/locations/sydney` in Playwright (`1440×900`, strictly read-only):

| Component | Production State | Result |
|---|---|---|
| Header logo | `140×40` (PR #41 refinement intact) | **PASS** |
| Vehicle cards | 24 cards rendered cleanly (`data-testid="vehicle-card-image-frame"`) | **PASS** |
| Location filter bar (`#location-results`) | Present and unchanged | **PASS** |
| Old category block (`Browse Vehicle Categories in Sydney`) | Still present (`hasOld: true`, `hasNew: false`) — confirms Production is untouched | **PASS** |
| `Explore Car Hire in Australia` (`SeoCrossLinkingMatrix`) | Present and unchanged | **PASS** |
| `SiteFooter` | Present and unchanged | **PASS** |
| Booking/enquiry flows | Untouched (no mutations performed) | **PASS** |

---

## 9. Outstanding Issues & Notes

1. **Vercel Deployment Protection on Preview (`NOT MEASURED` in unauthenticated browser):** Because Preview requires Vercel SSO login for browser sessions, direct interactive browser inspection of the Preview URL was not run via unauthenticated Playwright. All 6 Preview city pages + all 25 Preview category URLs + runtime logs were fully verified via official `vercel curl` / `vercel logs` (`adminhirecar`), and the 8-viewport Playwright visual/layout QA was verified on the exact same commit `2ee0ede` production build (`next start`). **Recommended quick owner check:** Open `https://hire-car-git-feature-location-specif-516c39-hire-car-s-projects.vercel.app/locations/sydney` in your signed-in browser to eyeball the 9-link Turo-style grid in place.
2. **Pre-existing `src/lib/seo/discovery.ts` `"Sports"` vs `"sports-car"` issue (out of scope for PR #42):** Already documented in PR #42 description for a separate follow-up PR; does not affect the new Vehicle Types directory (which already emits `/locations/sydney/sports-car`).
3. **Preview shares Production Supabase:** Confirmed read-only; no writes were made, and any future interactive form/booking QA on Preview should be avoided unless a staging Supabase project is attached to the Preview environment.

---

## Final Verdict

**PREVIEW IS READY FOR OWNER REVIEW.** All verified Preview SSR, inventory, taxonomy, canonical, SEO, runtime log, build, CI, and Production-integrity checks **PASSED** with zero regressions. Stopped here without merging or deploying.

---

## Addendum — Generic `"Car"` Vehicle-Type Audit & Hardening

Following owner feedback regarding generic `"Car"`, we audited the canonical taxonomy, raw national & per-city `facetCounts.category`, SSR HTML, and visible text across Preview:

1. **Canonical Taxonomy (`src/lib/seo/categories.ts`):** Confirmed 14 exact categories (`Luxury`, `SUV`, `People mover`, `Sedan`, `Van`, `Ute`, `Hatchback`, `Convertible`, `Coupe`, `Wagon`, `Sports car`, `Minibus`, `Truck`, `Campervan`). Generic `"Car"` is **not** a canonical category.
2. **Live Preview `facetCounts.category` (all 183 active vehicles nationally via `/api/search?perPage=1`):** `SUV (52)`, `Van (43)`, `Sedan (28)`, `Hatchback (19)`, `Luxury (14)`, `People mover (10)`, `Ute (10)`, `Minibus (3)`, `Sports car (2)`, `Truck (2)` (sum = `183/183`). Zero active listings currently carry `category = "Car"`, and zero `"Car"` links were emitted inside `LocationVehicleTypesDirectory` on Sydney, Melbourne, Brisbane, Perth, Adelaide, or Gold Coast.
3. **Code Hardening Applied (strictly within PR #42 scope, zero filter/search/DB changes):**
   - Added explicit `EXCLUDED_GENERIC_CATEGORIES` guard (`"car"`, `"cars"`, `"generic car"`, `"standard car"`, `"vehicle"`, `"vehicles"`) inside `resolveCanonicalVehicleCategory()` (`src/lib/locations/vehicle-types-directory.ts`) so generic `"Car"` is always rejected and **never** remapped to Sedan, SUV, or any other category.
   - Aligned the `/locations/[city]` hero quick-category strip (`src/app/(public)/locations/[city]/page.tsx`) to derive its top-4 categories from canonical `vehicleTypeItems` rather than raw `facetCounts.category`, preventing generic `"Car"` or unnormalized `"Sports"` from ever leaking into the hero strip.
   - Added Test #19 in `src/__tests__/location-vehicle-types-directory.test.tsx` verifying generic `"Car"` / `"car"` / `"Cars"` exclusion in both `buildLocationVehicleTypeItems`, SSR `renderToStaticMarkup`, and rendered DOM while preserving `"Sports"` → `"Sports car"` (`/sports-car`) and all valid categories.
4. **Transparent Note on Other Copy Containing the Word "Car" (Untouched per Strict Scope):**
   - `LocationVehicleTypesDirectory` uses canonical `"Luxury car hire in {City}"` and `"Sports car hire in {City}"`.
   - Suburb pages (`/locations/sydney/suburbs/blacktown`, untouched) render `SuburbCategoryBanners` (`src/components/locations/suburb-category-banners.tsx:27`), where the `Sedan` banner card title currently reads `"Car Hire in Blacktown"`. If that suburb banner label was the `"Car"` label noticed during review, please confirm and we can address it in a targeted follow-up.

