# Vendor Profile Pagination — Phase A Read-Only Audit

**Date:** 2026-12-19  
**Target Feature:** Server-side pagination for public vendor vehicle listings (`/vendors/[slug]`)  
**Target Reference Profile:** `https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95`  
**Repository Branch Inspected:** `feature/location-specific-vehicle-types-directory` (`8506ba2`; `origin/master` HEAD at `9401726`)  
**Audit Scope:** Strictly read-only inspection of source code, database schema/indexes, SEO configuration, caching, and live production rendering. Zero application files modified; zero database writes.

---

## 1. Exact Vendor Profile Route & Supporting Files

| Role | File Path | Key Exports / Functions |
| --- | --- | --- |
| Public vendor profile route | `src/app/(public)/vendors/[slug]/page.tsx` | `default VendorPage`, `generateMetadata`, `getCachedApprovedOrg`, `getVendorAndFleet`, `getVendorVehicles` |
| Loading skeleton | `src/app/(public)/vendors/[slug]/loading.tsx` | `VendorProfileLoading` |
| Vendor profile header | `src/components/vendor-profile-header.tsx` | `VendorProfileHeader` |
| Vehicle card renderer | `src/components/vehicle-card.tsx` | `VehicleCard`, `VehicleCardImageFrame` |
| Vendor digital card | `src/components/vendor/vendor-digital-card.tsx` | `VendorDigitalCard` |
| Reviews carousel | `src/components/reviews/review-carousel.tsx` | `ReviewCarousel` |
| Empty state | `src/components/empty-state.tsx` | `EmptyState` |
| Effective subscription gate | `src/lib/billing/get-effective-plan.ts` | `getEffectiveVendorPlan` |
| Cache wrapper | `src/lib/cache/safe-cache.ts` | `safeUnstableCache` |
| SEO helpers | `src/lib/seo/indexing.ts` | `buildCanonicalUrl`, `getPublicPageRobots`, `PUBLIC_INDEX_ROBOTS` |
| Cache invalidation | `src/lib/seo/invalidate.ts` | `invalidatePseo` (already revalidates `/vendors/[slug]` and tags `vehicles`, `public`, `vendors`) |
| Published reviews loader | `src/lib/data/reviews.ts` | `getPublishedReviews` |
| Operators directory (out of scope) | `src/app/(public)/vendors/page.tsx` | `VendorsDirectoryPage` |

---

## 2. Live Production Inspection (Read-Only)

Inspected on `https://www.hirecarmarketplace.com.au/` on 2026-12-19:

| Vendor Profile | Header Count | Available Fleet Heading | Rendered Vehicle Cards | Current Pagination UI | Canonical | Robots |
| --- | --- | --- | --- | --- | --- | --- |
| `/vendors/techtonika-autolink-pty-ltd-nsj95` (Techtonika Autolink) | `3 vehicles` | `Available Fleet (3 vehicles)` | `3` | None | `https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95` | `index, follow` |
| `/vendors/hire-car-gw5ea` (EASY WAY CAR HIRE) | `48 vehicles` | `Available Fleet (48 vehicles)` | `48` (all rendered at once) | None (`View all → /search?vendor=hire-car-gw5ea`) | Self-canonical | `index, follow` |
| `/vendors/ocr-car-rentals-9v88t` (OCR Car Rentals) | `17 vehicles` | `Available Fleet (17 vehicles)` | `17` (all rendered at once) | None (`View all → /search?vendor=ocr-car-rentals-9v88t`) | Self-canonical | `index, follow` |

On `/vendors` (33 approved operators listed), multiple live operators already exceed 12 vehicles (e.g., 48, 46, 42, 17), making them immediate real-world beneficiaries and excellent read-only QA targets alongside Techtonika Autolink (3 vehicles).

---

## 3. Existing Vehicle Query & Root Cause of Missing Pagination

In `src/app/(public)/vendors/[slug]/page.tsx`:

