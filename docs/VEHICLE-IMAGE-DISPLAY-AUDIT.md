# Vehicle Image Display Audit & Root-Cause Analysis

**Audit Date:** 2026-12-16  
**Target Branch:** `master` (`e88fc25`, audited locally on `fix/vehicle-image-display-audit`)  
**Next.js Version:** `16.2.6` (verified against `node_modules/next/dist/docs/01-app/03-api-reference/02-components/image.md`)  
**Scope:** End-to-end vehicle photograph pipeline across all customer-facing cards, detail galleries, URL normalization, Next.js Image loader, primary-image selection, and admin/vendor thumbnail consistency.

---

## 1. Components Responsible for Rendering Listing Images

1. **`src/components/vehicle-image.tsx`** (`VehicleImage`, `sanitizeVehicleImageClassName`)
   - Wraps `ImageWithFallback` (`next/image`) with `VEHICLE_IMAGE_FIT_CLASS = "object-contain object-center"`.
   - Strips forbidden cropping or hover-zoom utilities (`object-cover`, `object-fill`, `object-none`, `object-scale-down`, `group-hover:scale-*`) at runtime.
2. **`src/components/image-with-fallback.tsx`** (`ImageWithFallback`)
   - `"use client"` wrapper around `next/image` (`Image`) handling `onError` fallback rendering (`ImageIcon` + `alt` label on `bg-slate-100`) and passing `unoptimized` for local `/...` paths.
3. **`src/components/vehicle-card.tsx`** (`VehicleCard`)
   - Renders all customer-facing listing cards across 3 layout modes:
     - `default` / `featured` / `grid`: full-width `aspect-[16/10]` white frame with `<VehicleImage fill ... />`.
     - `list`: horizontal card (`sm:w-72 shrink-0 aspect-[16/10] sm:aspect-auto sm:min-h-[190px]`).
     - `compact`: mini horizontal card (`w-36 aspect-[16/10] shrink-0`).
4. **`src/components/image-gallery.tsx`** (`ImageGallery`)
   - Detail-page vehicle gallery (`aspect-[4/3]` `.gallery-main-frame`, `h-20 w-32` desktop thumbnails, and full-screen modal).
   - Main frame uses `ImageWithFallback`; thumbnail strip and full-screen modal currently render raw `next/image` `<Image>`.
5. **Non-vehicle cards (audited for separation):**
   - `src/components/location-card.tsx` (`LocationCard`): city destination backdrop cards intentionally use `object-cover` + `group-hover:scale-105`.
   - `src/components/promo-card.tsx` (`PromoCard`): unused promotional banner component using background-cover styling.
   - `src/components/vehicle-card.tsx` vendor avatar (`vendorLogoUrl`): small circular operator badge (`rounded-full`) uses `object-cover` only if present (currently unused on default cards).

---

## 2. Customer-Facing Pages Using Vehicle Card / Gallery Components

Every public vehicle grid and card surface imports the shared `VehicleCard` component:

| Surface | Route / File | Grid / Variant |
|---|---|---|
| Homepage Featured Vehicles | `src/app/page.tsx` | 4-col grid (`variant="featured"`) |
| Marketplace Search | `src/app/(public)/search/search-client.tsx` | Grid 1/2/3/4-col (`variant="grid"`) + List (`variant="list"`) |
| City Location Pages | `src/app/(public)/locations/[city]/page.tsx` via `src/components/locations/location-filter-results.tsx` | 1/2/3-col grid (`variant="default"`) |
| Suburb Location Pages | `src/app/(public)/locations/[city]/suburbs/[suburb]/page.tsx` via `LocationFilterResults` | 1/2/3-col grid (`variant="default"`) |
| City + Segment Pages | `src/app/(public)/locations/[city]/[segment]/page.tsx` | Grid (`variant="default"`) |
| City Airport Pages | `src/app/(public)/locations/[city]/airport/page.tsx` | Grid (`variant="default"`) |
| Category Pages | `src/app/(public)/categories/[category]/page.tsx` | 1/2/3-col grid (`variant="default"`) |
| Intent Landing Pages | `src/app/(public)/car-hire/[intent]/page.tsx` | Grid (`variant="default"`) |
| City + Category Hub | `src/components/pseo/city-category-hub.tsx` | 1/2/3-col grid (`variant="default"`) |
| Vendor Storefront | `src/app/(public)/vendors/[slug]/page.tsx` | 1/2/3-col grid (`variant="default"`) |
| Customer Saved Vehicles | `src/app/customer/saved/page.tsx` | 1/2/3-col grid (`variant="default"`) |
| Vehicle Detail Gallery + Similar | `src/app/(public)/cars/[slug]/page.tsx`, `src/components/similar-vehicles.tsx` | `ImageGallery` + 4-col `VehicleCard` |

