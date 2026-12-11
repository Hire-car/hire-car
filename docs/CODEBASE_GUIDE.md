# Codebase Guide

## Organization

This guide explains where to find key components within the `src/` directory.

### `src/app` (Next.js App Router)
- **`(public)`**: Contains routes accessible to unauthenticated users. Use this for landing pages, location-based SEO pages, and vendor directory browsing.
- **`admin`**: The global control room for platform operators. Includes moderation tools, fraud review, and overall analytics. Protected by `requireAdmin()`.
- **`vendor`**: The SaaS portal for car rental businesses. This includes vehicle listing management, branch management, and lead tracking. Protected by `requireUser()` and vendor-specific authorization checks.
- **`customer`**: A lighter dashboard for renters to view their saved vehicles and enquiries.
- **`api`**: Contains all Next.js Route Handlers. Webhooks (Stripe), re-indexing triggers (Typesense), and public REST endpoints reside here.

### `src/components` (UI Architecture)
- **`ui/`**: Base level primitives (shadcn/ui style). Includes `button.tsx`, `card.tsx`, `dialog.tsx`.
- **`admin/`**: Components exclusively used in the admin control room.
- **`vendor/`**: Components primarily used by the vendor dashboard (e.g., `bulk-upload.tsx`).
- **Root**: Global shared components like `vehicle-card.tsx`, `site-header.tsx`, `search-widget.tsx`.

### `src/lib` (Core Business Logic)
- **`data/`**: Data access layer functions. Contains grouped files like `admin.ts` and `vendor.ts` to abstract away direct Supabase client calls.
- **`security/`**: Rate limiters, Turnstile captcha validation, and RBAC auth wrappers (`requireUser()`, `requireAdmin()`).
- **`search/`**: Typesense configuration and query helpers.
- **`validation/`**: Zod schemas for validating incoming requests.
- **`billing/`**: Stripe API integration logic.

## Developing & Extending
1. **Adding a new Server Action**: Place it in `src/app/[module]/actions.ts` or `src/lib/actions/` if shared globally. Always validate input with Zod schemas from `src/lib/validation`.
2. **Adding an API route**: Avoid using API routes for internal UI state changes. Use Server Actions instead. Only use `src/app/api/` for external webhooks or public integrations.
3. **Adding UI components**: If it's a primitive, put it in `src/components/ui/`. If it's a composite block, put it in the root or specific domain folder in `src/components/`.

## Best Practices
- **Security First**: Always wrap protected layouts and actions with `await requireUser()` or `await requireAdmin()`.
- **Environment Variables**: Never hardcode keys. Use `.env.local` for development and check `.env.example` for required keys.
- **Data Fetching**: Rely on Server Components and Supabase SSR for fast, secure data loading without exposing DB logic to the client.

## Vehicle Image Display Policy (Full-Image Containment)

Every vehicle photograph across the entire platform must ALWAYS be displayed complete without cropping:
- **Presentation Policy**: Vehicle photos must use the **Clean White Product Card Containment** pattern: a fixed `aspect-[4/3]` container featuring pure white backdrop (`bg-white`) beneath the crisp foreground vehicle photo (`object-contain object-center`). For studio vehicle renders with white backgrounds, the letterbox is completely seamless and invisible (white-on-white) with zero cropping and uniform card heights across the entire marketplace grid. No artificial gradient overlays or discolored blurred ambient layers.
- **Image Loader Directive**: `src/lib/image-loader.ts` MUST use `resize=contain` for Supabase Storage transformation URLs. Width-only optimization is permitted; height parameters must never be sent to avoid server-side cropping.
- **Banned Patterns**:
  - `object-cover` on vehicle photos (crops top/bottom or sides of cars depending on aspect ratio).
  - `resize=cover` in Supabase transformation URLs (forces server-side cropping).
  - Hover zoom scaling (`group-hover:scale-*`) on contained vehicle images (creates optical edge clipping).
- **Exceptions**: Vendor logos and circular avatars (`rounded-full`) may use `object-cover`.
- **Regression Protection**: Enforced statically and dynamically via `src/__tests__/vehicle-image-full-display.test.tsx`, `src/__tests__/marketplace-visibility-and-indexing.test.tsx`, and `src/__tests__/ui-typography-pricing-leads-qa.test.tsx`.

## UI Typography, Detail Pricing & Admin Leads Standards

- **Consistent Vehicle Title Scale**:
  - Public detail H1 (`src/app/(public)/cars/[slug]/page.tsx`) uses `text-xl sm:text-2xl font-bold tracking-tight leading-snug` so headings remain scannable and balanced across desktop and mobile viewports.
  - Marketplace cards (`src/components/vehicle-card.tsx` across `default`, `grid`, `featured`, `list`, and `compact`) and vendor fleet rows (`src/app/vendor/vehicles/page.tsx`) use a uniform `text-sm sm:text-base font-bold` heading scale.
- **Detail-Page Single-Line Pricing (`src/components/vehicle-detail-pricing.tsx`)**:
  - Daily rate sits on the left and Weekly rate sits on the right inside a responsive 2-column horizontal bar (`grid-cols-2 items-center`), keeping offer strikethrough/savings badges consistent with listing cards.
  - When `weekly_rate_aud` is missing (`null` or `<= 0`), an inline `Weekly — Not provided` placeholder renders directly in the right column without stacking or fabricating `7 × daily`.