1. **Data Source:** Supabase PostgreSQL directly via `createAdminClient()` inside `getVendorVehicles(organizationId)` (wrapped in `safeUnstableCache` with key `["vendor-storefront-fleet-v1"]`, `revalidate: 3600`, tags `["vehicles", "public", "vendors"]`). It does **not** use Typesense.
2. **Current Query (`lines 190–289`):**
   - Calls `getEffectiveVendorPlan({ organizationId, supabase })`. If `effectivePlan.requiresPayment || !effectivePlan.planCode`, immediately returns `[]`.
   - Queries `public.vehicles` with `organizations!inner(name, slug, status)`, `branches!inner(name, city, state, suburb, status, is_deleted)`, and `vehicle_images(storage_path, approved, sort_order)`.
   - Filters in SQL:
     - `.eq("organization_id", organizationId)`
     - `.eq("status", "approved")`
     - `.eq("organizations.status", "approved")`
     - `.eq("branches.status", "approved")`
   - Orders by `.order("price_per_day_aud", { ascending: true })` **only** (no tie-breaker).
   - Hard-limits to `.limit(100)`.
   - Filters `is_deleted === true`, `is_public === false`, and `branches.is_deleted === true` **in JavaScript after fetching** (lines 249–254).
   - Includes a legacy fallback query (`selectLegacy`) when `suburb`, `is_deleted`, or `is_public` columns are absent (`42703` / `PGRST204`).
3. **Current Limitations Identified:**
   - **No pagination support:** `VendorPage` and `generateMetadata` do not read `searchParams` (`page`). All fetched rows (up to 100) are rendered in one grid (`fleet.map(...)`).
   - **Hard cap at 100:** Any vendor with >100 eligible vehicles has listings silently truncated past row 100, and `vendor.vehicleCount` (`fleet.length`) would under-report.
   - **Post-fetch JS filtering prevents accurate SQL `.range()` + `{ count: "exact" }`:** Because `is_deleted`, `is_public`, and `branches.is_deleted` are currently filtered in JavaScript *after* `.limit(100)`, applying `.range(from, to)` without moving those predicates into the SQL `WHERE` clause would cause:
     - `count` to over-report by including soft-deleted or unpublished vehicles / soft-deleted branches.
     - Partial pages (e.g., 9 cards on Page 1 even when Page 2 exists).
   - **Non-deterministic ordering:** Ordering solely by `price_per_day_aud ASC` without a unique tie-breaker (`id ASC`) allows vehicles with identical daily rates to shift across page boundaries (causing duplicates or omissions across pages).
   - **No existing server-rendered crawlable pagination component:**
     - `src/app/(public)/search/search-client.tsx` uses client-side `<button onClick>` pagination (not crawlable `<a>` links).
     - `src/app/admin/vendors/page.tsx` has minimal Previous/Next `<Link>` buttons without page numbers or ellipses.
     - `src/components/data-table.tsx` is client-side table pagination.
     - `src/components/pagination-dots.tsx` is for image galleries only.

---

## 4. Data Source Decision: Keep Supabase PostgreSQL

Retain Supabase PostgreSQL (reusing and upgrading the existing vendor-profile query helper) rather than introducing Typesense on `/vendors/[slug]`:

- **Authoritative visibility:** Directly evaluates `getEffectiveVendorPlan()` (strict Stripe Single Source of Truth, zero grace period) and live `vehicles.is_public`, `vehicles.is_deleted`, `branches.is_deleted`, `branches.status`, and `organizations.status` without search-index sync lag.
- **Native server-side pagination + exact count:** PostgREST supports `.select(..., { count: "exact" })` combined with `.range(from, to)` in a single round-trip.
- **Existing database indexes already support this query:**
  - `idx_vehicles_public_visibility ON public.vehicles (organization_id, is_public, status) WHERE is_deleted = false` (`supabase/migrations/20261218120000_strict_payment_enforcement.sql`, line 36)
  - `idx_branches_status_not_deleted ON public.branches (status, is_deleted)` (`supabase/migrations/20261211120000_admin_lifecycle_plan_assignment_and_audit.sql`, line 23)
  - `idx_vehicles_status_not_deleted ON public.vehicles (status, is_deleted)` (`supabase/migrations/20261211120000_admin_lifecycle_plan_assignment_and_audit.sql`, line 31)
- **Schema nullability verified:** `vehicles.is_deleted` (`BOOLEAN NOT NULL DEFAULT false`), `vehicles.is_public` (`BOOLEAN NOT NULL DEFAULT true`), and `branches.is_deleted` (`BOOLEAN NOT NULL DEFAULT false`) are all `NOT NULL`, meaning explicit `.eq("is_deleted", false)`, `.eq("is_public", true)`, and `.eq("branches.is_deleted", false)` both preserve exact semantics and allow PostgreSQL to match the partial index `idx_vehicles_public_visibility`.

---

## 5. Public Visibility & Eligibility Rules (Preserved & Tightened)

Every paginated page and total count MUST enforce all nine existing eligibility conditions identically:

1. **Vendor ownership:** `vehicles.organization_id = org.id`
2. **Vendor approval:** `organizations.status = 'approved'` (enforced both in `getCachedApprovedOrg` and `organizations!inner`)
3. **Active paid subscription entitlement:** `getEffectiveVendorPlan({ organizationId, supabase })` must return `!requiresPayment && Boolean(planCode)`. If expired/canceled/unpaid, return `{ vehicles: [], totalCount: 0 }` immediately — expired vendors' vehicles can never appear on Page 1 or any later `?page=N`.
4. **Vehicle approval:** `vehicles.status = 'approved'`
5. **Vehicle not soft-deleted:** `vehicles.is_deleted = false` (pushed into SQL `WHERE` + defensive JS check)
6. **Vehicle published (`is_public`):** `vehicles.is_public = true` (pushed into SQL `WHERE` + defensive JS check)
7. **Branch approval:** `branches.status = 'approved'` (via `branches!inner`)
8. **Branch not soft-deleted:** `branches.is_deleted = false` (via `branches!inner`, pushed into SQL `WHERE` + defensive JS check)
9. **Legacy schema fallback:** Preserved if a minimal test or schema environment omits `is_deleted`, `is_public`, or `suburb` (`42703` / `PGRST204`).

Because `count: "exact"` runs on the exact same SQL query and predicates as `.range(from, to)`, the displayed `vehicleCount` (header + "Available Fleet" heading + "Showing X–Y of Z vehicles") will always match the exact number of publicly eligible vehicles.

---

## 6. Card-Grid Structure & Recommended Page Size

- **Existing Grid:** `src/app/(public)/vendors/[slug]/page.tsx` line 442 renders:
  ```tsx
  <div className="grid gap-6 grid-cols-1 sm:grid-cols-2">
  ```
  inside the left `lg:col-span-8` primary column (paired with the sticky `lg:col-span-4` `VendorDigitalCard` on desktop).
- **Existing Card Component:** `VehicleCard` (`src/components/vehicle-card.tsx`, default variant, untouched).
- **Recommended Page Size:** `VENDOR_FLEET_PAGE_SIZE = 12` (central exported constant in a dedicated pure helper module, e.g., `src/lib/vendor/fleet-pagination.ts`).
  - Produces **6 balanced rows of 2 cards** at `sm:` / `md:` / `lg:` / `xl:` and 12 clean stacked cards on mobile (`<640px`).
  - Divisible by 1, 2, 3, and 4 if layout breakpoints ever change.
  - Matches the existing `vendor.vehicleCount > 12` threshold already present in `page.tsx` line 422.
  - No page-size selector exposed (matches marketplace design).
- **Deterministic Ordering:**
  - `.order("price_per_day_aud", { ascending: true })`
  - `.order("id", { ascending: true })` (stable tie-breaker so vehicles with identical daily rates never jump or duplicate across pages).
- **Existing Filtering / Sorting:** The vendor profile page currently has **no** in-page filters or sort dropdowns; users who want faceted filtering use the existing `View all → /search?vendor=<slug>` link, which will be preserved.

---

## 7. URL Strategy & Edge-Case Handling

| URL Pattern | Behavior | HTTP Status |
| --- | --- | --- |
| `/vendors/<slug>` | Base page (Page 1, vehicles `1–12`) | `200` |
| `/vendors/<slug>?page=1` | Clean redirect (`redirect()`) to `/vendors/<slug>` (eliminates duplicate Page 1 URLs; preserves any other valid query params if ever added) | `307` → `200` |
| `/vendors/<slug>?page=2` .. `?page=N` (where `2 <= N <= totalPages`) | Server-rendered Page `N` (vehicles `(N-1)*12 + 1` to `min(N*12, totalCount)`) | `200` |
| `/vendors/<slug>?page=0`, `?page=-1`, `?page=abc`, `?page=1.5`, `?page=02`, `?page=` | Rejected by strict positive integer regex `/^[1-9]\d*$/` → `notFound()` | `404` |
| `/vendors/<slug>?page=99` (any `page > totalPages`, including `?page=2` when `totalCount <= 12` or `0`) | Out-of-bounds page → `notFound()` (never renders a misleading empty page pretending to be valid) | `404` |

- **Next.js 16 App Router Compliance (verified in `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/page.md` and `generate-metadata.md`):**
  - Both `VendorPage` and `generateMetadata` accept `searchParams: Promise<{ [key: string]: string | string[] | undefined }>` and `await searchParams`.
  - React `cache()` memoizes org + paginated fleet lookup within a single request so `generateMetadata` and `VendorPage` never duplicate database queries.
  - `safeUnstableCache` caches per `(organizationId, page, pageSize)` under key `["vendor-storefront-fleet-page-v2"]` with `revalidate: 3600` and tags `["vehicles", "public", "vendors"]`, so existing `invalidatePseo()` automatically purges all paginated vendor caches on any vehicle/branch/vendor/subscription mutation.

