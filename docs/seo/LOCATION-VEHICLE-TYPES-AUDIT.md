# Phase A Read-Only Audit: Location-Specific Vehicle Types Directory

- **Date:** 2026-12-19
- **Scope:** Phase A read-only audit only (zero application source files modified).
- **Target Feature:** Turo-inspired, inventory-gated, location-specific Vehicle Types directory replacing the existing show-all category block on `src/app/(public)/locations/[city]/page.tsx`.
- **Design Read (`design-taste-frontend`):** *Reading this as: inventory-gated SEO discovery directory inside a consumer car-hire marketplace location page, with a calm, Turo-inspired minimalist text-link language, leaning toward existing Hire Car Marketplace Tailwind v4 design tokens (`#c04505`/`#ea580c`, `slate-*`, `Outfit`) and zero decorative card bloat.*

---

## 1. Repository and Base-Commit Verification

> **BASE COMMIT DISCREPANCY — CONFIRM BEFORE PHASE B**
> - **Expected base commit in prompt:** `513930c` (`fix(admin-reviews): remove fragile PostgREST joins and add multi-tier fallback (#40)`).
> - **Actual `HEAD` on `master` / `origin/master`:** `9401726` (`fix(header): slightly reduce logo size for premium nav proportions (#41)`).
> - **Verification:** `git cat-file -t 513930c` returns `commit`, and `git merge-base --is-ancestor 513930c HEAD` exits `0`. Commit `513930c` is `HEAD~1`.
> - **Why this matters:** Non-Negotiable Rules #6 ("Preserve the logo fixes") and #8 ("Do not revert previous merged commits") require preserving `9401726`. Branching from `513930c` would drop PR #41's merged header logo fix.
> - **Recommendation:** Branch `feature/location-specific-vehicle-types-directory` from **`9401726` (latest `master`)** once Phase A is approved. Do not reset or revert to `513930c`.

Recent `master` history (`git log -5 --oneline`):
- `9401726` `fix(header): slightly reduce logo size for premium nav proportions (#41)`
- `513930c` `fix(admin-reviews): remove fragile PostgREST joins and add multi-tier fallback (#40)`
- `bb62701` `feat(seo,reviews,vendor): add SEO auto-indexing, review management & carousel, suburb/location polish, and vendor digital card (#39)`
- `7cec182` `feat(polish): upgrade header logo sizing, unify VehicleCardImageFrame, live-by-default listings, and optional ABN (#38)`
- `ee04db6` `fix(admin): remove ghost plans, add optional expiry date to manual plan assignment (#36)`

---

## 2. Current Git Branch and Working-Tree Status

- **Current branch (`git branch --show-current`):** `master`
- **Working tree (`git status --short`):**
  - `?? vehicle-card-clean-white.png` (pre-existing untracked reference asset — preserved untouched)
  - No modified tracked files prior to writing this audit report.
- **Implementation branch (`feature/location-specific-vehicle-types-directory`):** Does **not** exist yet (to be created in Phase B only after explicit approval).
- **Local runtime dependencies verified (`package.json`):** `next@16.2.6`, `react@19.2.4`, `tailwindcss@4`, `vitest@4.1.7`, `typescript@5`, `lucide-react@1.16.0`, `typesense@3.0.6`, `@supabase/supabase-js@2.106.2`. No new packages needed.

---

## 3. Exact Canonical Taxonomy (`src/lib/seo/categories.ts`)

Single source of truth: `VEHICLE_CATEGORIES` in `src/lib/seo/categories.ts:1-16` (14 entries), with `CATEGORY_SLUG_MAP` (`:20-35`) and `CATEGORY_TO_SLUG` (`:37-52`).

| # | Display Name (`VehicleCategory`) | Canonical Slug (`categoryToSlug`) | City/Category Destination | Indexability Rule |
|---|---|---|---|---|
| 1 | `Luxury` | `luxury` | `/locations/[citySlug]/luxury` | `cityCategoryRobots(total)` (`index: true, follow: true`); sitemap gated by `isIndexableCityCategory(count)` (`count >= 0`, only combos with `count >= 1` exist in `getCityCategoryCombos()`) |
| 2 | `SUV` | `suv` | `/locations/[citySlug]/suv` | Same |
| 3 | `People mover` | `people-mover` | `/locations/[citySlug]/people-mover` | Same |
| 4 | `Sedan` | `sedan` | `/locations/[citySlug]/sedan` | Same |
| 5 | `Van` | `van` | `/locations/[citySlug]/van` | Same |
| 6 | `Ute` | `ute` | `/locations/[citySlug]/ute` | Same |
| 7 | `Hatchback` | `hatchback` | `/locations/[citySlug]/hatchback` | Same |
| 8 | `Convertible` | `convertible` | `/locations/[citySlug]/convertible` | Same |
| 9 | `Coupe` | `coupe` | `/locations/[citySlug]/coupe` | Same |
| 10 | `Wagon` | `wagon` | `/locations/[citySlug]/wagon` | Same |
| 11 | `Sports car` | `sports-car` | `/locations/[citySlug]/sports-car` | Same |
| 12 | `Minibus` | `minibus` | `/locations/[citySlug]/minibus` | Same |
| 13 | `Truck` | `truck` | `/locations/[citySlug]/truck` | Same |
| 14 | `Campervan` | `campervan` | `/locations/[citySlug]/campervan` | Same |

