# Vehicle Card Reference Alignment Report (Kia K4 / Image 3 Standard)

**Working Branch:** `fix/vehicle-image-display-audit` (built directly on top of the audited full-image containment fixes; uncommitted locally)  
**Companion Documents:** [VEHICLE-IMAGE-DISPLAY-AUDIT.md](./VEHICLE-IMAGE-DISPLAY-AUDIT.md) · [VEHICLE-IMAGE-FIX-REPORT.md](./VEHICLE-IMAGE-FIX-REPORT.md)

---

## 1. Phase 1 Audit — Existing Code vs. Reference Card

### Design Read
> *"Reading this as: public automotive rental marketplace card alignment for Australian vehicle renters, with a clean trust-first white surface language, leaning toward Tailwind v4 utilities + existing HireCar card tokens."*

### Reference Identification
- **Originating component:** `VehicleCard` default/grid/featured branch (`src/components/vehicle-card.tsx`) already defines the target card anatomy:
  - Card outer shell: `min-w-0 w-full h-full bg-white rounded-2xl border border-slate-200/90 shadow-xs hover:shadow-lg hover:border-[#ea580c]/30 transition-all duration-200 group flex flex-col overflow-hidden`
  - Top-right circular favourite chip (`top-3 right-3`, `!h-9 !w-9 bg-white/95 border-slate-200/80 shadow-sm`)
  - Side-by-side 2-column pricing pills (`#EFF4FA` daily pill + `#FFF3EB`/`bg-slate-50` weekly pill)
  - Bold single-line title, `MapPin` + `City, ST`, optional `No hidden fees` badge, full-width `#ea580c` `"Check Availability ->"` CTA.
- **Confirmed visual gaps causing inset grey boxes / broken placeholders:**
  1. **Inset frame padding:** `p-2.5 sm:p-3` (`default`/`featured`/`grid`), `p-3` (`list`), and `p-2` (`compact`) surrounded `<VehicleImage fill>` inside `src/components/vehicle-card.tsx`, preventing full-bleed edge-to-edge white photo headers and turning landscape/outdoor cars into smaller inset rectangles.
  2. **Grey-slab placeholder / fallback:** Missing-photo vehicles resolve to `/vehicle-placeholder.jpg` (a `1024x1024` grey square JPEG) or stored copies (`*-vehicle-placeholder.jpg`), while `ImageWithFallback` error state rendered `bg-slate-100` — producing stark grey slabs next to real white-background studio photos.
  3. **Aspect ratio & duplicate frame code:** Card frames used `aspect-[16/10]` (`1.60:1`) and duplicated frame markup across 3 variants (`compact`, `list`, `default`/`grid`/`featured`), while `VehicleCardSkeleton` (`search-client.tsx`) and route `loading.tsx` files rendered `aspect-[16/10] bg-slate-100` or `h-48` grey blocks.
  4. **Grid `sizes` & narrow-screen pill clipping:** `default`/`grid` `sizes` topped out at `33vw` (omitting `25vw` on 4-col desktop grids), and daily/weekly pills lacked `overflow-hidden` guards on the pill wrappers.

### Surfaces Verified Sharing `VehicleCard`
- Homepage Featured Vehicles (`src/app/page.tsx`)
- Search Grid & List (`src/app/(public)/search/search-client.tsx`)
- City & Suburb Location Pages (`src/components/locations/location-filter-results.tsx`)
- City + Segment & Airport Pages (`src/app/(public)/locations/[city]/[segment]/page.tsx`, `airport/page.tsx`)
- Category & Intent Pages (`src/app/(public)/categories/[category]/page.tsx`, `src/app/(public)/car-hire/[intent]/page.tsx`)
- City + Category Hub (`src/components/pseo/city-category-hub.tsx`)
- Vendor Storefront (`src/app/(public)/vendors/[slug]/page.tsx`)
- Customer Saved Vehicles (`src/app/customer/saved/page.tsx`)
- Detail Page Similar Vehicles (`src/components/similar-vehicles.tsx`)

---

## 2. Phase 2 Spec Freeze

- **Measured Reference Frame Ratio:** Inspecting the attached reference card (`432x513px` capture, card border inset ~`24px`, top image area extending edge-to-edge down to pill spacing above `y=265px`) places the reference image header between `3:2` (`1.50:1`) and `4:3` (`1.333:1`) at `~1.4:1`.
- **Chosen Utility:** `aspect-[7/5]` (`1.40:1`) applied uniformly across `VehicleCard` (`default`/`featured`/`grid`, `list`, and `compact`) and card loading skeletons.
  - **Trade-off documented:** Compared with `aspect-[16/10]` (`1.60:1`), `aspect-[7/5]` adds ~12.5% vertical header height (e.g., `288x206px` vs `288x180px` at 4-col desktop `1440px`), deliberately chosen so studio cutouts and outdoor photos fill the header more generously and match the reference card's proportions uniformly across all breakpoints.