- **Admin Leads Full Detail Drawer (`src/app/admin/leads/lead-detail-dialog.tsx`)**:
  - Clicking a customer name or the **Details** action on `/admin/leads` opens a read-only `Dialog` displaying customer contact (plus verified phone badge), vehicle & rate snapshot, pickup location, return/drop-off location (defaulting to same as pickup when no separate drop-off field is present), start/end dates + trip duration, full customer message, lead source, primary vendor, `lead_vendor_assignments`, and `lead_shares` without altering vendor-scoped RLS isolation.

## UI Changelog
- **2026-12-11 (Targeted Typography, Detail Pricing, Full-Fit Image & Admin Leads Fix)**:
  - Wrapped base `h1`–`h6` typography rules inside `@layer base` in `src/app/globals.css` so Tailwind `text-*` utilities cleanly control heading scales without `!important` hacks.
  - Standardized vehicle title typography across `cars/[slug]`, `VehicleCard` (`default`, `list`, `compact`), and `vendor/vehicles`.
  - Extracted `VehicleDetailPricing` to place Daily and Weekly pricing (or inline `Weekly — Not provided`) on one responsive horizontal row on `/cars/[slug]`.
  - Enforced `bg-white` + `object-contain` frames on `ImageGallery` thumbnails, `vendor/vehicles/vehicle-form.tsx` upload previews, and newly added `"Your Fleet"` thumbnails in `src/app/vendor/vehicles/page.tsx`.
  - Expanded `/admin/leads` query (`phone_verified`, rate snapshots, `lead_vendor_assignments`) and added `LeadDetailDialog` + `Pickup & Dates` summary column in `AdminLeadsTable`.

## Performance Optimization

### Root Causes Addressed
1. **Duplicate Admin Auth DB Waterfalls (`src/lib/security/auth.ts`)**: `AdminLayout` (`requireAdmin()` + `getUserAdminRole()`) and child page guards (`requireAdminRole()`, `requireOwnerOrSuperAdmin()`) previously triggered up to `3–4` sequential uncached `admin_roles` lookups per admin page navigation. Now a single per-request React `cache()` helper (`getCachedAdminRoleRecord(userId)`) fetches the active role row once and serves every role/access check in memory.
2. **Sequential Admin Page Waterfalls & Over-Fetching**:
   - `/admin/vendors` (`src/app/admin/vendors/page.tsx`) previously ran its `organizations` query *before* `Promise.all([4 counts])` and hydrated full `branches(id, name, city, status)` arrays plus unused `website`/`address` columns just to compute `branches.length`. It now fetches `branches(count)` and runs the list query + 4 count queries in one parallel `Promise.all`.
   - `/admin/vendors`, `/admin/branches`, `/admin/listings`, `/admin/subscriptions`, and `/admin/billing` now use `safeUnstableCache` (`src/lib/cache/safe-cache.ts`, `revalidate: 60`) with tagged invalidation (`admin-vendors`, `admin-branches`, `admin-listings`, `admin-subscriptions`, `admin-billing`) invoked on mutations in `src/app/admin/actions.ts` and `src/app/admin/lifecycle-actions.ts`.
   - Admin search inputs (`vendors-table.tsx`, `branches-table.tsx`) use `useDeferredValue` to keep keystrokes responsive on large tables.
3. **Public Storefront & Search Waterfalls**:
   - `/vendors/[slug]` (`src/app/(public)/vendors/[slug]/page.tsx`) deduplicates its organization lookup across `generateMetadata` and the page via React `cache()` (`getCachedApprovedOrg`) and parallelizes `vehicleCount`, `reviews`, and `getVendorVehicles(org.id)` inside `Promise.all`.
   - `/search` (`filter-sidebar.tsx` + `search-client.tsx`) decouples live slider drag updates from committed filter/API fetches with commit-on-release + `280ms` debounce, `startTransition` + `router.replace`, and `AbortController` request cancellation.
4. **Composite Database Indexes (`supabase/migrations/20261211170000_performance_indexes.sql`)**:
   - Added idempotent `(status, created_at DESC)` and sort/join indexes across `organizations`, `branches`, `vehicles`, `leads`, `subscriptions`, and `branch_subscriptions`.

- **Public Homepage Featured Vehicles (`src/lib/data/featured.ts`, `src/app/page.tsx`)**:
  - `FEATURED_VEHICLES_LIMIT` is `8` so the `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` layout fills two balanced rows (`4 + 4`) at desktop (`2×4` tablet, `1×8` mobile).
  - `fetchHomepageFeaturedVehicles` (`revalidate = 3600`, tags `featured`, `vehicles`, `public`) returns active `featured_placements` first and backfills remaining slots up to `8` from remaining triple-gated approved vehicles (`vehicle.status = 'approved'`, `branch.status = 'approved'`, `organization.status = 'approved'`, `is_deleted != true`) ordered by rating and recency, degrading gracefully when fewer than 8 vehicles exist.

### Performance Changelog
- **2026-12-11 (Homepage 4×2 Featured Vehicles Grid Fix)**:
  - Increased homepage featured vehicle limit from `6` to `8` (`FEATURED_VEHICLES_LIMIT`) with triple-gated approved backfill (`src/lib/data/featured.ts`, `src/app/page.tsx`) and `h-full` card alignment.
- **2026-12-11 (Site-Wide Query, Cache, Auth & Index Optimization)**:
  - Deduplicated per-request `admin_roles` lookups in `src/lib/security/auth.ts`.
  - Parallelized and slimmed `/admin/vendors`, added `safeUnstableCache` (`60s` + tag invalidations) across admin lists, and deferred client table search filtering.
  - Parallelized `/vendors/[slug]` storefront queries and added `supabase/migrations/20261211170000_performance_indexes.sql`.
