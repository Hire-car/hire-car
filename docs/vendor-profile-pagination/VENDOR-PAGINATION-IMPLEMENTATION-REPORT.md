# Vendor Profile Pagination — Phase C Implementation Report

**Date:** 2026-12-19  
**Branch:** `feature/vendor-profile-pagination` (branched from verified `origin/master` commit `d89208a`, including PR #42)  
**Git / Deploy Status:** Local uncommitted implementation only (no commit, no push, no PR, no merge, no deployment)  
**Database / Billing Impact:** Zero production DB writes, zero migrations, zero Stripe/billing/subscription changes

---

## 1. Files Changed & Rationale

| Status | File Path | Why It Changed |
| --- | --- | --- |
| **Created** | `src/lib/vendor/fleet-pagination.ts` | Central `VENDOR_FLEET_PAGE_SIZE = 12`, strict `?page=` parser/validator (`parseVendorPageParam`), pagination math (`computeVendorPaginationMeta`), ellipsis sequence builder (`buildPaginationSequence`), clean URL/canonical/title builders (`buildVendorProfileHref`, `buildVendorProfileCanonicalUrl`, `buildVendorProfileTitle`, `pickSupportedVendorSearchParams`), and server-side Supabase `.range()` + `{ count: "exact" }` loader (`fetchEligibleVendorVehiclesPageFromDb`, `fetchVendorVehiclesPage`) with PostgREST `PGRST103` handling and legacy column fallback. |
| **Created** | `src/components/vendor/vendor-fleet-pagination.tsx` | Reusable, accessible, responsive, server-rendered `<Link>` pagination UI (`VendorFleetPagination`) matching HireCar branding. Renders exact range summary (`Showing 1–12 of 35 vehicles`), crawlable `<a href>` links without duplicate DOM anchors, disabled states on first/last page, ellipses for long page sequences, and compact mobile controls down to `320px`. Hides automatically when `totalPages <= 1`. |
| **Modified** | `src/app/(public)/vendors/[slug]/page.tsx` | Wired Next.js 16 `searchParams: Promise<...>` into `generateMetadata` and `VendorPage`; replaced `.limit(100)` with server-side 12-per-page Supabase pagination; moved live `getEffectiveVendorPlan()` check outside the 1-hour `safeUnstableCache` so expired vendors cannot linger in cache; added `?page=1` clean redirect, `notFound()` for invalid/out-of-range pages (in both `generateMetadata` and `VendorPage`), self-referencing canonicals for Page 2+, distinct paginated titles, and `<VendorFleetPagination />` below the existing vehicle grid. Preserved all existing vendor header, digital card, reviews, FAQs, locations, `VehicleCard`, and `View all →` behavior. |
| **Created** | `src/__tests__/vendor-profile-pagination.test.tsx` | 22 automated Vitest tests covering all 26 required scenarios (counts `0, 1, 3, 12, 13, 17, 24, 25, 35, 48`, overlap/missing checks under identical prices, SQL visibility exclusions, expired subscription fail-closed, invalid/out-of-range params, `PGRST103`, `?page=1` redirect, back/forward/refresh/shared URLs, SEO canonicals/titles/robots, crawlable anchors, and unchanged profile sections). |
| **Created** | `docs/vendor-profile-pagination/VENDOR-PAGINATION-AUDIT.md` | Phase A read-only audit report. |
| **Created** | `docs/vendor-profile-pagination/VENDOR-PAGINATION-IMPLEMENTATION-REPORT.md` | This Phase C final report. |

Untouched: `vehicle-card-clean-white.png`, `src/components/vehicle-card.tsx`, Stripe/billing routes, admin/vendor dashboards, booking/enquiry routes, and database migrations.

---

## 2. Data-Loading Architecture, Page Size & Total Count

- **Data Source:** Reuses the existing Supabase PostgreSQL query via `createAdminClient()` (no competing search path, no N+1 queries).
- **Page Size:** `VENDOR_FLEET_PAGE_SIZE = 12` (central constant in `src/lib/vendor/fleet-pagination.ts`). Produces 6 balanced 2-column rows on tablet/desktop (`sm:grid-cols-2`) and 12 stacked cards on mobile.
- **SQL Range + Exact Total Count (Single Round-Trip):**
  - Uses `.select(VENDOR_FLEET_SELECT_FULL, { count: "exact" })` with `.range(from, to)` (`from = (page - 1) * 12`, `to = from + 11`).
  - `vendor.vehicleCount` is populated from the exact SQL `totalCount` (not `fleet.length`), keeping `VendorProfileHeader`, `Available Fleet (N vehicles)`, and `Showing X–Y of N vehicles` 100% consistent.
- **Deterministic Ordering:**
  - `.order("price_per_day_aud", { ascending: true })`
  - `.order("id", { ascending: true })` (unique tie-breaker prevents vehicles with identical daily rates from duplicating or disappearing across pages).
- **PostgREST `PGRST103` (416 Range Not Satisfiable) Safety:**
  - If an out-of-range page triggers `PGRST103`, the loader falls back to an exact head-count query using identical visibility predicates and marks `isOutOfRange = true` so the page invokes `notFound()`.

---

## 3. Vehicle Visibility & Cache Safety Rules

All SQL visibility filters now execute **in PostgreSQL before `.range(from, to)`** (and identically on `{ count: "exact" }`), directly hitting the existing partial index `idx_vehicles_public_visibility (organization_id, is_public, status) WHERE is_deleted = false`:

1. `vehicles.organization_id = org.id`
2. `vehicles.status = 'approved'`
3. `vehicles.is_deleted = false`
4. `vehicles.is_public = true`
5. `organizations.status = 'approved'` (inner join + `getCachedApprovedOrg`)
6. `branches.status = 'approved'` (inner join)
7. `branches.is_deleted = false` (inner join)
8. **Live Subscription Enforcement & Cache Invalidation:**
   - Verified `src/lib/billing/sync-vehicle-visibility.ts` invalidates tags `"vehicles"`, `"public"`, `"vendors"`, and `` `vendor-${organizationId}` `` on subscription state changes.
   - To eliminate **even wall-clock expiry lag** between 6-hour reconciliation cron runs, `getEffectiveVendorPlan({ organizationId, supabase })` now executes **live outside `safeUnstableCache`** (memoized per-request with React `cache()`).
   - If a vendor's subscription expires or is canceled (`requiresPayment || !planCode`), `getVendorVehiclesPage()` immediately returns `{ vehicles: [], totalCount: 0 }` on Page 1 and `isOutOfRange: true` (`notFound()`) on Page 2+ — the 1-hour fleet cache is never consulted for an inactive vendor.
   - Active vendor pages remain cached per `(organizationId, page, pageSize)` under `safeUnstableCache` (`revalidate: 3600`, tags `["vehicles", "public", "vendors", `vendor-${organizationId}`]`).

---

## 4. URL Examples & SEO Validation

| URL | Expected & Verified Behavior | Canonical | Title | Robots |
| --- | --- | --- | --- | --- |
| `/vendors/<slug>` | Page 1 (vehicles `1–12`), HTTP 200 | `https://www.hirecarmarketplace.com.au/vendors/<slug>` | `<Name> - Car Rental in <City>, <State>` | `index, follow` |
| `/vendors/<slug>?page=1` | Clean redirect to `/vendors/<slug>` (eliminates duplicate Page 1 URL) | `https://www.hirecarmarketplace.com.au/vendors/<slug>` | Same as Page 1 | `index, follow` |
| `/vendors/<slug>?page=2` | Page 2 (vehicles `13–24`), HTTP 200 | `https://www.hirecarmarketplace.com.au/vendors/<slug>?page=2` (self-referencing) | `<Name> - Vehicles - Page 2` | `index, follow` |
| `/vendors/<slug>?page=3` | Page 3 (vehicles `25–36` / `25–35`), HTTP 200 | `https://www.hirecarmarketplace.com.au/vendors/<slug>?page=3` (self-referencing) | `<Name> - Vehicles - Page 3` | `index, follow` |
| `/vendors/<slug>?page=0`, `-1`, `abc`, `1.5`, `02`, `""`, `?page=2&page=3` | `notFound()` (Page Not Found UI + `<meta name="robots" content="noindex">`) | — | — | `noindex` |
| `/vendors/<slug>?page=N` (`N > totalPages`) | `notFound()` (Page Not Found UI + `<meta name="robots" content="noindex">`) | — | — | `noindex` |

- Crawlable `<a href>` anchors rendered on server (`<Link>`): Page 1 links cleanly to `/vendors/<slug>` without `?page=1`; Page 2+ links to `/vendors/<slug>?page=N`; no `#page=2` fragments; no obsolete `rel="prev"`/`rel="next"`; no sitemap modifications.
- `VendorDigitalCard` continues pointing its QR code and vCard URL to the vendor's clean base profile URL (`/vendors/<slug>`).

---

## 5. Validation Command Outputs

All required checks ran against the final implementation on `feature/vendor-profile-pagination`:

| Command | Exit Code | Actual Observed Result |
| --- | --- | --- |
| `npx tsc --noEmit` | `0` | Zero TypeScript errors |
| `npx eslint "src/lib/vendor/fleet-pagination.ts" "src/components/vendor/vendor-fleet-pagination.tsx" "src/app/(public)/vendors/[slug]/page.tsx" "src/__tests__/vendor-profile-pagination.test.tsx"` | `0` | Zero lint errors, zero warnings |
| `npx vitest run --maxWorkers=4` | `0` | **91 passed (91)** test files, **714 passed (714)** tests (including 22 new tests in `src/__tests__/vendor-profile-pagination.test.tsx` and 0 regressions across all existing suites) |
| `npm run build` | `0` | Next.js 16.2.6 (Turbopack) compiled cleanly in ~23s; TypeScript passed; 81/81 static pages generated; `/vendors/[slug]` built as `ƒ (Dynamic)` |

---

## 6. Local Production-Server URL QA & Responsive Verification

Tested against `npx next start -p 3099` (compiled production build) connected to the local development/staging Supabase database configured in `.env.local` (read-only; zero DB writes):

- **Seeded local vendor with 2 vehicles (`/vendors/melbourne-drive-co`):**
  - Base URL: HTTP `200`, 2 vehicle cards rendered, pagination hidden (`<= 12`), canonical `https://www.hirecarmarketplace.com.au/vendors/melbourne-drive-co`, `robots: index, follow`, `VendorDigitalCard` intact.
  - `?page=1`: Cleanly redirected to `/vendors/melbourne-drive-co`.
  - `?page=2`, `?page=0`, `?page=-1`, `?page=abc`: Rendered `Page not found` with `<meta name="robots" content="noindex">`.
- **Seeded local vendor with 0 vehicles (`/vendors/brisbane-coastal-rentals`):**
  - Base URL: HTTP `200`, existing `No vehicles available` EmptyState preserved, pagination hidden.
  - `?page=2`: Rendered `Page not found` with `<meta name="robots" content="noindex">`.
- **Responsive Viewport Audit (all 8 required widths, zero `pageerror`):**
  - `1440px`, `1280px`, `1024px`, `768px`, `430px`, `390px`, `360px`, `320px` — **0px horizontal overflow** (`scrollWidth <= innerWidth`) across every viewport.
- **Captured Local Screenshots (saved outside repo in conversation artifact directory):**
  - Desktop `1440px`: `vendor-pagination-local-1440.png`
  - Mobile `390px`: `vendor-pagination-local-390.png`
  - Mobile `320px`: `vendor-pagination-local-320.png`

---

## 7. Explicitly Noted Items Not Yet Measured Against Production Dataset

1. **Live Production-Database Multi-Page URL QA (Techtonika 3 vehicles, EASY WAY 48 vehicles / 4 pages, OCR 17 vehicles / 2 pages):**
   - Local `.env.local` intentionally points to the development/staging Supabase project (6 seeded test vendors with 0–2 vehicles each), so production slugs (`techtonika-autolink-pty-ltd-nsj95`, `hire-car-gw5ea`, `ocr-car-rentals-9v88t`) do not exist in the local DB.
   - All exact fleet counts (`3`, `12`, `13`, `17`, `24`, `25`, `35`, `48`), zero-overlap/zero-omission invariants, `?page=1` redirects, browser Back/Forward/Refresh transitions, and SEO metadata were verified exhaustively in automated Vitest integration tests (`src/__tests__/vendor-profile-pagination.test.tsx`).
   - Live browser URL QA + multi-page pagination screenshots for Techtonika (3), EASY WAY (48), and OCR (17) should be executed read-only against the **Vercel Preview deployment** once you approve committing, pushing, and opening a PR.
2. **Streaming `loading.tsx` HTTP Status Note:**
   - Because `src/app/(public)/vendors/[slug]/loading.tsx` already exists as a segment-level Suspense boundary, Next.js 16 streams HTTP `200` headers immediately and injects `<meta name="robots" content="noindex">` + the `Page not found` UI when `notFound()` runs (standard Next.js App Router streaming behavior documented in `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/not-found.md`).
   - We did **not** remove `loading.tsx` so existing loading skeletons remain untouched. If strict non-streaming HTTP `404` response headers on invalid `?page=` URLs are desired over the segment-level `loading.tsx` skeleton, we can evaluate replacing `loading.tsx` with an inner `<Suspense>` boundary in a follow-up with your approval.
3. **Optional Future Index Recommendation (No Migration Applied):**
   - Existing `idx_vehicles_public_visibility (organization_id, is_public, status) WHERE is_deleted = false` is already utilized by the query and is fast for current fleet sizes (max 48 vehicles/vendor). For future fleets exceeding 500+ vehicles per vendor, an optional covering index `(organization_id, price_per_day_aud ASC, id ASC) WHERE status = 'approved' AND is_deleted = false AND is_public = true` can eliminate in-memory sorts.

---

**Phase B & Local Validation Complete.** Waiting for your explicit approval before committing, pushing, opening a PR, or running Vercel Preview QA.