**Critical Database Taxonomy Discrepancy Found (Local DB Evidence):**
- Running a read-only `SELECT category, COUNT(*) FROM public.vehicles GROUP BY category` against local Docker DB `supabase_db_Carhire` returned: `Sedan (5)`, `SUV (3)`, **`Sports (2)`**, `Wagon (1)`.
- Notice `"Sports"` is **not** in `VEHICLE_CATEGORIES` (canonical is `"Sports car"`, slug `"sports-car"`).
- `src/lib/search/filter-engine.ts:528-535` (`categoryMatches`) already handles this alias: when `selectedCategory` is `"Sports car"`, `vCat.includes("sports")` matches `"Sports"` vehicles.
- **Risk if unnormalized:** Calling `categoryToSlug("Sports")` yields `"sports"`, which fails `isCategorySlug("sports")` (`src/lib/seo/categories.ts:62-68` returns `false`), causing `/locations/sydney/sports` to fall through to `BrandCityPage` (searching `make: "Sports"` → 0 vehicles / broken destination!).
- **Resolution in Phase B:** Map raw inventory category values through canonical taxonomy matching (matching `filter-engine.ts`'s `categoryMatches` rules: case-insensitive canonical match + `"sports"` → `"Sports car"`) and aggregate counts into canonical `VehicleCategory` keys only. Drop any unrecognized non-canonical string whose slug fails `isCategorySlug()`. Never invent new slugs.

---

## 4. Exact Existing Vehicle-Type Directory Component

- **Location:** Inline JSX inside `src/app/(public)/locations/[city]/page.tsx:365-382` (NOT a shared component yet).
- **Heading:** `Browse Vehicle Categories in {displayCity}` (`<h3>` at line 367-369).
- **Parent Section:** Inside `{total > 0 && (<section ...>)}` (`src/app/(public)/locations/[city]/page.tsx:347-407`), immediately below `<SydneyContent />` / `seoParagraphs` and above `Popular {displayCity} Suburbs` (`:385-404`).
- **Related Hero Quick-Links (do NOT confuse with the directory):** Lines `101-110` and `200-217` render up to 4 top facet categories as inline filter links (`/locations/${slug}?type=...#location-results`) inside the hero trust strip. Those are hero filter pills, not the category directory; keep them untouched.

---

## 5. Existing Show-All-Categories Behaviour & Global Directory Audit

### Existing Location-Page Block (`src/app/(public)/locations/[city]/page.tsx:365-382`)
- Iterates unconditionally over all 14 `VEHICLE_CATEGORIES` regardless of whether the city has any eligible vehicles in those categories.
- Renders pill links (`rounded-full border`) with a trailing `ChevronRight` icon.
- Even if Sydney only has Sedan, SUV, and Sports cars, it still renders links to `Campervan hire in Sydney`, `Truck hire in Sydney`, `Minibus hire in Sydney`, `Convertible hire in Sydney`, etc., sending users and Googlebot to empty category pages (`No Campervan vehicles in Sydney yet`).
- Link text currently uses `{cat === "Luxury" || cat === "SUV" ? `${cat} car` : cat} hire in {displayCity}` — note `"SUV car hire in Sydney"` is awkward Australian English (should be `"SUV hire in Sydney"` and `"Luxury car hire in Sydney"`).

### Shared Global Directory Audit (READ-ONLY — MUST REMAIN UNCHANGED)
1. **`SeoCrossLinkingMatrix` (`src/components/pseo/seo-cross-linking-matrix.tsx:1-94`):**
   - Rendered at the bottom of `locations/[city]/page.tsx:432` as `<SeoCrossLinkingMatrix currentCity={displayCity} />`.
   - Renders the 4-column `Explore Car Hire in Australia` section: Top Locations, Vehicle Types, Airport Car Hire, Specialty Hire.
   - **Interaction note:** Column 2 (`:48-60`) currently iterates all 14 `VEHICLE_CATEGORIES` for national links (`/categories/[slug]`) and also outputs a sub-link `↳ in {currentCity}` (`/locations/[citySlug]/[categorySlug]`) when `currentCity` is passed.
   - Per strict scope rules (*"The shared four-column `Explore Car Hire in Australia` directory must remain unchanged"*), we will **NOT** modify `SeoCrossLinkingMatrix` in Phase B. We flag this duplication honestly for the future global-directory task.
2. **`SiteFooter` (`src/components/site-footer.tsx:1-211`):**
   - Renders newsletter signup, brand column, 6 hardcoded `popularLocations` links, and 4 static nav columns (Product, Company, Legal, Support). Contains no vehicle category links. Remains completely untouched.

---

## 6. Current City/Category Routes (`src/app/(public)/locations/[city]/[segment]/page.tsx`)

- **Route pattern:** `/locations/[city]/[segment]` (`src/app/(public)/locations/[city]/[segment]/page.tsx:231-243`).
- **Dispatch logic (`:238-242`):**
  - If `isCategorySlug(segment)` is `true` → renders `<CityCategoryHub citySlug={city.toLowerCase()} categorySlug={segment.toLowerCase()} />` (`src/components/pseo/city-category-hub.tsx:28-205`).
  - Otherwise → falls back to `<BrandCityPage city={city.toLowerCase()} segment={segment.toLowerCase()} />` (`:99-229`).
- **HTTP status & redirects:**
  - All 14 canonical `categorySlug` values return HTTP `200` with no redirect chains.
  - Non-canonical slugs (e.g., `/locations/sydney/sports` instead of `/locations/sydney/sports-car`) silently render `BrandCityPage` with 0 vehicles (`EmptyState`), **not** `CityCategoryHub` — proving why canonical slug normalization is mandatory.
- **Canonical URLs (`:78`):** `alternates: { canonical: "/locations/${city}/${segment}" }` (lowercase normalized when links use `cityToSlug()` and `categoryToSlug()`).
- **Indexability guards (`src/lib/seo/guards.ts:7-9, 23-25`, `src/lib/seo/constants.ts:3-8`):**
  - `cityCategoryRobots(total)` currently returns `{ index: true, follow: true }` unconditionally (`THIN_PAGE_THRESHOLDS.cityCategory = 0`).
  - Because empty city/category routes are NOT auto-noindexed, linking to zero-inventory categories directly exposes thin/empty pages to Googlebot — reinforcing why inventory-gating the directory is essential.
- **Results behavior (`city-category-hub.tsx:34-38`):** Queries `searchVehicles("", { city: searchCity, category }, { page: 1, perPage: 24 })`. Because `CityCategoryHub` uses `searchVehicles`, any category backed by `searchVehicles().facetCounts.category` (normalized to canonical `VehicleCategory`) is guaranteed to have `total >= 1` matching vehicles on the destination page!
- **Pre-existing city-category pages with special copy (`city-category-hub.tsx:154-172`):** `/locations/sydney/sports-car`, `/locations/sydney/van`, `/locations/sydney/luxury` render dedicated Sydney editorial blocks when `slugToCategory` resolves them.

---

## 7. Category & City Slug Helpers

- **`categoryToSlug(category)`** (`src/lib/seo/categories.ts:54-60`): Looks up `CATEGORY_TO_SLUG[category]` for canonical values, falls back to `category.toLowerCase().replace(/\s+/g, "-")`.
- **`slugToCategory(slug)`** (`src/lib/seo/categories.ts:62-64`): Exact lookup in `CATEGORY_SLUG_MAP` (14 canonical slugs only).
- **`isCategorySlug(segment)`** (`src/lib/seo/categories.ts:66-68`): Returns `slugToCategory(segment) !== null`.
- **`isValidCategory(category)`** (`src/lib/seo/categories.ts:70-72`): Exact membership check in `VEHICLE_CATEGORIES`.
- **`cityToSlug(city)`** (`src/lib/seo/slugs.ts:3-9`): `city.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "")`.
- **`getCityMeta(slug)`** (`src/lib/seo/slugs.ts:29-38`): Resolves canonical `{ title, state, description, slug }` from `CITY_META_OVERRIDES` (`src/lib/seo/constants.ts:11-87`) or title-cases decoded slug.

All links in Phase B will use `cityToSlug(displayCity)` (or canonical route `slug` validated via `cityToSlug`) and `categoryToSlug(canonicalCategory)` — zero competing slug helpers.

---

## 8. Full Inventory Source Comparison

We compared the two existing inventory sources side-by-side:

| Criterion | Source A: `searchVehicles("", { city: searchCity }, { page: 1, perPage: 24, includeFacets: true }).facetCounts.category` (`src/lib/search/typesense.ts:168-186, 352-616` + `filter-engine.ts:740-888`) | Source B: `getCityCategoryCombos()` (`src/lib/seo/discovery.ts:38-74, 211-254`) |
|---|---|---|
| **Already executed on `/locations/[city]`?** | **Yes** — already called on `locations/[city]/page.tsx:87`! **Zero extra DB queries.** | No — would add an extra call (`getCityCategoryCombos()` is not currently called on `locations/[city]/page.tsx`). |
| **Execution path** | Because `n.locations.length > 0` (`city` filter) AND `includeFacets: true`, `typesense.ts:184` **always** runs authoritative `fallbackDatabaseSearch()` against Supabase (never stale Typesense). | Queries Supabase via `getCachedApprovedVehiclesWithBranches` wrapped in `unstable_cache` (`revalidate: 3600`). |
| **Covers full city inventory (not just page 1 / 24 items)?** | **Yes** — `computeFacetCounts(allEligibleVehicles, filters, query)` (`typesense.ts:608`) counts across ALL matching vehicles (up to `.limit(2000)` DB rows), NOT `pagedVehicles` (24). | **Yes** — scans all approved vehicles returned by Supabase (subject to PostgREST default max rows, typically 1,000 unless paginated). |
| **Vehicle eligibility filters** | `status = 'approved'`, `is_deleted !== true`, `is_public !== false` (`typesense.ts:431, 470-475`). | `status = 'approved'`, `is_deleted !== true`, `is_public !== false` (`discovery.ts:46, 58-64`). |
| **Branch eligibility filters** | `branches!inner` `status = 'approved'`, `branches.is_deleted !== true` (`typesense.ts:433, 473`). | `branches!inner` `status = 'approved'`, `branches.is_deleted !== true` (`discovery.ts:47, 62`). |
| **Organization eligibility filters** | `organizations!inner` `status = 'approved'` (`typesense.ts:432`). | `organizations!inner` `status = 'approved'` (`discovery.ts:48, 63`). |
| **Subscription enforcement** | Calls `getActiveSubscribedOrgIds(supabase, searchOrgIds)` (`typesense.ts:482`). | Calls `getActiveSubscribedOrgIds(supabase, orgIds)` (`discovery.ts:66`). |
| **Deduplication** | Calls `dedupeVehiclesById()` (`typesense.ts:513`, `filter-engine.ts:745`). | Relies on SQL PK uniqueness; no explicit dedupe. |
| **Location matching parity with `/locations/[city]` & `/locations/[city]/[category]`** | **100% exact parity** — uses `branchMatchesLocationSelection` (`filter-engine.ts:616`), matching `city`, `suburb`, and `service_suburbs`, which is the exact same function used by both `/locations/[city]` and `CityCategoryHub` (`/locations/[city]/[segment]`). | Matches **only** `branch.city.toLowerCase()` (`discovery.ts:237`). A branch in e.g. `city: "Liverpool"` with `service_suburbs: ["Sydney"]` appears on `/locations/sydney` and `/locations/sydney/suv` via `searchVehicles`, but would be missed by `getCityCategoryCombos()`. |
| **Staleness / cache behavior** | Fresh per page render / ISR cycle (`revalidate = 3600`, invalidated by `revalidatePath("/locations/[city]", "page")`). No separate nested `unstable_cache` layer that could drift from the vehicles rendered on the same page. | Cached separately in `unstable_cache(["approved-vehicles-branches-v2"], { revalidate: 3600, tags: ["vehicles", "branches", "seo-discovery", "public"] })`. |
| **Raw non-canonical category values** | Emits raw `v.category` keys (e.g., `"Sports"`). Needs canonical normalization helper. | Also emits raw `v.category` keys (e.g., `"Sports"`). Same normalization needed. |

---

## 9. Chosen Inventory Source and Justification

**Selected Source:** **`facetCounts.category` from `searchVehicles("", { city: searchCity }, { page: 1, perPage: 24, includeFacets: true })`** (already fetched on `src/app/(public)/locations/[city]/page.tsx:86-90`), normalized through a dedicated pure helper against `VEHICLE_CATEGORIES`.

**Justification:**
1. **Zero extra database queries:** `locations/[city]/page.tsx:87` already calls `searchVehicles` with `includeFacets: true` and receives `facetCounts.category`.
2. **Full-city coverage:** `computeFacetCounts()` (`src/lib/search/filter-engine.ts:740-888`) aggregates over `allEligibleVehicles` (the complete city match set, up to 2,000 rows), **not** the paginated 24-item `vehicles` slice (`src/lib/search/typesense.ts:607-608`).
3. **Strict visibility & subscription enforcement:** Because `city` filter triggers `requiresAuthoritativeDbFiltering` (`typesense.ts:144-161, 184`) and `includeFacets` is `true`, `searchVehicles` always runs `fallbackDatabaseSearch()`, enforcing `vehicles.status='approved'`, `is_deleted !== true`, `is_public !== false`, `branches.status='approved'`, `branches.is_deleted !== true`, `organizations.status='approved'`, and `getActiveSubscribedOrgIds()`.
4. **Guaranteed destination parity (Zero Empty Links):** Both `/locations/[city]` and its category target `/locations/[city]/[categorySlug]` (`CityCategoryHub` at `src/components/pseo/city-category-hub.tsx:34-38`) execute `searchVehicles()` with the exact same `branchMatchesLocationSelection` + `categoryMatches` rules. Therefore, every category with `count > 0` after canonical normalization is mathematically guaranteed to render `total >= 1` vehicles on its `/locations/[city]/[categorySlug]` page.
5. **No fallback to `vehicles` (first 24) slice:** Unlike line 109 of `locations/[city]/page.tsx` (which falls back to `vehicles.map(v => v.category)` for hero pills), the new Vehicle Types directory will strictly use `facetCounts?.category` (full city inventory) and never fall back to the 24-item slice or global `VEHICLE_CATEGORIES`.

*(Note: If `facetCounts?.category` is empty/undefined or all counts are `0`, the directory hides cleanly rather than fabricating categories.)*

---

## 10. Full Public Visibility Rules Verification

Verified across `src/lib/search/typesense.ts:428-488`, `src/lib/seo/discovery.ts:40-71`, and `src/lib/billing/subscription-visibility.ts`:

- **Vehicles (`public.vehicles`):**
  - `status = 'approved'` (excludes `draft`, `pending`, `rejected`, `suspended`, `deleted`).
  - `is_deleted !== true` (NULL-safe exclusion of soft-deleted rows).
  - `is_public !== false` (excludes subscription-unpublished rows set by `syncOrganizationVehiclesPublicVisibility`).
- **Branches (`public.branches`):**
  - Inner join `branches!inner(...)` with `branches.status = 'approved'`.
  - `branches.is_deleted !== true` (excludes soft-deleted branches).
- **Organizations / Vendors (`public.organizations`):**
  - Inner join `organizations!inner(...)` with `organizations.status = 'approved'` (excludes `pending`, `suspended`, `rejected`, `deleted`).
- **Legacy-column fallback risk audit (`typesense.ts:440-463`):**
  - The legacy fallback only activates on Postgres `42703`/`PGRST204` missing-column errors. Production already has `is_deleted` and `is_public` applied (confirmed in prior production SQL verification: `has_vehicles_is_public = true`).

---

## 11. Subscription Eligibility Verification (`src/lib/billing/subscription-visibility.ts`)

Verified `getActiveSubscribedOrgIds(supabase, searchOrgIds)` (`src/lib/billing/subscription-visibility.ts:151-264`):
- **Single Source of Truth:** Queries `public.subscriptions` first in a single batched `.in("organization_id", uniqueOrgIds)` query.
- **Zero-grace expiry (`isSubscriptionPeriodExpired`, `:30-38`):** If `current_period_end <= nowMs`, returns `false` even if DB `status` still reads `'active'`.
- **Stripe-governed rows (`isSubscriptionRowCurrentlyActive`, `:50-77`):** Requires `status === "active"`, non-null `stripe_subscription_id`, and a non-null future `current_period_end`. Canceled, `past_due`, `unpaid`, `incomplete`, or scheduled-cancellation-past-period-end rows return `false`.
- **Manual offline rows (`:58-60`):** Active iff `payment_source === "manual_offline"`, `!stripe_subscription_id`, `status === "active"`, and `current_period_end` (if set) is in the future.
- **Unlinked local rows (`:76`):** Fail closed (`false`).
- **Branch override guard (`:219-257`):** Only checks `branch_subscriptions` (`payment_source = 'manual_offline'`, `status = 'active'`) for orgs with **NO** row in `public.subscriptions` — an expired/canceled Stripe org subscription can NEVER be overridden by a stale `branch_subscriptions` row.
- **Fail-closed on DB errors (`:202-206`):** Unexpected query errors return `new Set<string>()` (empty set), hiding listings rather than leaking ineligible inventory.

**Conclusion:** `searchVehicles().facetCounts.category` already enforces the complete subscription visibility policy without adding any duplicate Stripe or billing logic.

---

## 12. Existing Cache and Revalidation Behaviour

- **Location page ISR (`src/app/(public)/locations/[city]/page.tsx:36`):** `export const revalidate = 3600` (1 hour) with `generateStaticParams()` (`:38-43`).
- **City/category page ISR (`src/app/(public)/locations/[city]/[segment]/page.tsx:28`):** `export const revalidate = 3600`.
- **Vehicle mutations (`src/lib/seo/vehicle-invalidation.ts:6-30` → `src/lib/seo/invalidate.ts:14-60`):**
  - Calls `revalidatePath("/locations/${citySlug}")`, `revalidatePath("/locations/${citySlug}/${categorySlug}")`, `revalidatePath("/locations")`, and `safeInvalidateTag("vehicles" | "branches" | "seo-discovery" | "public")`.
- **Subscription expiry / renewal (`src/lib/billing/sync-vehicle-visibility.ts:106-132`):**
  - Calls `safeInvalidateTag("vehicles" | "public" | "featured" | "vendors" | "stats")` and `revalidatePath("/locations/[city]", "page")` + `revalidatePath("/locations")`.
  - **Minor pre-existing cache note (informational, no schema/cron changes needed):** `syncOrganizationVehiclesPublicVisibility` calls `revalidatePath("/locations/[city]", "page")` (so `/locations/sydney` refreshes immediately on webhook/cron expiry), and `/locations/[city]/[segment]` refreshes within its 1h ISR window or on next vehicle mutation. Because our Vehicle Types directory lives directly on `/locations/[city]` and reads `facetCounts.category` from `searchVehicles` (not a separate cache), it updates **simultaneously** with the vehicle cards on `/locations/[city]` whenever `revalidatePath("/locations/[city]", "page")` runs!
- **Zero new cron jobs, zero new caching layers, zero Typesense rebuilds required.**

---

## 13. Proposed Implementation (Phase B)

1. **Create a pure canonical aggregation & formatting helper** (e.g., `src/lib/locations/vehicle-types-directory.ts`):
   - `resolveCanonicalVehicleCategory(rawCategory: string): VehicleCategory | null`: maps exact canonical names, case-insensitive matches, and legacy `"Sports"` → `"Sports car"` (mirroring `filter-engine.ts:528-535`); returns `null` for unknown/invalid values.
   - `buildLocationVehicleTypeItems({ citySlug, displayCity, facetCategoryCounts }): LocationVehicleTypeItem[]`:
     - Aggregates positive counts (`count > 0`) by canonical `VehicleCategory` (merging duplicates like `"SUV"` + `"suv"` or `"Sports"` + `"Sports car"`).
     - Filters strictly to categories where `isCategorySlug(categoryToSlug(cat))` is `true`.
     - Sorts descending by eligible `count`, then alphabetically by display label for deterministic tie-breaking.
     - Formats Australian English link labels (`"hire"`, never `"rental"`):
       - `Luxury` → `Luxury car hire in {displayCity}`
       - `SUV` → `SUV hire in {displayCity}`
       - `Sedan` → `Sedan hire in {displayCity}`
       - `Ute` → `Ute hire in {displayCity}`
       - `Van` → `Van hire in {displayCity}`
       - `Hatchback` → `Hatchback hire in {displayCity}`
       - `People mover` → `People mover hire in {displayCity}`
       - `Sports car` → `Sports car hire in {displayCity}`
       - `Campervan` → `Campervan hire in {displayCity}`
       - `Convertible` → `Convertible hire in {displayCity}`
       - `Coupe` → `Coupe hire in {displayCity}`
       - `Wagon` → `Wagon hire in {displayCity}`
       - `Minibus` → `Minibus hire in {displayCity}`
       - `Truck` → `Truck hire in {displayCity}`
     - Generates canonical `href` strictly via `` `/locations/${cityToSlug(citySlug)}/${categoryToSlug(category)}` ``.
2. **Create a reusable Turo-inspired component** `src/components/locations/location-vehicle-types-directory.tsx`:
   - Replaces the inline `Browse Vehicle Categories in {displayCity}` block in `src/app/(public)/locations/[city]/page.tsx:365-382` in place.
   - Returns `null` when `items.length === 0` (zero eligible inventory → hides cleanly, never fabricates vehicle types).
   - Renders semantic server-crawlable HTML: `<section>` + `<h2>`/`<h3>` heading (`Vehicle Types in {displayCity}` with restrained accent underline) + `<nav aria-label={`Vehicle types in ${displayCity}`}>` + `<ul>` + `<li>` + `<Link href={item.href}>`.
   - **Progressive disclosure (`Show more` / `Show less`) with 100% SSR crawlability:**
     - Default initial visible limit: `10` items (within the requested 10–12 range; 2 clean rows of 5 on desktop!).
     - All `items` are rendered in the server HTML `<ul>` so Googlebot discovers every eligible category link without JS; items at index `>= initialLimit` toggle visibility via `hidden` attribute/class controlled by a tiny client island (`"use client"`), keeping hydration 100% deterministic with zero layout shift.
     - When `items.length <= initialLimit` (e.g., small city with 1–10 categories), the `Show more` button is not rendered at all.
3. **Wire into `src/app/(public)/locations/[city]/page.tsx`:**
   - Replace lines `365-382` with `<LocationVehicleTypesDirectory citySlug={slug} displayCity={displayCity} items={vehicleTypeItems} />`.
   - Remove the now-unused `VEHICLE_CATEGORIES` / `categoryToSlug` imports from `locations/[city]/page.tsx` if unused elsewhere in that file.
   - Do **not** touch `SeoCrossLinkingMatrix`, `SiteFooter`, hero, `LocationFilterResults`, `ReviewCarousel`, or any other component.

### Optional Suburb Support Investigation (Section 11)
- Audited `src/app/(public)/locations/[city]/suburbs/[suburb]/page.tsx:153-159` and `src/components/locations/suburb-category-banners.tsx`:
  - Suburb pages ALREADY have a dedicated data-driven `<SuburbCategoryBanners>` component (only showing Sedan/SUV/Van/Luxury with `count > 0`) linking to `/locations/[city]/suburbs/[suburb]/[category]`.
  - The `/locations/[city]/suburbs/[suburb]/[category]/page.tsx` route already accepts any `slugToCategory(category)` value (`:56`), so reusing `LocationVehicleTypesDirectory` with a `hrefBuilder` prop is trivially possible in the future.
  - **Recommendation for Phase B:** Leave suburb pages unchanged per Section 11 (*"Do not expand the implementation scope to require suburb support. If uncertain, leave suburb pages unchanged."*) so the diff remains strictly scoped to city location pages.

---

## 14. Expected Files to Change (Phase B)

| File | Action | Reason |
|---|---|---|
| `src/lib/locations/vehicle-types-directory.ts` | **Create** | Pure canonical category normalization, deduplication, count-descending sorting, Australian "hire" label formatting, and canonical `/locations/[citySlug]/[categorySlug]` link generation using `cityToSlug()` + `categoryToSlug()`. |
| `src/components/locations/location-vehicle-types-directory.tsx` | **Create** | Reusable Turo-inspired Vehicle Types directory component with responsive 5/3/1–2 column text-link grid, SSR-crawlable `<nav><ul><li><a>`, and minimal `Show more / Show less` client toggle. |
| `src/app/(public)/locations/[city]/page.tsx` | **Modify** | Replace the inline `Browse Vehicle Categories in {displayCity}` show-all pill block (`:365-382`) with `<LocationVehicleTypesDirectory />` fed by `facetCounts?.category`. |
| `src/__tests__/location-vehicle-types-directory.test.tsx` | **Create** | Comprehensive Vitest unit + SSR/jsdom tests covering all 18 required test scenarios. |
| `docs/seo/LOCATION-VEHICLE-TYPES-REPORT.md` | **Create (Phase C)** | Complete implementation, QA, screenshot, and CSV URL-validation report. |

**Protected files confirmed untouched:** `SiteFooter`, `SeoCrossLinkingMatrix`, `SiteHeader`, `VehicleCard`, `/search`, `LocationFilterResults`, `BrandLogo`, all billing/Stripe/subscription files, all admin/vendor/customer portals, DB schema/migrations, `sitemap.ts`, `robots.ts`, `vercel.json`.

---

## 15. Component Architecture

```
src/app/(public)/locations/[city]/page.tsx (Server Component, ISR 3600s)
  ├── searchVehicles("", { city: searchCity }, { page: 1, perPage: 24, includeFacets: true })
  │     └── returns { vehicles, total, facetCounts }  (already called; 0 extra queries)
  ├── buildLocationVehicleTypeItems({ citySlug: slug, displayCity, facetCategoryCounts: facetCounts?.category })
  │     └── pure server helper → LocationVehicleTypeItem[] (canonical, deduped, count-desc, >0 only)
  └── <LocationVehicleTypesDirectory citySlug={slug} displayCity={displayCity} items={vehicleTypeItems} />
        ├── If items.length === 0 → returns null (no fabricated categories)
        ├── Renders <section> with heading "Vehicle Types in {displayCity}" + subtle active underline
        ├── <nav aria-label="Vehicle types in {displayCity}">
        │     └── <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-3">
        │           └── ALL items rendered in SSR HTML; items >= 10 hidden until expanded via client toggle
        └── If items.length > 10 → renders accessible <button aria-expanded={expanded}>Show more / Show less</button>
```

---

## 16. Mobile and Desktop Design Plan (Turo-Inspired, HireCar Tokens)

- **Surface & Container:** Clean white/light background (`bg-white` / subtle `border-t border-slate-200`), wide container (`mx-auto max-w-7xl` or matching the surrounding section rhythm cleanly without nested heavy card frames).
- **Heading & Emphasis:** `Vehicle Types in {displayCity}` (proper heading level `h3` inside the `h2` content section, or standalone `h2` section directly above `Popular Suburbs` — making it a clean light full-width band with `h2` `Vehicle Types in {displayCity}` and a restrained bottom accent bar in HireCar primary `#ea580c` / `slate-950` matches the Turo reference cleanly while preserving clean heading hierarchy `h1 → h2`!).
- **Link Grid (NO cards, NO images, NO unnecessary icons, NO new fonts):**
  - Desktop (`lg` 1024px–1440px+): `lg:grid-cols-5` (5 clean text-link columns).
  - Tablet (`md` 768px): `md:grid-cols-3` (3 columns).
  - Mobile (`< 768px`): `grid-cols-1 min-[390px]:grid-cols-2` (or `grid-cols-1 sm:grid-cols-2` — 1 column at 320–360px for comfortable wrapping, 2 columns at 390–640px, with `min-h-[44px]` touch target padding on mobile!).
- **Link Typography & States:** Clean `text-sm font-medium text-slate-700 hover:text-[#c04505] hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c04505] focus-visible:rounded-sm transition-colors`.
- **Show more / Show less button:** Restrained text/underline or hairline button (`text-sm font-semibold text-slate-900 hover:text-[#c04505]`, `aria-expanded`, visible focus ring, `min-h-[44px]` touch target). Hidden automatically when `items.length <= 10`.
- **Zero visual regressions:** Does not alter vehicle cards, filter bar, FAQ accordion, reviews carousel, header, or footer.

---

## 17. Test Plan (Phase B & C)

1. **Automated Unit & Component Tests (`src/__tests__/location-vehicle-types-directory.test.tsx`)** covering all 18 required checks:
   1. Sydney shows only Sydney's eligible vehicle types.
   2. Melbourne shows only Melbourne's eligible vehicle types.
   3. Brisbane shows only Brisbane's eligible vehicle types.
   4. Canonical `/locations/[citySlug]/[categorySlug]` links generated via `cityToSlug()` + `categoryToSlug()`.
   5. Zero-inventory categories excluded.
   6. Deleted vehicles (`is_deleted: true`) excluded (via real `searchVehicles` filter path).
   7. Deleted branches (`branches.is_deleted: true`) excluded.
   8. Expired / unsubscribed vendors excluded (`getActiveSubscribedOrgIds`).
   9. Duplicate & alias categories deduplicated (`"SUV"` + `"suv"`, `"Sports"` + `"Sports car"` → single canonical `"Sports car"`).
   10. Sorted by eligible vehicle count descending (tie-broken deterministically).
   11. `Show more` reveals remaining items when `items.length > 10`.
   12. `Show less` collapses back to initial 10 items; control omitted when `<= 10` items.
   13. Empty state (`items.length === 0`) renders `null` (no fabricated links).
   14. Mobile responsive grid classes (`grid-cols-1`, `sm:grid-cols-2`, `md:grid-cols-3`, `lg:grid-cols-5`) present.
   15. Existing search & `LocationFilterResults` unchanged.
   16. No duplicate Vehicle Types directory block on `locations/[city]/page.tsx` (old `Browse Vehicle Categories` pill grid removed).
   17. All eligible links present in server-rendered HTML (`renderToStaticMarkup` check).
   18. Zero hydration/console errors during render & toggle.
2. **Quality Gates:**
   - `npx tsc --noEmit` (0 errors)
   - `npx eslint` on changed files (0 errors)
   - `npx vitest run --maxWorkers=4` (or `--maxWorkers=2` if CPU-constrained; 100% pass)
   - `npm run build` (exit 0)
3. **Browser & Responsive QA (Playwright against local production build):**
   - 8 viewports: `1440`, `1280`, `1024`, `768`, `430`, `390`, `360`, `320`.
   - Before & after screenshots archived outside the repository.
   - Verify 5/3/1–2 column counts, zero horizontal overflow, touch targets, working `Show more`/`Show less`, zero console/hydration errors.
   - Validate all generated city/category URLs (HTTP status, canonical, title, description, robots, non-empty results, no redirect chains) and emit a complete CSV validation report in Phase C.

---

## 18. Security Risks

- **Open-redirect / XSS via route params:** `city` route parameter comes from Next.js dynamic segment. Using `cityToSlug()` strips any non-`[a-z0-9-]` characters for `href`, and React escapes `displayCity` text nodes cleanly. Unrecognized cities with zero inventory/branches already trigger `notFound()` (`locations/[city]/page.tsx:94-96`).
- **Private/unpublished inventory leakage:** Reading exclusively from `searchVehicles().facetCounts.category` enforces `status='approved'`, `is_deleted !== true`, `is_public !== false`, approved branch, approved org, and `getActiveSubscribedOrgIds()`. Expired/unpaid vendors cannot leak category counts.
- **No production DB access / no credentials touched:** Strictly uses existing server-side data layer.

---

## 19. Performance Risks

- **Zero added DB queries on `/locations/[city]`:** Reusing `facetCounts.category` from the already-executed `searchVehicles()` call adds ~0.1ms of pure in-memory aggregation and **0** network round-trips.
- **Client bundle impact:** Minimal (~1 KB gzipped client toggle component; no new dependencies, no Framer Motion needed for a simple disclosure toggle).
- **Pre-existing scale ceiling (informational):** `fallbackDatabaseSearch()` in `src/lib/search/typesense.ts:438` caps the Supabase fetch at `.limit(2000)`. Production currently has ~135 vehicles (~6.8% of cap), so this is completely safe today; if the fleet grows beyond 2,000 approved vehicles in the future, `fallbackDatabaseSearch()` will need server-side aggregation or Typesense facet parity.
- **CLS (Layout Shift):** Rendering the initial 10 items synchronously in SSR HTML prevents hydration shift; clicking `Show more` only expands below the fold on explicit user gesture.

---

## 20. Remaining Blockers & Decisions Required Before Phase B

1. **Base Commit Confirmation (BLOCKER — requires your explicit confirmation):**
   - Prompt specified expected base `513930c`, while `master` / `origin/master` is currently at **`9401726`** (1 commit ahead, containing merged PR #41 header logo refinement; `513930c` is `HEAD~1`).
   - **Action requested:** Please confirm that Phase B should branch `feature/location-specific-vehicle-types-directory` from **`9401726` (latest `master`)** so PR #41 is preserved.
2. **Legacy Category Alias Normalization (`"Sports"` → `"Sports car"`):**
   - Local DB contains vehicles with `category = "Sports"`. Mapping `"Sports"` → canonical `"Sports car"` (`/locations/[city]/sports-car`) prevents broken `/locations/[city]/sports` links while matching `filter-engine.ts:531`. (Unverified assumption: production DB may also contain `"Sports"` or differently-cased category strings — our canonical mapper handles both safely without DB writes.)
3. **Informational — `SeoCrossLinkingMatrix` Untouched:**
   - Per strict scope, `SeoCrossLinkingMatrix` (`Explore Car Hire in Australia`) will remain completely untouched in Phase B, even though its Column 2 currently outputs `↳ in {currentCity}` sub-links for all 14 categories. That remains scoped to the future global-directory task unless you instruct otherwise.

---

**Phase A complete. Stopping here with zero application source files modified. Awaiting your explicit approval to proceed to Phase B.**