Admin & vendor fleet surfaces (`src/app/admin/listings/listings-table.tsx`, `src/components/admin/vendor-fleet-manager.tsx`, `src/app/vendor/vehicles/page.tsx`, `src/app/vendor/vehicles/vehicle-form.tsx`) also use `VehicleImage` / `object-contain` on `bg-white`.

---

## 3. Existing Image Container Dimensions

Measured locally on `http://localhost:3005` via headless Chromium (Playwright MCP) at `1440x900` and `375x812`:

- **Homepage (`1440x900`, 4-col `featured`)**: `288 x 180px` (`1.6:1` / `aspect-[16/10]`, `12px` inner padding).
- **Search Grid (`1440x900`, 3-col with filter sidebar)**: `319 x 199px` (`1.603:1` / `aspect-[16/10]`, `12px` inner padding).
- **Search List (`1440x900`, `variant="list"`)**: `288 x 192px` (`sm:w-72`, `sm:min-h-[190px]`, `12px` inner padding).
- **Search Mobile (`375x812`, 1-col)**: `334 x 209px` (`1.598:1` / `aspect-[16/10]`, `10px` inner padding).
- **Vehicle Detail Main Gallery (`1440x900`)**: `787 x 590px` (`4:3`, `.gallery-main-frame`, capped at `max-height: 50vh` in mobile landscape via `globals.css`).
- **Detail Thumbnails**: `128 x 80px` (`w-32 h-20`, `2px` inner padding).

---

## 4. Current Image-Fitting Rules

- All `VehicleCard` variants and `ImageGallery` frames currently apply `object-fit: contain` and `object-position: 50% 50%` (`object-contain object-center`) over `bg-white`.
- **Gap identified in `VehicleCard` (`default`/`grid`/`featured`)**: the image wrapper div (`src/components/vehicle-card.tsx:278`) sits inside a flex column (`flex flex-col h-full`) **without `shrink-0`**, allowing flex compression on taller rows if sibling badges/text stretch card height.
- **Gap identified in `VehicleCard` `padding` + fallback placement**: `p-2.5 sm:p-3` / `p-2` / `p-3` is applied directly to the `<VehicleImage fill>` `<img>` element rather than its container frame. When `ImageWithFallback` renders its errored fallback `<div>` (`absolute inset-0`), the padding is bypassed, and applying padding directly on `<img>` causes the error fallback box to touch rounded corners.

---

## 5. Image Source and Storage Pipeline

1. **Upload (`src/app/vendor/vehicles/image-actions.ts`)**: Images upload unmodified (`arrayBuffer`) to Supabase Storage (`vehicle-images` for approved organizations, `pending-vehicle-images` otherwise).
2. **DB Storage (`vehicle_images` table)**: Columns are `id`, `vehicle_id`, `storage_path`, `alt_text`, `sort_order` (integer default `0`), `approved`, `created_at`. There is **no** `is_primary`, `shot_type`, or `is_exterior` column.
3. **URL Resolution (`src/lib/image-utils.ts`)**:
   - `buildStorageUrl(supabaseUrl, img)` generates `/storage/v1/object/public/{bucket}/{cleanPath}` or calls `normalizeVehicleImageUrl(rawPath)` for full HTTP URLs.
   - `normalizeVehicleImageUrl` rewrites `/storage/v1/render/image/public/` back to `/storage/v1/object/public/` and deletes `width`, `height`, `resize`, `quality`, `format`, `fit`, `crop` params on Supabase URLs; sets `fit=max` and deletes `crop` on Unsplash; and forces `resize=contain` / `fit=contain` (deleting `crop`) on arbitrary external URLs.
4. **Search Index (`src/lib/search/typesense.ts`)**:
   - `buildTypesenseVehicleDocument` sets `primary_image_url` using `normalizeVehicleImageUrl(buildStorageUrl(...))`.
   - `searchVehicles` also passes `doc.primary_image_url` through `normalizeVehicleImageUrl(...)` at read time.
   - **Historical Note**: Until PR #30 (`a405fd4`) merged immediately prior to this audit, production `master` served stale `sw.js v4` (`staleWhileRevalidate`) and older Typesense/cached URLs containing `resize=cover`, which caused pre-cropped bitmaps on first load.
