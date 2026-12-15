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

## Reliability, Location, Public Images & Next.js 16 Cache Invalidation

1. **Create-Vehicle Idempotency & Soft-Delete Preservation (`src/app/vendor/vehicles/vehicle-form.tsx`, `src/app/vendor/vehicles/actions.ts`)**:
   - `VehicleForm` uses a single `onSubmit` handler guarded synchronously by `submitInFlightRef` alongside `isSubmitting`, sends a per-attempt `idempotencyKey`, and rotates the key only after reset on create success.
   - `createVehicle` deduplicates concurrent requests via an in-process lock map (`inFlightVehicleCreates`), checks `audit_logs.metadata.idempotency_key`, and guards against duplicate inserts matching `(organization_id, branch_id, title, make, model, year, price_per_day_aud)` created within 60 seconds.
   - `deleteVehicle` soft-deletes (`status = 'deleted'`, `is_deleted = true`, `deleted_at = now()`) with `archived` legacy fallback so historical leads/bookings foreign keys are never destroyed, while immediately evicting from Typesense and pSEO caches.
2. **Branch Location Source of Truth (`src/lib/locations/format.ts`, `src/app/(public)/cars/[slug]/page.tsx`, `src/app/vendor/vehicles/page.tsx`)**:
   - Both Vendor Fleet and Public `/cars/[slug]` detail/metadata/JSON-LD use `formatBranchDisplayLocation` and `formatBranchCityState` (`branch.suburb` priority over `branch.name`, paired with `branch.city`, e.g. `Liverpool (Sydney)` and `Liverpool (Sydney), NSW`).
   - Public breadcrumbs use `getBranchBreadcrumbLocality` so suburb-level branches link to `/locations/{city}/suburbs/{suburb}` before the category link (`Home > Locations > Liverpool > People Mover > ...`).
   - `checkVerifiedVendorCoverage` (`src/lib/seo/suburbs.ts`) checks `branches.suburb` and `branches.service_suburbs` (with legacy fallback) so dynamic suburb pages verify local branch presence reliably.
3. **Public (Anon) Vehicle Images & Bucket Promotion (`src/lib/image-loader.ts`, `src/lib/storage/vehicle-images.ts`, `supabase/migrations/20261212100000_vehicle_images_public_rls.sql`)**:
   - `customImageLoader` serves direct `/storage/v1/object/public/` Supabase Storage URLs by default so Supabase Free-tier projects never hit HTTP 403 on `/storage/v1/render/image/public/` (set `NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS=true` on Pro+ plans to re-enable resize transforms with `resize=contain`).
   - `promoteVehicleImagesToPublicBucket` moves objects from `pending-vehicle-images` to `vehicle-images` whenever listings/vendors are approved, matching `vehicle_images.approved = true`.
   - `20261212100000_vehicle_images_public_rls.sql` guarantees `vehicle-images` is public-read (`storage.objects`) and restricts anonymous `SELECT` on `public.vehicle_images` to `approved = true` images of non-deleted, triple-gated approved vehicles/branches/organizations.
4. **Next.js 16 Cache-Invalidation Rule (`src/lib/cache/safe-cache.ts`)**:
   - Single-argument `revalidateTag(tag)` is forbidden across `src/`. Every server action and invalidation helper must call `safeInvalidateTag(tag)` / `safeRevalidateTag(tag)`, which triggers `updateTag(tag)` (for immediate Server Action read-your-own-writes expiration) plus two-argument `revalidateTag(tag, "max")`.
   - Every client mutation caller must invoke `router.refresh()` inside `startTransition` upon success so updated server state renders immediately without a manual hard-refresh.

### Location-Page Filter Architecture
1. **Shared Search Reuse (Zero Parallel Engines)**:
   - `/locations/[city]` (`src/app/(public)/locations/[city]/page.tsx`) and `/locations/[city]/suburbs/[suburb]` (`src/app/(public)/locations/[city]/suburbs/[suburb]/page.tsx`) mount `LocationFilterResults` (`src/components/locations/location-filter-results.tsx`), which reuses `PriceRangeControl` (`src/components/search/price-range-control.tsx` — commit-on-drag-end + debounce slider shared with `FilterSidebar`), `FilterChips`, `Sheet`, and `/api/search`.
2. **Exact 4-Filter Scope & Location-Scoping Guarantee**:
   - Exposes only **Daily Price Range**, dynamic **Vehicle Type** (populated from location `facetCounts.category`, no hardcoding), **Seats** (`2-5`, `6-9`, `10+`), and **Transmission** (`Auto` / `Manual`).
   - `buildLocationSearchApiParams` (`src/lib/locations/location-filters.ts`) always locks `city` (and optional suburb `q`) with `perPage=24` against `/api/search` so all approved vehicles in that location are evaluated (`"Showing X of Y vehicles"` reflects the true filtered pool `Y`, not the initial 24 cards) and out-of-location cars never appear.
