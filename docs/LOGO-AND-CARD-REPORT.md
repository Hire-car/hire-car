# Logo & Vehicle-Card Display Report

**Branch:** `feature/final-polish-logo-cards-listing`  
**Date:** 2026-12-18

---

## 1. Header Logo Size Polish (Workstream 1)

### Root Cause Fixed
1. `src/components/brand-logo.tsx` previously applied `md:h-[44px] md:w-[176px]` inside `cn()` before caller `className`. Because `src/components/site-header.tsx` passed `sm:h-[56px] sm:w-[220px]` without an explicit `md:` override, Tailwind clamped the desktop header logo **down** to `44 px` tall at `>= 768 px` (making the desktop logo smaller than the mobile `48 px` logo).
2. `public/LOGO.png` (`1600 × 800 px`, 2.00:1) contained `213 px` of blank whitespace at the top and `213 px` at the bottom (53.25% vertical empty margin around the `1329 × 374 px` artwork). Inside a `44 px` tall `object-contain` container, the visible artwork rendered at only **`~73 × 20.5 px`** on desktop.

### Implementation
- Generated a lossless, pixel-exact trimmed UI mark `public/LOGO-mark.png` (`1353 × 398 px`, 3.40:1 aspect, 378 KB) directly from `public/LOGO.png` with a clean `12 px` white margin, preserving 100% of original brand colors, typography, and tagline.
- Preserved `public/LOGO.png` completely untouched for transactional emails (`src/lib/email/ses.ts`) and external/OG references.
- Fixed `src/components/brand-logo.tsx` default class precedence so caller responsive classes are never overridden, switched `BrandLogo` to `/LOGO-mark.png` with `unoptimized` and configurable `sizes`, and aligned proportional sizing across `SiteHeader`, `DashboardShell`, `AdminSidebar`, `SiteFooter`, `AuthPanel`, and `not-found.tsx`.
- Admin/Vendor header badge and `"Public marketplace"` button in `src/components/dashboard-shell.tsx` remain untouched.

### Before vs. After Measured Dimensions (Playwright `getBoundingClientRect()`)

| Viewport | BEFORE Box (`LOGO.png`) | BEFORE Visible Artwork | AFTER Box (`LOGO-mark.png`) | AFTER Visible Artwork | Navbar Height | Horizontal Overflow | Nav Wrapping / Collision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `320 × 640` | `180 × 48 px` | `~80 × 22.4 px` | `116 × 34 px` | `114 × 32 px` (+43%) | `65 px` | None (`312 <= 320`) | None (`120 px` gap to menu) |
| `375 × 812` | `180 × 48 px` | `~80 × 22.4 px` | `116 × 34 px` | `114 × 32 px` (+43%) | `65 px` | None (`367 <= 375`) | None (`175 px` gap to menu) |
| `390 × 844` | `180 × 48 px` | `~80 × 22.4 px` | `116 × 34 px` | `114 × 32 px` (+43%) | `65 px` | None (`382 <= 390`) | None |
| `430 × 932` | `180 × 48 px` | `~80 × 22.4 px` | `116 × 34 px` | `114 × 32 px` (+43%) | `65 px` | None (`422 <= 430`) | None |
| `768 × 1024` | `176 × 44 px` | `~73 × 20.5 px` | `136 × 40 px` | `134 × 38 px` (+85%) | `85 px` | None (`760 <= 768`) | Single-line nav (`7` items) |
| `1024 × 768` | `176 × 44 px` | `~73 × 20.5 px` | `152 × 44 px` | `149 × 42 px` (+105%) | `85 px` | None (`1016 <= 1024`) | Single-line nav (`7` items) |
| `1440 × 900` | `176 × 44 px` | `~73 × 20.5 px` | `152 × 44 px` | `149 × 42 px` (+105%) | `73 px` (unchanged) | None (`1432 <= 1440`) | Single-line nav (`7` items) |
| `1920 × 1080` | `176 × 44 px` | `~73 × 20.5 px` | `152 × 44 px` | `149 × 42 px` (+105%) | `73 px` (unchanged) | None (`1912 <= 1920`) | Single-line nav (`7` items) |

---

## 2. Unified Vehicle-Card Image Display (Workstream 2)