5. **Custom Loader (`src/lib/image-loader.ts`) & `next/image` `srcset` Distortion**:
   - `next.config.ts` sets `images: { loader: "custom", loaderFile: "./src/lib/image-loader.ts" }`.
   - When `NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS !== "true"` (default) or on local `127.0.0.1`/`localhost`, `customImageLoader` returns the **exact same URL** for every requested Next.js `width` (`256w..3840w`).
   - Next.js `<Image>` still emits a 10-entry `srcset` containing identical URLs (`... 256w, ... 3840w`), which triggers Next.js 16 dev warning `next-image-missing-loader-width` and causes Chromium to normalize `HTMLImageElement.naturalWidth` by density descriptor (observed locally as `naturalWidth: 112` on homepage and `256` on detail gallery vs true `1124px`).

---

## 6. Whether `object-cover` Is Used

- **Listing cards & vehicle galleries**: **No** (`object-cover` is completely removed from `VehicleCard`, `VehicleImage`, `ImageGallery`, and vendor/admin vehicle previews).
- **Intentional non-vehicle surfaces only**: `LocationCard` (city hero photos), homepage hero background, `/about`, `/blog`, `/for-vendors`, and brand logo preview (`brand-form.tsx`) retain `object-cover`.

---

## 7. Whether Hover Scaling Causes Clipping

- `VehicleImage` explicitly strips `group-hover:scale-*` utilities (`FORBIDDEN_FIT_OR_ZOOM_TOKEN`).
- Grid/list `VehicleCard` items do **not** apply scale transforms on hover (`group-hover/btn:translate-x-0.5` only moves the small button arrow).
- `.card-lift:hover` in `src/app/globals.css:242` (used on `variant="compact"` only) translates `-4px` and scales the outer `<Card>` uniformly by `1.01`, which does not clip the inner `object-contain` photograph.

---

## 8. Whether Any Source Transformation Is Cropping Photographs

- **In current code (`origin/master` @ `e88fc25`)**: `customImageLoader` uses `resize=contain` when `NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS === "true"`, and strips all crop/render transforms otherwise. `normalizeVehicleImageUrl` strips `resize=cover`, `fit=crop`, and `crop` across Supabase, Unsplash, and external URLs.
- **Confirmed historical/cache gap**:
  - `getVehicleImages()` (`src/lib/image-utils.ts:239`) did **not** run `normalizeVehicleImageUrl()` on fallback `customImages` (`featuredImage`, `image`, `thumbnail`, `images[]`, `gallery[]`).
  - `VehicleCard` did **not** normalize `vehicle.imageUrl` defensively at render time if an upstream caller/cache passed a raw `?resize=cover` or empty string `""`.
  - Any stale pre-PR#30 Typesense records or unpurged CDN responses in production until `POST /api/search/reindex` / `npx vercel --prod` runs would still hold legacy URL strings (mitigated at read time in `typesense.ts`, plus render-time normalization in `VehicleCard`).

---

## 9. Whether Primary-Image Selection Is Correct

**Root-cause classification: Data / Upload Order (`C`) + Minor Tie-Breaking Code Gap (`A`)**

1. **Deterministic Tie-Breaking Gap (Confirmed in Code)**:
   - `resolveVehicleImage` (`image-utils.ts:142`), `resolveGalleryImages` (`image-utils.ts:186`), `buildTypesenseVehicleDocument` (`typesense.ts:717`), and `cars/[slug]/page.tsx:73` sort `vehicle_images` solely by `a.sort_order - b.sort_order`.
   - `vehicle_images.sort_order` defaults to `0`, and relational queries in `public.ts`, `featured.ts`, `vendors/[slug]/page.tsx`, and `saved/page.tsx` omit SQL ordering on `vehicle_images`. If two rows share `sort_order`, card image #1 and gallery image #1 can differ depending on Postgres heap return order.
2. **Interior / Boot Primary Photograph Issue (Confirmed Data Cause — Non-Destructive)**:
   - Inspection of `supabase/migrations/20260527100000_initial_enterprise_marketplace.sql` (`vehicle_images`), `vehicle-form.tsx`, `actions.ts`, and `image-actions.ts` confirms the marketplace has **no** `is_primary` / `shot_type` column and **no** gallery reorder/cover selector in the UI.
   - Whichever photograph is uploaded first (`sort_order = 0`) is always selected as primary.
   - Therefore, listings displaying an open boot (e.g., Toyota Vitz) or interior shot (e.g., Kia Carnival) on cards have that photograph stored at the lowest `sort_order` in production Supabase data, or have tightly cropped original source JPEGs uploaded by vendors (Issue **B** / **C**). Per safety rules, existing production database records and uploaded photographs are **not** mutated or reordered automatically.

---

## 10. Summary of Root Causes (Separated by Category)