3. **URL, Canonical, Noindex & ISR SEO Rule**:
   - Location routes do not read `searchParams` on the server so unfiltered `/locations/[city]` and `/locations/[city]/suburbs/[suburb]` remain statically built under ISR (`revalidate = 3600`), indexable, and keep canonical totals (`total` listings, `Market Insights`, JSON-LD) untouched.
   - Active filter selections round-trip cleanly via query params on the same path (`?minPrice=...&maxPrice=...&type=...&seats=...&transmission=...`), keep `<link rel="canonical">` anchored to the base location URL, and enforce `<meta name="robots" content="noindex, follow" />` via `syncDocumentLocationRobotsMeta`.

### Bugfix Changelog
- **2026-12-15 (Approved Vehicle Persistence Across Search Index, Completeness Sync & Public Caches)**:
  - **Root Causes Addressed**:
    1. `syncVehicleCompletenessStatus` (`src/app/vendor/vehicles/actions.ts`) previously demoted `approved` vehicles back to `pending` (and queued a Typesense `delete` job) whenever optional fields (`vin`, `license_plate`, `color`) or `vehicle_images` (`imagesCount === 0`) were missing, and failed to exclude `rejected`/`deleted`/`archived` statuses.
    2. `processSearchIndexJobs` and `POST /api/search/reindex` (`src/lib/search/typesense.ts`, `src/app/api/search/reindex/route.ts`) processed only 10 queued jobs per pass, serialized `null` optional fields into Typesense documents, omitted `is_deleted` checks, and `/api/search/reindex` only wrote a malformed `"healthcheck"` document instead of reconciling approved vehicles (including 0-image listings).
    3. `moderateVendor` / `moderateBranch` (`src/app/admin/actions.ts`) and `POST /api/admin/moderation` did not process `search_index_jobs` or invalidate `/vendors/[slug]`; `getVendorVehicles` (`src/app/(public)/vendors/[slug]/page.tsx`) lacked `safeUnstableCache` tags, truncated at 12 cars, and skipped branch/soft-delete filtering; `public/sw.js` (`v4`) served `staleWhileRevalidate` HTML snapshots on `/`, `/search`, `/locations/*`, and `/cars/*`.
  - **Persistence Fix**: Optional fields (`vin`, `license_plate`, `color`, images) no longer demote approved vehicles; legitimate spam/fraud suspension (`evaluateVehicleListing` `isApproved: false`) and explicit delete/suspend remain enforced; Typesense indexing/reconciliation explicitly includes 0-image approved vehicles with schema-safe omitted optional fields and placeholder image resolution; `/vendors/[slug]` and all public ISR/data caches invalidate together; `public/sw.js` (`v5`) uses `networkFirst` for HTML navigations.
- **2026-12-15 (Honest Trust Copy, Data-Driven `no_hidden_fees` Badge, Optional VIN/Plate/Color & Auto-Approve)**:
  - **Detail Trust Copy (`src/app/(public)/cars/[slug]/page.tsx`)**: Replaced `"No booking fees or hidden charges"` in the `"Why Hire Car"` card with `"No booking fees — vendor extras shown upfront"` (keeping the other three trust bullets and layout identical).
  - **Data-Driven `no_hidden_fees` Badge (`src/components/vehicle-card.tsx`, `src/app/(public)/cars/[slug]/page.tsx`, `src/lib/data/featured.ts`, `src/lib/data/public.ts`, `src/lib/search/typesense.ts`, `src/app/(public)/vendors/[slug]/page.tsx`, `src/app/customer/saved/page.tsx`)**: All card and detail queries now pass `no_hidden_fees`, and the `"No hidden fees"` badge renders strictly when `noHiddenFees === true` / `no_hidden_fees === true`.
  - **Optional VIN/Plate/Color & Auto-Approve (`src/app/vendor/vehicles/actions.ts`, `vehicle-form.tsx`, `vendor/vehicles/page.tsx`, `src/app/api/v1/vehicles/route.ts`)**: New minimally-valid listings (`title`, `make`, `model`, `year`, `category`, `seats`, `fuel`, `transmission`, `pricePerDayAud`, `branchId`) default to `status = "approved"` (unless explicit `evaluateVehicleListing` fraud/spam moderation suspends them). `syncVehicleCompletenessStatus` no longer blocks or downgrades listings for missing VIN, license plate, color, or images—requiring only an active subscription—and triggers Typesense + pSEO invalidation.
  - **Admin Approval for Existing Suspended Vehicles (`src/app/admin/lifecycle-actions.ts`, `src/app/admin/listings/listings-table.tsx`)**: Added Super-Admin/Owner-gated `approveSuspendedVehiclesAction` (reusing `updateVehicleStatusAction`) alongside per-row **Approve** controls in `/admin/listings?status=suspended`.
