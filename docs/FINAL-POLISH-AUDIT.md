# Hire Car Marketplace — Final Polish Audit

**Branch:** `feature/final-polish-logo-cards-listing` (branched from `origin/master` @ `70f29e7`)  
**Audit Date:** 2026-12-18  
**Scope:** Read-only audit prior to implementation across Workstream 1 (Header Logo Size), Workstream 2 (Unified Vehicle-Card Image Display), and Workstream 3 (Vendor Listing Status Flow & Optional ABN).

---

## 1. Workstream 1 — Header Logo Audit

### Current Asset & Rendered Dimensions
- **Source file:** `public/LOGO.png` (`1600 × 800 px`, 2.00:1 canvas aspect, 754 KB).
- **Visible artwork bounding box inside `public/LOGO.png`:** `1329 × 374 px` (3.55:1 aspect), with `213 px` empty white padding on top, `213 px` on bottom (53.25% of canvas height is blank whitespace), `137 px` left, and `134 px` right.
- **Root cause of undersized desktop logo on production:**
  1. `src/components/brand-logo.tsx` (line 17) sets default classes:
     ```tsx
     className={cn("relative h-[40px] w-[160px] md:h-[44px] md:w-[176px] shrink-0", className)}
     ```
  2. `src/components/site-header.tsx` (line 221) passes:
     ```tsx
     className="h-[48px] w-[180px] transition-transform duration-300 group-hover:scale-105 sm:h-[56px] sm:w-[220px]"
     ```
  3. Because `tailwind-merge` only deduplicates classes at the same responsive prefix, `md:h-[44px] md:w-[176px]` in `BrandLogo` **overrides** `sm:h-[56px] sm:w-[220px]` on all desktop viewports (`>= 768px`).
  4. Measured live on `https://www.hirecarmarketplace.com.au/` at `1440 × 900`:
     - Header navbar height: `73 px`
     - Logo container box: `176 × 44 px` (shrunk from intended `56 px` down to `44 px`)
     - Actual visible artwork rendered inside `176 × 44 px` (due to `object-contain` on 2:1 canvas with 53.25% vertical whitespace): **`~73 × 20.5 px`** — visibly tiny relative to the `152 × 44 px` CTA pill and navigation links.
  5. `BrandLogo` also hardcoded `sizes="(max-width: 640px) 140px, 176px"`, under-declaring desktop width.

### All `BrandLogo` Call Sites Audited
| File | Current Usage | Action Plan |
| --- | --- | --- |
| `src/components/brand-logo.tsx` | Shared logo wrapper with `md:h-[44px] md:w-[176px]` override bug | Fix default class precedence; render crisp lossless-trimmed `/LOGO-mark.png` (keeping `/LOGO.png` untouched for emails/OG) and accept custom `sizes` |
| `src/components/site-header.tsx` | Shared public header (desktop + mobile drawer) | Upgrade to clean Turo-proportioned prominence (`h-[34px] w-[116px] sm:h-[40px] sm:w-[136px] lg:h-[44px] lg:w-[152px]` of pure trimmed artwork), keeping navbar height compact (`<= 76 px`), single-line desktop nav, zero mobile overflow at 320px |
| `src/components/dashboard-shell.tsx` | Admin / Vendor top bar + mobile drawer | Preserve Admin/Vendor pill badge and "Public marketplace" button untouched; keep proportional balanced size |
| `src/components/admin/admin-sidebar.tsx` | Admin sidebar brand | Keep clean proportional sizing |
| `src/components/site-footer.tsx` | Footer white pill logo | Keep clean proportional sizing inside white pill |
| `src/components/auth/AuthPanel.tsx` | Sign-in / Sign-up header | Keep clean proportional sizing |
| `src/app/not-found.tsx` | 404 page | Keep clean proportional sizing |
| `src/lib/email/ses.ts` | Transactional emails (`/LOGO.png`) | Untouched — `/LOGO.png` preserved unmodified |

---

## 2. Workstream 2 — Vehicle-Card Image Display Audit

### Customer-Facing Card Surface Inventory
Every customer-facing vehicle listing surface in `src/` was audited:

| Surface | File(s) | Card Renderer | Frame / Fit | Deviations Found |
| --- | --- | --- | --- | --- |
| Homepage Featured Vehicles | `src/app/page.tsx` | `<VehicleCard variant="featured" />` | `VehicleCardImageFrame` (`aspect-[7/5]`, `bg-white`, `object-contain object-center`) | None (uses shared frame) |
| Search Grid & List | `src/app/(public)/search/search-client.tsx` | `<VehicleCard variant="grid" \| "list" />` | `VehicleCardImageFrame` (`aspect-[7/5]`, `bg-white`, `object-contain object-center`) | None (uses shared frame) |
| City Location Pages | `src/app/(public)/locations/[city]/page.tsx` via `src/components/locations/location-filter-results.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Suburb & City/Category Location Pages | `src/app/(public)/locations/[city]/[segment]/page.tsx`, `src/app/(public)/locations/[city]/airport/page.tsx`, `src/components/pseo/city-category-hub.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Category National Pages | `src/app/(public)/categories/[category]/page.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Specialty Intent Pages | `src/app/(public)/car-hire/[intent]/page.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Vendor Storefront | `src/app/(public)/vendors/[slug]/page.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Similar Vehicles (Detail Page) | `src/components/similar-vehicles.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Saved Vehicles | `src/app/customer/saved/page.tsx` | `<VehicleCard />` | `VehicleCardImageFrame` | None |
| Detail Page Gallery | `src/components/image-gallery.tsx` | `ImageWithFallback` (`object-contain object-center`) | `aspect-[4/3]`, `bg-white` | None |

### Non-Vehicle `object-cover` Surfaces (Intentionally Preserved)
- `src/components/location-card.tsx` (city hero cards), blog cards (`src/app/(public)/blog/...`), about/for-vendors background banners, homepage hero banner, vendor logo avatar (`rounded-full`). None are vehicle listing cards.

### Root Cause Classification of Perceived Inconsistency on Production
Live read-only inspection of `https://www.hirecarmarketplace.com.au/` (8 homepage cards) and `https://www.hirecarmarketplace.com.au/search` (20 search cards) verified:

- **(A) CSS / Component / Loader Hardening Items:**
  - Zero production vehicle cards currently apply `object-cover` or `resize=cover` (`objectFit === "contain"` on 20/20 `/search` cards and 6/6 loaded homepage photo cards; 2 homepage cards have no image and cleanly show the white silhouette SVG).
  - `VehicleCardImageFrame` inside `src/components/vehicle-card.tsx` was not exported as a public shared primitive; exporting it alongside explicit `data-testid="vehicle-card-image-frame"` and verifying `sizes` across grid/list/compact prevents future regressions.
  - `VehicleCardImageFrame` wraps images with `bg-white` (`aspect-[7/5]`, `overflow-hidden`, zero inner padding, zero hover zoom). On `list` view and 3-col grids, `sizes` should ensure crisp full-width delivery without downscaling.
  - Note: Returning browsers that have not refreshed past old SW caches are protected by `public/sw.js` v5 (`networkFirst` on navigations).

- **(B) Source Photos Already Tightly Cropped or Wide/Square Aspect (Vendor-Uploaded Bitmaps — Do NOT Stretch/Fake):**
  Observed directly on live production `/search`:
  1. `e6281b92-4174-4886-8ba8-3e60e651577e` — *2023 Toyota Camry Hybrid (Automatic)*: `900 × 388` (`2.32:1` panoramic cutout) → large white bands top/bottom inside `7:5`.
  2. `94fd96c5-00a9-44ba-a461-7f0c6f5d0fab` — *2024 MG MG3* (Bankstown): `474 × 266` (`1.78:1` 16:9 low-res thumbnail) → white bands top/bottom.
  3. `b3e78536-32c6-45f6-9db2-5aed39d83ecc` — *2024 MG MG3* (Perth): `235 × 132` (`1.78:1` ultra-low-res thumbnail) → white bands top/bottom.
  4. `3a6245c6-9c9c-4607-8e11-147b690f65e4` — *2024 Toyota Corolla*: `474 × 266` (`1.78:1`) → white bands top/bottom.
  5. `b80fb16b-f79e-4d87-885e-41ad239f85f8` — *2024 Toyota Corolla Hybrid*: `1280 × 720` (`1.78:1` YouTube `maxresdefault.jpg`) → white bands top/bottom.
  6. `3f520dd4-2fe0-41c4-9c5d-0af6dc70dd7f` — *2021 Toyota Corolla*: `736 × 736` (`1.00:1` square) → white bands left/right.
  7. `b3de2595-d34c-42dd-8a68-1919c2321b5a` — *2011 Hyundai i20* (Manly): `474 × 334` (`1.42:1`, tightly framed original photograph).
  8. `9cf95ef9-551d-42be-b116-849f2e188549` — *2011 Hyundai i20* (The Ponds) & `9000a52f-8dad-44c6-ab68-87c88698ab47` — *2019 Toyota Vitz Hybrid*: `1024 × 768` (`1.33:1` 4:3 outdoor photo).

