# Location & Suburb Design Report — Visual Polish, Verbatim Copy & Bankstown Suburb Categories

**Scope:** Workstreams D & E (`src/app/(public)/locations/[city]/page.tsx`, `src/app/(public)/locations/[city]/suburbs/[suburb]/page.tsx`, `src/app/(public)/locations/[city]/suburbs/[suburb]/[category]/page.tsx`, `src/components/locations/sydney-content.tsx`, `src/components/locations/suburb-category-banners.tsx`, `src/lib/seo/suburbs.ts`).

---

## 1. Visual Hierarchy & Layout Upgrades (Style-Only Polish)

- **Hero Framing:** Clean structured breadcrumb, bold location heading, subtle bordered hero surface, and concise live inventory badges — preserving the existing HireCar orange (`#ea580c`) and neutral slate design language with zero generic template bloat.
- **Market Insights (`src/app/(public)/locations/[city]/page.tsx`):**
  - Upgraded from a plain text paragraph to a scannable **3-card KPI stat grid** (Average Daily Rate, Daily Price Range, Active Listings) with colored icon badges, paired directly above the **verbatim** Market Insights summary sentence.
- **Sydney Content (`src/components/locations/sydney-content.tsx`):**
  - Upgraded "Comparing Car Rental Options in Sydney" into a crisp editorial card with icon header and amber callout box for the total-cost warning.
  - Upgraded the Vehicle Price Comparison table with a brand-orange (`#ea580c`) table header, clean zebra striping, mobile horizontal scroll container (`overflow-x-auto`), and preserved footnote.
  - Upgraded "Essential Tips" into a 2-column icon card grid and retained clean internal category links.
- **FAQs:** Upgraded to interactive native `<details>` / `<summary>` Plus/Minus accordions on both city and suburb pages (matching JSON-LD `FAQPage` markup).
- **PR #34 Preservation:** `src/components/vehicle-card.tsx` and `VehicleCardImageFrame` (`aspect-[7/5]`, full-bleed white background, `object-contain`) were NOT modified; Playwright screenshots confirm all vehicle cards on `/locations/sydney`, `/locations/sydney/suburbs/bankstown`, and `/locations/sydney/suburbs/bankstown/sedan` match the approved reference card.

---

## 2. Verbatim Content Integrity Verification

- Automated tests (`src/__tests__/location-polish-and-suburb-categories.test.tsx`) assert verbatim preservation of key sentences, internal links (`/locations/sydney/suv`, `/locations/sydney/sedan`, `/locations/sydney/luxury`, `/locations/sydney/sports`, `/locations/sydney/van`), price comparison ranges (`$50–$95 / day`, `$80–$160 / day`, `$120–$220 / day`, `$200–$500+ / day`), and the disclaimer footnote.
- Zero wording was rewritten, omitted, or fabricated.

---

## 3. Bankstown Suburb & Data-Driven Suburb Category Banners

- **Bankstown Registration (`src/lib/seo/suburbs.ts`):**
  - Added `bankstown` (`name: "Bankstown"`, `region: "South-West Sydney"`, `postcode: "2200"`, `state: "NSW"`) to `SUBURB_REGISTRY.sydney` (Sydney curated suburbs `9 → 10`, total `24 → 25`).
- **Data-Driven `SuburbCategoryBanners` (`src/components/locations/suburb-category-banners.tsx`):**
  - Strictly derived from live approved vehicle counts for the suburb/metro area (`count > 0` only).
  - Verified locally on `/locations/sydney/suburbs/bankstown`: because local Sydney seed data has `1` approved Sedan and `0` Vans/SUVs/Utes/People Movers, ONLY the **Car Hire in Bankstown (Sedans — 1 available)** banner rendered (`/locations/sydney/suburbs/bankstown/sedan`), and zero empty/fake category banners were fabricated.
- **Dynamic Suburb + Category Route (`/locations/[city]/suburbs/[suburb]/[category]`):**
  - Renders canonical SEO metadata (`index, follow`), BreadcrumbList + FAQPage JSON-LD, live filtered vehicles, cross-suburb navigation pills (`All vehicles in Bankstown`, `Sedan hire Parramatta`, `Sedan hire Blacktown`, etc.), and `ReviewCarousel`.
  - Verified live on `http://localhost:3005/locations/sydney/suburbs/bankstown/sedan` (`200 OK`, `index, follow`, `overflowX: false`, `Mercedes-Benz C200 Sedan` displayed).