- **2026-12-15 (Super Admin Vendor-Based Vehicle Listing Management)**:
  - **Shared Backend & Authorization (`src/lib/admin/vendor-fleet.ts`)**: Added `authorizeVehicleOrganizationAccess` (authorizes organization members OR platform `owner` / `super_admin` roles on verified existing organizations without lowering RLS or exposing vendor emails) and `getAdminVendorFleetData` (powering both vendor and branch fleet views with strict branch ownership validation).
  - **Reused Vehicle Actions & Audit Trail (`src/app/vendor/vehicles/actions.ts`, `image-actions.ts`, `ai-actions.ts`, `vehicle-form.tsx`)**: Reused existing Zod validation, completeness auto-approval (`syncVehicleCompletenessStatus`), subscription/limit enforcement (`getVehicleLimitInfo`), image upload/promotion, and soft delete while tagging `audit_logs` metadata with `actor_role: "super_admin" | "vendor"` and `managed_on_behalf_of_vendor`.
  - **Routes & UI (`src/components/admin/vendor-fleet-manager.tsx`)**: Added Super-Admin-only `"Manage Listings"` (`/admin/vendors/[vendorId]/listings`) and `"Manage Vehicles"` (`/admin/branches/[branchId]/vehicles`) entry points inside `/admin/vendors` and `/admin/branches`, complete with DB fleet counts, branch filter selector, View Details modal, Edit/Create reusing `VehicleForm`, and publication status management via `updateVehicleStatusAction` / `softDeleteVehicleAction`.
- **2026-12-12 (Vendor Dashboard & Vehicles Enum-Safe Count/Read Hotfix)**:
  - **Root cause**: `getVehicleLimitInfo` (`src/lib/data/vendor.ts`) and `getOrganizationVehicles` (`src/app/vendor/vehicles/actions.ts`) filtered vehicles using `.neq("status", "archived")`. Because production `public.approval_status` contains `'deleted'` rather than `'archived'`, PostgREST rejected the query (`22P02`, with an empty error message on `HEAD` count requests), causing `"Failed to load dashboard"` and `"Failed to load vehicles"`.
  - **Contract (`src/lib/vehicles/active-statuses.ts`)**: Vendor reads and limit checks now use `applyActiveVehicleFilter`, which filters `.in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES)` (`["pending", "approved", "rejected", "suspended"]`) + `.or("is_deleted.is.null,is_deleted.eq.false")` (with clean fallback omitting `is_deleted` / `suburb` / embeds on legacy schemas) and normalizes `branches` / `vehicle_images` shapes safely.
- **2026-12-12 (Location-Page Inline Filters & SEO/ISR Guardrails)**:
  - Extracted `PriceRangeControl` from `FilterSidebar` and extended `filter-engine.ts` (`seatRanges`: `2-5`, `6-9`, `10+`, `type` alias, `"auto"`/`"manual"` normalization) + `/api/search` Zod validation.
  - Added location-scoped 4-filter bar + mobile `Sheet` drawer (`LocationFilterResults`) and clickable hero category links to `/locations/[city]` and `/locations/[city]/suburbs/[suburb]`, preserving ISR + canonical/noindex SEO rules and triple-gated public search.
- **2026-12-12 (Duplicate Vehicle Guard, Branch Suburb Parity, Anon Public Images & Next 16 Cache Sweep)**:
  - Added synchronous + server-side idempotency to `createVehicle` and converted `deleteVehicle` to soft delete (`vehicle-form.tsx`, `vendor/vehicles/actions.ts`).
  - Unified branch display formatting (`Liverpool (Sydney)`) and suburb breadcrumbs across Vendor Fleet, `/cars/[slug]`, and `checkVerifiedVendorCoverage` (`src/lib/locations/format.ts`, `src/lib/data/public.ts`, `src/lib/seo/suburbs.ts`).
  - Fixed Free-tier Supabase `/storage/v1/render/image/` 403 breaks in `src/lib/image-loader.ts`, added cross-bucket image promotion (`src/lib/storage/vehicle-images.ts`), and added `supabase/migrations/20261212100000_vehicle_images_public_rls.sql`.
  - Replaced all remaining single-arg `revalidateTag` wrappers with Next 16 `safeInvalidateTag` (`updateTag` + `revalidateTag(tag, "max")`) and added `router.refresh()` across missing vendor/admin client callers.