---

## 8. SEO Plan

1. **Page 1 (`/vendors/<slug>`):**
   - Retains exact existing canonical: `https://www.hirecarmarketplace.com.au/vendors/<slug>`
   - Retains exact existing title: `${vendor.name} - Car Rental${location}`
   - Retains exact existing description, OpenGraph, JSON-LD (`AutoRental`, `Organization`, optional `FAQPage`), and `robots: getPublicPageRobots({ isPublished: true, isEligible: true })` (`index, follow`).
2. **Paginated Pages (`/vendors/<slug>?page=N`, `N >= 2` and `N <= totalPages`):**
   - **Self-referencing canonical:** `https://www.hirecarmarketplace.com.au/vendors/<slug>?page=N`.
     - *Audit catch:* `buildCanonicalUrl()` in `src/lib/seo/indexing.ts` (line 80) intentionally strips `?` query strings (`.split(/[?#]/)[0]`). For `page >= 2`, we MUST construct `${buildCanonicalUrl(`/vendors/${slug}`)}?page=${page}` (and set `openGraph.url` to the same URL) so Page 2+ never collapses its canonical back to Page 1.
   - **Distinct page title:** `${vendor.name} - Vehicles - Page ${page}` (or `${vendor.name} - Car Rental${location} - Page ${page}` — distinct, accurate, zero fabricated claims).
   - **Robots:** Preserves `getPublicPageRobots({ isPublished: true, isEligible: true })` (`index, follow`) on valid paginated pages.
   - **Crawlable HTML Anchors:** Pagination links render as server-rendered `<Link href="...">` (`<a href="/vendors/<slug>?page=...">`, with Page 1 linking cleanly to `/vendors/<slug>` without `?page=1`). No hash fragments (`#page=2`), no JS-only buttons for page links, no obsolete `rel="prev"`/`rel="next"`.
   - **Invalid / Out-of-bounds pages:** Return HTTP `404` via `notFound()`.
   - **Sitemap:** Untouched (per scope rules).

---

## 9. Pagination UI Design Plan

Add a minimal, server-rendered pagination component (`src/components/vendor/vendor-fleet-pagination.tsx`) rendered directly beneath the vehicle grid inside the `Available Fleet` section, **only when `totalPages > 1`** (hidden when `totalCount <= 12`):

- **Range summary line:** `Showing 1–12 of 48 vehicles` (centered or aligned cleanly above/beside controls).
- **Navigation landmark:** `<nav aria-label="Available fleet pagination">`
  - `← Previous` (rendered as disabled `<span>` with `aria-disabled="true"` on Page 1; `<Link>` on Pages 2+)
  - Numbered page links (`1`, `2`, `3`, ..., `N`) with smart ellipses (`…`) for long sequences; active page highlighted in brand primary (`bg-primary text-primary-foreground` / `#ea580c`) with `aria-current="page"`.
  - `Next →` (rendered as `<Link>` on Pages `< totalPages`; disabled `<span>` on last page).
- **Responsive Mobile Layout (`320px`–`430px`):**
  - Compact page window (or mobile-friendly condensed page list + clear `Page X of Y` / touch-friendly 40×40px+ targets) with `flex-wrap` / zero horizontal overflow.
  - Preserves visible `focus-visible:ring-2` styles and accessible `aria-label`s.
- **Preserved Elements:** `VendorProfileHeader`, `VehicleCard` dimensions/markup, `VendorDigitalCard`, `About the Business`, `FAQs`, `ReviewCarousel`, `Locations`, `EmptyState`, `SiteHeader`, `SiteFooter`, and `View all →` link remain completely intact.

---

## 10. Proposed Files to Create / Modify (Phase B Only)

| Action | File Path | Purpose |
| --- | --- | --- |
| **Create** | `src/lib/vendor/fleet-pagination.ts` | Central `VENDOR_FLEET_PAGE_SIZE = 12`, strict `page` param parser/validator, pagination range & sequence (ellipsis) calculator, URL & canonical builders, and server-side Supabase range+count loader (`fetchVendorVehiclesPage`) |
| **Create** | `src/components/vendor/vendor-fleet-pagination.tsx` | Reusable, accessible, responsive, server-rendered `<Link>` pagination UI matching HireCar branding |
| **Modify** | `src/app/(public)/vendors/[slug]/page.tsx` | Wire `searchParams` (`page`) into `generateMetadata` and `VendorPage`, switch from `.limit(100)` to `fetchVendorVehiclesPage` with `safeUnstableCache`, handle `?page=1` redirect and invalid/out-of-range `notFound()`, render `<VendorFleetPagination />` below the vehicle grid |
| **Create** | `src/__tests__/vendor-profile-pagination.test.tsx` | Comprehensive automated test suite covering all 26 required scenarios (counts 0/1/12/13/24/25/35, boundaries, overlap/omission, visibility gates, expired subscription, invalid/out-of-range pages, URL/canonical/robots SEO, crawlable anchors, back/forward/refresh behavior) |
| **Create** | `docs/vendor-profile-pagination/VENDOR-PAGINATION-IMPLEMENTATION-REPORT.md` | Phase C final verification report |

