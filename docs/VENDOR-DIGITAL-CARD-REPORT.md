# Vendor Digital Visitor Card Report

**Scope:** Workstream F (`src/components/vendor/vendor-digital-card.tsx`, `src/lib/vendor/vcard.ts`, `src/components/vendor-profile-header.tsx`, `src/app/(public)/vendors/[slug]/page.tsx`, `src/__tests__/vendor-digital-card.test.tsx`).

---

## 1. Architecture & Authorized Data Boundary

- **Placement & Responsive Layout:**
  - Desktop (`>=1024px`): Rendered inside a 12-column grid (`lg:grid-cols-12`, `lg:col-span-8` primary content / `lg:col-span-4` sticky right sidebar at `lg:sticky lg:top-24`). Verified in Playwright at `1440px` (`leftCol: 800px`, `rightCard: 384px`, `left: 940px`, `overflowX: false`).
  - Mobile & Tablet (`<1024px`): Collapses cleanly into single-column natural document flow (`cardWidth: 335px` at `375px` viewport; `overflowX: false` verified down to `320px`).
- **Strictly Public-Safe Fields Only:**
  - Displays ONLY authorized public vendor profile fields: `name`, `logo_url` (with brand orange initials fallback when absent), `verified` status badge (`Verified Operator`), `city`/`state`, aggregate rating + published review count (omitted when `reviewCount === 0`), public `phone`, public contact email, and `website`.
  - Never exposes private internal user IDs, Stripe customer IDs, ABN/documents, or admin notes.

---

## 2. QR Code & Contact Actions

- **Real Scannable QR Code (`qrcode.react`):**
  - Renders crisp `QRCodeSVG` (`level="M"`, `size={168}`) encoding the canonical vendor profile URL (`https://www.hirecarmarketplace.com.au/vendors/<slug>`), framed inside four brand-orange camera-viewfinder corner brackets with the clear caption **"SCAN TO SAVE CONTACT"**.
  - Hidden `QRCodeCanvas` (`size={512}`) powers crisp high-DPI PNG downloads via **Download QR**.
- **Action Controls (2×2 Touch-Friendly Grid):**
  1. **Share Profile:** Invokes Web Share API (`navigator.share`) when supported, with automatic clipboard copy fallback + toast feedback.
  2. **Copy Link:** Copies canonical vendor URL to clipboard and shows immediate confirmation state (`Copied!`).
  3. **Save (.vcf):** Generates an RFC 6350 vCard (`buildVendorVCard` in `src/lib/vendor/vcard.ts`) with proper escaping of commas/semicolons/newlines (`FN`, `ORG`, `TEL`, `EMAIL`, `URL`, `ADR`, `NOTE`) and triggers a browser `.vcf` file download.
  4. **Download QR:** Exports the `512×512` QR canvas as `<vendor-slug>-qr.png`.

---

## 3. Visual & Automated Verification

- **Unit/Component Tests (`src/__tests__/vendor-digital-card.test.tsx`):** 3/3 passed — verifies RFC 6350 vCard escaping, omission of missing optional fields, rendering of authorized vendor details + scannable QR SVG inside brackets, Copy Link, Share Profile fallback, and `.vcf` export.
- **Backward Compatibility (`src/__tests__/properties/vendor-profile.test.tsx`):** 3/3 passed — `VendorProfileHeader` retains full compatibility with optional `logoUrl?` prop.
- **Playwright Visual QA (`http://localhost:3005/vendors/sydney-prestige-cars`):**
  - Desktop `1440px` (`qa-final-vendor-1440.png`, `qa-final-vendor-sticky-reviews-1440.png`): Right-aligned sticky card (`384px` wide), orange scanner brackets, clean fleet + 2-column ReviewCarousel on the left.
  - Mobile `375px` (`qa-final-vendor-mobile-375.png`) & `320px`: Zero horizontal overflow, crisp stacked layout, accessible 2×2 action buttons.