- **A. Photograph Presentation (Code/CSS)**:
  1. *(Historical — merged immediately prior in PR #30)* `sw.js v4` (`staleWhileRevalidate`) + pre-PR#28 `object-cover` HTML caused stale cropped cards on returning browsers.
  2. *(Confirmed)* `VehicleCard` grid/default/featured image frame lacks `shrink-0` (`vehicle-card.tsx:278`), risking flex vertical compression when card bodies vary in height.
  3. *(Confirmed)* Inset padding (`p-2.5 sm:p-3`) sits on `<img>` instead of the frame wrapper, leaving `ImageWithFallback` error placeholders unpadded; empty `src=""` is not guarded in `ImageWithFallback` / `VehicleCard`.
  4. *(Confirmed)* `VehicleCard` grid `sizes` ends at `25vw`, slightly under-sizing 3-column desktop grids (`/search`, `/locations/[city]`, `/categories/[category]`, `/vendors/[slug]`).
  5. *(Confirmed)* `ImageGallery` thumbnails and modal use raw `<Image>` instead of `<ImageWithFallback>`, showing broken browser icons if a thumbnail URL fails.
  6. *(Confirmed)* `customImageLoader` produces identical-URL 10-entry `srcset` attributes when Supabase Image Transformations are disabled, triggering `next-image-missing-loader-width` warnings and Chromium `naturalWidth` descriptor scaling.
- **B. Photograph Source Problem**:
  - Some vendor-uploaded source photos (tightly cropped vans/sedans or studio cutouts) arrive pre-cropped in the original Storage object; CSS `object-contain` preserves 100% of the uploaded frame but cannot restore pixels absent from the source file.
- **C. Primary Photograph Selection**:
  - Code tie-breaking gap when `sort_order` values match (fixable cleanly with a shared deterministic `sortVehicleImages` helper).
  - Interior/boot first-image complaints (e.g., Toyota Vitz open boot, Kia Carnival interior) stem from vendor upload order (`sort_order = 0` in DB) rather than CSS or gallery lookup bugs.

---

## 11. Exact Files Requiring Modification

1. `src/lib/image-utils.ts` — Add shared deterministic `sortVehicleImages()`, ensure `getVehicleImages()` normalizes custom URLs via `normalizeVehicleImageUrl()`, and keep `resolveVehicleImage` / `resolveGalleryImages` aligned.
2. `src/components/image-with-fallback.tsx` — Guard empty/blank `src` cleanly before `<Image>`, bypass duplicate-URL `srcset` generation (`unoptimized`) for local & non-transformed direct Supabase Storage URLs, and preserve clean fallback rendering.
3. `src/components/vehicle-card.tsx` — Add `shrink-0` to the `aspect-[16/10]` frame, keep frame padding cleanly around the inner fill container, normalize/guard `vehicle.imageUrl` via `normalizeVehicleImageUrl` at render time, and update `sizes` fallback to `33vw` on desktop grids.
4. `src/components/image-gallery.tsx` — Route thumbnails and full-screen modal through `ImageWithFallback` with `object-contain` preserved so broken URLs never show broken image icons.
5. `src/lib/search/typesense.ts` — Reuse shared `sortVehicleImages` when selecting `primary_image_url` during indexing.
6. `src/app/(public)/cars/[slug]/page.tsx` — Reuse `sortVehicleImages` for OpenGraph `firstApproved` primary selection consistency.
7. `src/__tests__/vehicle-image-full-display.test.tsx` — Add regression coverage for `shrink-0`, empty/stale `src` safety, deterministic tie-breaking, `ImageGallery` error fallback resilience, and `customUrls` normalization.

---

## 12. Recommended Minimal Changes

- Keep all existing card layouts, `aspect-[16/10]` geometry, `bg-white` framing, typography, pricing badges, favourite button, and orange CTAs untouched.
- Harden flex height locking (`shrink-0`), frame padding separation, deterministic primary-image sorting, render-time URL/empty-`src` normalization, `sizes` sharpness, and direct-URL `unoptimized` `srcset` cleanliness.

---

## 13. Potential Regression Risks

- **Mocked `next/image` in Vitest**: Passing `unoptimized` boolean to `<img {...props}>` in JSX test mocks emits React non-boolean attribute warnings if passed explicitly when not needed; keep behavior scoped cleanly to `isLocal || isDirectUntransformedStorageUrl` so existing Vitest suites remain warning-clean or tested cleanly.
- **Padding / Test Assertions**: `src/__tests__/vehicle-image-full-display.test.tsx` checks `.bg-white.overflow-hidden`, `object-contain object-center`, and `p-0.5` / `object-contain` strings inside `vehicle-card.tsx` and `image-gallery.tsx`; all edits must preserve those exact contracts.
- **No Schema or Production Data Changes**: Zero migrations, zero DB mutations, zero Typesense wipe/rebuild.