No database migrations, no changes to Stripe/billing/subscriptions, no changes to `VehicleCard`, no changes to admin/vendor dashboards, no new npm dependencies.

---

## 11. Performance, Caching & Database Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Reading `searchParams` opts `/vendors/[slug]` into dynamic rendering in Next.js 16 | Medium | Keep `safeUnstableCache` on `getVendorVehiclesPage(orgId, page, pageSize)` (`revalidate: 3600`, tags `["vehicles", "public", "vendors"]`) and wrap `getCachedApprovedOrg` cleanly so repeat requests hit Next.js Data Cache rather than PostgreSQL. |
| Post-fetch JS filtering breaking SQL `count: "exact"` or causing short pages | High | Move `is_deleted = false`, `is_public = true`, and `branches.is_deleted = false` directly into the PostgREST SQL query before `.range(from, to)`. |
| Duplicate or skipped vehicles when multiple cars share the same `price_per_day_aud` | High | Add `.order("id", { ascending: true })` as deterministic tie-breaker after `.order("price_per_day_aud", { ascending: true })`. |
| `buildCanonicalUrl()` stripping `?page=N` on paginated pages | High | Explicitly build `${buildCanonicalUrl(`/vendors/${slug}`)}?page=${page}` for `page >= 2`, keeping `buildCanonicalUrl()` untouched for all other routes. |
| Large vendor fleets (>500 vehicles) sorting by `price_per_day_aud, id` | Low (current max live fleet is 48) | Existing partial index `idx_vehicles_public_visibility (organization_id, is_public, status) WHERE is_deleted = false` narrows to the vendor's active rows immediately. Optional future index recommendation (no migration now): `CREATE INDEX idx_vehicles_org_public_price_id ON public.vehicles (organization_id, price_per_day_aud ASC, id ASC) WHERE status = 'approved' AND is_deleted = false AND is_public = true;`. |
| Unbounded `?page=999999` cache pollution | Medium | Validate integer bounds cleanly; reject invalid params before hitting the DB, and if `page > totalPages` return `notFound()` without caching bogus pages (or cache count cleanly / check bounds before rendering). |

---

## 12. Testing & Verification Strategy (Phase B & C)

1. **Automated Vitest Suite (`src/__tests__/vendor-profile-pagination.test.tsx`):**
   - Pure unit + component + server-page integration tests covering all 26 required scenarios (0, 1, 12, 13, 24, 25, 35 vehicles; page 1 / page 2 / final page slicing; zero overlap / zero missing items; exact total count; deleted vehicle, unapproved vehicle, unpublished `is_public=false` vehicle, deleted branch, unapproved branch, inactive/expired vendor exclusion; invalid `?page` values; `page > totalPages`; `?page=1` normalization; canonical URL & title & robots metadata; crawlable `<a>` href links; preserved vendor profile header/digital card/reviews/empty state; browser history & refresh URL state fidelity).
2. **Validation Commands (from `package.json`):**
   - `npx tsc --noEmit`
   - `npx eslint [changed-files]`
   - `npx vitest run --maxWorkers=4`
   - `npm run build`
3. **Responsive & URL QA (Local + Vercel Preview after approval):**
   - Viewports: `1440px`, `1280px`, `1024px`, `768px`, `430px`, `390px`, `360px`, `320px`.
   - Live/Preview read-only URL QA on `/vendors/techtonika-autolink-pty-ltd-nsj95` (3 vehicles — confirms single-page behavior & `?page=2` → 404) AND multi-page vendor profiles (`/vendors/hire-car-gw5ea` with 48 vehicles → 4 pages; `/vendors/ocr-car-rentals-9v88t` with 17 vehicles → 2 pages).

---

**Phase A Complete.** No application source files, git branches, database schemas, or deployments have been modified. Waiting for explicit owner approval to proceed to **Phase B** on branch `feature/vendor-profile-pagination`.