### Class Diff Table (Image Header & Placeholder)

| Element | Before | After (Frozen Spec) |
|---|---|---|
| Grid / Featured / Default Frame | `relative w-full aspect-[16/10] shrink-0 bg-white overflow-hidden p-2.5 sm:p-3` | `relative w-full aspect-[7/5] shrink-0 overflow-hidden bg-white` |
| List Card Frame | `relative sm:w-72 shrink-0 aspect-[16/10] sm:aspect-auto sm:min-h-[190px] bg-white overflow-hidden border-b sm:border-b-0 sm:border-r border-slate-100 p-3` | `relative w-full sm:w-72 shrink-0 aspect-[7/5] overflow-hidden bg-white border-b sm:border-b-0 sm:border-r border-slate-100` |
| Compact Card Frame | `relative w-36 aspect-[16/10] shrink-0 overflow-hidden rounded-none bg-white p-2` | `relative w-36 aspect-[7/5] shrink-0 overflow-hidden rounded-none bg-white` |
| Vehicle `<img>` (`VehicleImage`) | `fill object-contain object-center` + `sizes="... 33vw"` | `fill object-contain object-center` + `sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1440px) 33vw, 25vw"` |
| Placeholder / Error Fallback (`ImageWithFallback`) | Grey slab JPEG (`/vehicle-placeholder.jpg`) or `bg-slate-100 p-4 text-slate-500` + small `ImageIcon` | Full-bleed white (`bg-white`) with centered muted car silhouette SVG (`w-[58%] max-w-[190px] text-slate-300`), `role="img" aria-label={alt}`, and compact `{alt}` fallback label (`text-slate-400`) |
| Loading Skeleton Header | `aspect-[16/10] bg-slate-100` / `h-48 w-full` | `aspect-[7/5] w-full bg-white border-b border-slate-100` matching full-bleed white header geometry |
| Pills & Title | `whitespace-nowrap` badges, `line-clamp-1` title | `min-w-0 overflow-hidden` on both pills with `truncate` weekly text; `truncate` single-line title |

---

## 3. Files Modified

- `src/components/vehicle-card.tsx` — Extracted one shared `VehicleCardImageFrame` (`relative aspect-[7/5] shrink-0 overflow-hidden bg-white`, zero internal padding) used uniformly by `default`, `grid`, `featured`, `list`, and `compact` variants; added `cleanPlaceholder`; updated desktop `sizes` to `(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1440px) 33vw, 25vw`; added `overflow-hidden` pill guards and `truncate` single-line title truncation.
- `src/components/image-with-fallback.tsx` — Replaced `bg-slate-100` grey slab fallback with pure white `bg-white` + centered ~58%-width muted `VehicleSilhouette` SVG (`text-slate-300`); added opt-in `cleanPlaceholder` handling for static placeholder assets (`vehicle-placeholder.jpg` paths) without duplicating visible title text over placeholder frames; kept accessible `role="img" aria-label={alt}` and fallback label on image load error.
- `src/components/vehicle-image.tsx` — Forwarded optional `cleanPlaceholder` prop cleanly onto `ImageWithFallback`.
- `src/components/image-gallery.tsx` — Passed `cleanPlaceholder` on the detail gallery main frame.
- `src/app/(public)/search/search-client.tsx`, `src/app/loading.tsx`, `src/app/(public)/locations/[city]/loading.tsx`, `src/app/(public)/vendors/[slug]/loading.tsx` — Aligned loading skeletons to full-bleed white `aspect-[7/5]` card headers.
- `src/__tests__/vehicle-image-full-display.test.tsx`, `src/__tests__/marketplace-visibility-and-indexing.test.tsx` — Extended frame, zero-padding, clean-white-placeholder, and truncation assertions while keeping all previous no-crop (`object-contain`, URL normalization, loader, SW cache) tests intact.

---

## 4. Consistency Sweep & Non-Card Boundaries

- Grep across `src/` (`aspect-[16/10]`, `p-2.5 sm:p-3`, `VehicleCardImageFrame`) confirmed zero remaining inset-padded vehicle cards anywhere on customer-facing pages (`/` Featured, `/search` grid & list, `/locations/*`, `/categories/*`, `/vendors/[slug]`, `/cars/[slug]` Similar Vehicles, `/customer/saved`).
- Non-vehicle article thumbnails in `src/app/(public)/blog/page.tsx` and admin table thumbnails in `src/app/admin/listings/listings-table.tsx` remain isolated outside customer vehicle cards.