- **(C) Non-Exterior Primary Image Selection (Vendor Upload Order — Reported Separately, Never Reordered Automatically):**
  1. `848eef72-289c-4f64-8ed2-33db9e6778c1` — *2023 MG 3 Excite* (Saint Marys, NSW): primary image (`sort_order = 0`) is an **interior dashboard screenshot** (`1781599893176-Screenshot_2026-06-16_at_6.42.01_pm.png`, `1130 × 602`, `1.88:1`). Because it is a dark close-up dashboard image rather than a full exterior vehicle shot, it visually reads as "cropped" next to exterior cards. Recommend operator/admin upload or designate an exterior photo as primary.

---

## 3. Workstream 3 — Vendor Vehicle-Listing Status Flow & Optional ABN Audit

### Exact Code Paths Causing Auto-Suspension or Blocking Blank Optional Fields

1. **AI Moderation Auto-Suspension on `createVehicle` (`src/app/vendor/vehicles/actions.ts`, lines 297–317):**
   - Calls `evaluateVehicleListing(...)` (Gemini AI) on every vehicle creation.
   - Whenever `!moderation.isApproved`, overrides `vehicleStatus = "suspended"`!
   - Listings with brief titles or empty optional `notes` can be silently auto-suspended at creation time, hiding them from the marketplace and forcing manual admin recovery.

2. **AI Moderation Auto-Suspension on `updateVehicle` (`src/app/vendor/vehicles/actions.ts`, lines 565–584):**
   - Calls `evaluateVehicleListing(...)` on material edits (`title`, `make`, `model`, `year`, `category`, `price_per_day_aud`) and sets `updateData.status = "suspended"` when `!moderation.isApproved`.
   - Also previously cleared `suspended_at = null` when `moderation.isApproved` even if an admin had manually suspended the listing!

3. **Subscription Demotion inside `syncVehicleCompletenessStatus` (`src/app/vendor/vehicles/actions.ts`, lines 78–119):**
   - Conflated `status` (approval state) with subscription state by flipping `status` from `"approved"` to `"pending"` when `!limitInfo.hasActiveSubscription`.
   - Correct separation: `status` stays `"approved"` (live-by-default unless manually moderated by admin), while `is_public` + subscription visibility checks hide listings when a vendor's subscription is inactive or expired.

4. **ABN Hard-Required Across Zod, UI, RPCs, and Database Schema:**
   - **Database (`public.organizations`):**
     - `abn` column is `NOT NULL`.
     - Constraint `organizations_abn_check`: `CHECK ((abn ~ '^[0-9]{11}$'::text))`.
     - `app_private.create_vendor_onboarding` inserts `p_abn` directly and sets org/branch status to `'pending'`.
     - `public.admin_create_vendor_and_branch` inserts `p_org_abn` directly without `NULLIF(TRIM(...), '')`.
   - **Zod Validation:**
     - `src/lib/validation/schemas.ts`: `onboardingSchema.abn` and `transferBranchSchema.abn` use strict required `abnSchema` (fails when blank).
     - `src/lib/validation/admin-panel.ts`: `createVendorOrgSchema.abn` requires 11 digits (fails when blank).
   - **UI Forms:**
     - `src/app/vendor/onboarding/_components/step-business-details.tsx`: labels ABN without "(Optional)".
     - `src/app/admin/subscriptions/create-vendor-branch-modal.tsx`: `<input required>` and label `"ABN (11 Digits) *"`.
     - `src/app/admin/branches/transfer-branch-dialog.tsx` & `src/app/vendor/branches/transfer-branch-dialog.tsx`: client check rejects empty `rawAbn` and marks `<Input required>`.
   - **Null-Safety Risks When `abn` Is `NULL`:**
     - `src/app/admin/subscriptions/subscriptions-client.tsx` (line 119): `v.abn.toLowerCase()` would throw on `null`.
     - `src/app/admin/leads/share-lead-dialog.tsx` (line 103, 289, 339): `v.abn.includes(q)` would throw on `null`.
     - `src/app/vendor/branches/page.tsx` (line 43): renders `ABN {organization.abn}` even if blank.

5. **Payment Enforcement Preservation (`is_public` & Active Subscription Visibility):**
   - `origin/master` @ `70f29e7` predates the unmerged `feature/strict-payment-enforcement` branch.
   - Public fetchers (`src/lib/search/typesense.ts`, `src/lib/data/featured.ts`, `src/lib/data/public.ts`, `src/app/(public)/vendors/[slug]/page.tsx`) must gracefully respect `vehicles.is_public !== false` (with schema-column fallback if `is_public` is not yet migrated in an environment) and `createVehicle` / `processBulkUpload` / `POST /api/v1/vehicles` should populate `is_public: limitInfo.hasActiveSubscription` when the column exists. This ensures an expired-subscription vendor's `approved` vehicle stays hidden from public search/pages while never being suspended or deleted.