### Single Shared Frame Enforced Across Every Customer-Facing Surface
- Exported `VehicleCardImageFrame` (`data-testid="vehicle-card-image-frame"`) from `src/components/vehicle-card.tsx` with:
  - Fixed uniform `aspect-[7/5]` ratio (`1.40:1`)
  - Neutral full-bleed `bg-white` background (`overflow-hidden`, zero inner padding)
  - `<VehicleImage fill cleanPlaceholder className="object-contain object-center" />` (never `object-cover`, never hover zoom/clip)
  - Responsive `sizes` tuned to full card width (`(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1280px) 34vw, 26vw`) so images are never downscaled below container width
  - Canonical URL normalization via `normalizeVehicleImageUrl()` stripping any `resize=cover`, `fit=crop`, or Supabase `/render/image/public/` transform parameters on both DB and Typesense paths
- Verified all customer-facing surfaces route through `<VehicleCard />` / `VehicleCardImageFrame`:
  - Homepage Featured Vehicles (`src/app/page.tsx`)
  - Search Grid & Search List (`src/app/(public)/search/search-client.tsx`)
  - City & Suburb Location pages (`src/components/locations/location-filter-results.tsx`, `src/app/(public)/locations/[city]/[segment]/page.tsx`, `airport/page.tsx`, `src/components/pseo/city-category-hub.tsx`)
  - National Category pages (`src/app/(public)/categories/[category]/page.tsx`)
  - Specialty Intent pages (`src/app/(public)/car-hire/[intent]/page.tsx`)
  - Vendor Storefront (`src/app/(public)/vendors/[slug]/page.tsx`)
  - Detail Page Similar Vehicles (`src/components/similar-vehicles.tsx`) & Main Gallery (`src/components/image-gallery.tsx`)
  - Customer Saved Vehicles (`src/app/customer/saved/page.tsx`)

### Transparent Breakdown of Production Listings With Source-Level Framing Differences
Zero CSS or CDN cropping remains anywhere on the marketplace (`objectFit === "contain"` verified on 100% of cards across all tested surfaces). Remaining visual differences on live production listings stem solely from the vendor-uploaded source files, documented below so operators/admins can replace source photos if desired (we never stretch, fake-zoom, or reorder vendor galleries):

#### Category B — Source Photos With Non-Standard Aspect Ratios or Tight Original Framing
| Listing ID | Title | Natural Dimensions | Natural Aspect | Visual Note |
| --- | --- | --- | --- | --- |
| `e6281b92-4174-4886-8ba8-3e60e651577e` | 2023 Toyota Camry Hybrid (Automatic) | `900 × 388` | `2.32:1` | Panoramic white cutout; shows wide top/bottom white margins in `7:5` |
| `94fd96c5-00a9-44ba-a461-7f0c6f5d0fab` | 2024 MG MG3 (Bankstown) | `474 × 266` | `1.78:1` | 16:9 low-resolution thumbnail |
| `b3e78536-32c6-45f6-9db2-5aed39d83ecc` | 2024 MG MG3 (Perth) | `235 × 132` | `1.78:1` | Ultra-low-resolution 16:9 thumbnail |
| `3a6245c6-9c9c-4607-8e11-147b690f65e4` | 2024 Toyota Corolla | `474 × 266` | `1.78:1` | 16:9 low-resolution thumbnail |
| `b80fb16b-f79e-4d87-885e-41ad239f85f8` | 2024 Toyota Corolla Hybrid | `1280 × 720` | `1.78:1` | 16:9 widescreen still (`maxresdefault.jpg`) |
| `3f520dd4-2fe0-41c4-9c5d-0af6dc70dd7f` | 2021 Toyota Corolla | `736 × 736` | `1.00:1` | Square source upload; shows left/right white bands in `7:5` |
| `b3de2595-d34c-42dd-8a68-1919c2321b5a` | 2011 Hyundai i20 (Manly) | `474 × 334` | `1.42:1` | Tightly cropped original outdoor photo |

#### Category C — Non-Exterior Primary Image Selection
| Listing ID | Title | Primary File (`sort_order = 0`) | Natural Dimensions | Recommendation |
| --- | --- | --- | --- | --- |
| `848eef72-289c-4f64-8ed2-33db9e6778c1` | 2023 MG 3 Excite (Saint Marys, NSW) | `1781599893176-Screenshot_2026-06-16_at_6.42.01_pm.png` | `1130 × 602` (`1.88:1`) | Primary photo is an interior dashboard screenshot. Operator or admin should upload/assign an exterior front-three-quarter vehicle photo as primary. |