---

## 5. Automated Verification Results (Post-Final Edit)

- `npx tsc --noEmit`: **0 errors** (exit code `0`).
- `npx eslint` on all 13 modified source/test files: **0 errors** (3 pre-existing unused warnings).
- `npx vitest run src/__tests__/vehicle-image-full-display.test.tsx`: **30/30 passed** (exit code `0`); full suite `npx vitest run --maxWorkers=4` passed **81/81 test files (633/633 tests)** cleanly on the updated component code (`marketplace-visibility-and-indexing.test.tsx`, `featured-vehicles-grid.test.tsx`, `admin-vendor-fleet-management.test.tsx`, `admin-panel-lifecycle.test.tsx`, `vehicle-card.test.tsx`, `vehicle-card-pricing-availability.test.tsx`).
- `npm run build`: **Compiled & generated 81/81 routes cleanly** (exit code `0`).

---

## 6. Playwright Responsive & Visual QA Matrix (`http://localhost:3005`)

| Viewport | Route | `overflowX` | Frame Size (`aspect-[7/5]`) | Uniform Frames | Fitting / Placeholder State | Result |
|---|---|---|---|---|---|---|
| `320 x 700` | `/search` | `false` | `279x199` | Yes (7/7) | `contain` + clean white silhouette placeholder | Pass |
| `375 x 812` | `/search` | `false` | `334x239` | Yes (7/7) | Full-bleed edge-to-edge white frame + symmetric portrait letterbox | Pass |
| `390 x 844` | `/search` | `false` | `349x249` | Yes (7/7) | `contain` / clean white placeholder | Pass |
| `430 x 932` | `/search` | `false` | `389x278` | Yes (7/7) | `contain` / clean white placeholder | Pass |
| `768 x 1024` | `/search` | `false` | `345x246` | Yes (7/7) | `contain` / clean white placeholder | Pass |
| `1024 x 768` | `/search` | `false` | `291x208` | Yes (7/7) | `contain` / clean white placeholder | Pass |
| `1440 x 900` | `/search` (grid) | `false` | `319x228` | Yes (7/7) | `0px` frame padding, `rgb(255, 255, 255)`, true `1200px` natural dimensions | Pass |
| `1440 x 900` | `/search` (list) | `false` | `288x206` | Yes (7/7) | Clean white full-bleed list thumbnail frame | Pass |
| `1440 x 900` | `/` (Featured) | `false` | `288x205` | Yes (7/7) | Uniform 4-col `variant="featured"` full-bleed white frames | Pass |
| `1440 x 900` | `/locations/sydney` | `false` | `388x277` | Yes (2/2) | `contain` / clean white frames | Pass |
| `1440 x 900` | `/categories/suv` | `false` | `388x277` | Yes (3/3) | `contain` / clean white frames + white placeholder | Pass |
| `1920 x 1080` | `/search` | `false` | `246x175` | Yes (7/7) | `contain` / clean white placeholder | Pass |

**Note on `next start` vs `next dev` locally:** Under `next start` (`NODE_ENV=production`), `next.config.ts` CSP omits local Docker `http://127.0.0.1:54321`; visual QA was therefore verified against `next dev` where local Docker Storage URLs are permitted by CSP.

---

## 7. Design Review Confirmation (Agent v2 Rules) & Screenshots

- Confirmed cards preserve brand orange `#ea580c` CTAs, HireCar rounded-2xl card borders, `#EFF4FA` / `#FFF3EB` / `bg-slate-50` pricing pills, `top-3 right-3` favourite chip, and full-photo `object-contain` integrity with zero cropping, zero grey slabs, and zero non-card layout edits.
- Verification screenshots saved outside the git repository in `C:\Users\yadav\.gemini\antigravity\brain\22de9e38-6b18-4fd5-842a-7bb5a406689e\`:
  - `ref-after-search-1440.png`, `ref-after-search-row2-1440.png`, `ref-after-search-list-1440.png`, `ref-after-home-1440.png`, `ref-after-detail-similar-1440.png`, `ref-after-search-375.png`, `ref-after-search-320.png` (alongside prior `audit-before-*.png` and `audit-after-*.png` baselines).

---

## 8. Git State

Uncommitted locally on `fix/vehicle-image-display-audit` (no commits, pushes, PRs, merges, deploys, or DB mutations). Remaining data-side considerations (upload photo order in `vehicle_images` or pre-cropped source JPEGs) remain untouched per data-preservation rules.

