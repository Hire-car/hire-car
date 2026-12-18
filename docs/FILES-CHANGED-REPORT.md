# Files Changed Report — `feature/seo-reviews-content-polish`

**Base Commit:** `55cf3b9` (`master`)  
**Total Modified Tracked Files:** 32  
**Total New Code/Test/Migration Files:** 15 (plus 7 verification reports under `docs/`)  
**Untouched Preserved Assets:** `src/components/vehicle-card.tsx` (PR #34 full-bleed white frame), `vehicle-card-clean-white.png`

---

## 1. Dependencies

| File | Change |
|---|---|
| `package.json` | Added `"qrcode.react": "^4.2.0"` (`framer-motion ^12.40.0` was already installed). |
| `package-lock.json` | +10 lines adding `qrcode.react@4.2.0` cleanly with zero unintended lockfile churn. |

---

## 2. Workstream A — SEO Auto-Indexability, Sitemaps, Robots & Headers

### New Files
- `src/lib/seo/indexing.ts` — Central indexing policy constants (`PUBLIC_INDEX_ROBOTS`, `NOINDEX_FOLLOW_ROBOTS`, `PRIVATE_NOINDEX_ROBOTS`), `getPublicPageRobots()`, `buildCanonicalUrl()`, `isPrivateNoIndexPath()`, and `isCrawlablePublicSitemapPath()`.
- `src/app/auth/layout.tsx` — Server layout enforcing `PRIVATE_NOINDEX_ROBOTS` on `/auth/*`.
- `src/app/account/layout.tsx` — Server layout enforcing `PRIVATE_NOINDEX_ROBOTS` on `/account/*`.

### Modified Files
- `src/lib/seo/index.ts` — Re-exported `./indexing`.
- `middleware.ts` — Added `X-Robots-Tag: noindex, nofollow` on private routes (`isPrivateNoIndexPath`), including unauthenticated 307 redirects, with strict path boundaries that never block `/vendors/*`.
- `next.config.ts` — Added HTTP `X-Robots-Tag: noindex, nofollow` response header rule for private route prefixes (`admin`, `admin-login`, `vendor`, `auth`, `account`, `customer`, `messages`) at the Next.js/CDN header layer.
- `src/app/admin/layout.tsx`, `src/app/vendor/layout.tsx`, `src/app/customer/layout.tsx`, `src/app/messages/layout.tsx` — Enforced `PRIVATE_NOINDEX_ROBOTS`.
- `src/app/(public)/search/layout.tsx` — Standardized to `NOINDEX_FOLLOW_ROBOTS`.
- `src/app/robots.ts` — Aligned `Disallow` rules (`/admin/`, `/admin-login`, `/vendor/`, `/auth/`, `/account/`, `/api/`, `/messages/`, `/customer/`, `/search`, `/search/`) and declared all sitemap chunks.
- `src/app/sitemap.ts` — Fixed Next.js 16 `Promise<string>` `id` handling in `sitemap()`, removed `/search`, replaced synthetic `new Date()` with real database `lastmod` timestamps, and applied triple-gate non-deleted approved vehicle filtering.
- `src/lib/seo/discovery.ts` — Added `tags: ["vehicles", "branches", "seo-discovery"]`, real timestamps, and inventory-gated `suburbUrls` + `suburbCategoryUrls`.
- `src/lib/seo/suburbs.ts` — Added `bankstown` (`2200`, South-West Sydney), extended `checkVerifiedVendorCoverage()` to inspect `branch_service_areas` and exclude `is_deleted`, updated `evaluateSuburbIndexing()` so published suburbs with active local or metro inventory emit `index, follow`.
- `src/lib/seo/invalidate.ts` & `src/app/admin/blog/actions.ts` — Added revalidation for `/sitemap.xml`, `/sitemap/0.xml`, `/sitemap/1.xml`, `/sitemap/2.xml`, and cache tags `"seo-discovery"`, `"branches"`.
- `src/app/(public)/blog/[slug]/page.tsx`, `src/app/(public)/cars/[slug]/page.tsx`, `src/app/(public)/vendors/[slug]/page.tsx` — Standardized explicit `index, follow` and canonical metadata.

---

## 3. Workstream B — Database Migration, Admin Reviews CRUD & No-OTP Submission

### New Files
- `supabase/migrations/20261218100000_reviews_management_and_audit.sql` — Additive migration adding `reviewed_at`, `review_source`, `is_verified`, `reviewer_avatar_url`, `is_deleted`, `deleted_at`, `created_by_admin_id`, `updated_by_admin_id`, `edited_at`, `edit_reason` to `public.reviews`, extending `public.admin_action_logs` target types, adding partial indexes, and updating public RLS (`status = 'approved' AND is_deleted = false`).
- `supabase/migrations/rollback_20261218100000_reviews_management_and_audit.sql` — Paired safe rollback script.
- `src/lib/data/reviews.ts` — Cached public-safe review loader (`getPublishedReviews`) with legacy-column fallback and strict exclusion of private emails/admin IDs/moderation notes.
- `src/app/admin/reviews/actions.ts` — RBAC-protected server actions: `createAdminReviewAction`, `updateAdminReviewAction`, `toggleReviewPublishAction`, `softDeleteReviewAction`, `restoreReviewAction` with Zod validation, server-side booking/lead verification, dual audit logging, and cache revalidation.

### Modified Files
- `src/app/admin/actions.ts` — Updated `moderateReview("delete", ...)` from destructive hard `.delete()` to reversible soft-delete (`status: "deleted", is_deleted: true`) with public cache revalidation.
- `src/app/api/reviews/route.ts` — Removed mandatory SMS OTP friction; kept authentication, per-user/per-IP sliding-window rate limiting, duplicate checks, AI moderation, and honest `is_verified` derivation.
- `src/app/admin/reviews/page.tsx` & `src/app/admin/reviews/reviews-table.tsx` — Added KPI summary cards, 5 status tabs (including Deleted), multi-facet filters (search, rating, vendor, vehicle, date range), View/Add/Edit/Publish/Unpublish/Soft-Delete/Restore dialogs, and cascading vendor→vehicle selector.

---

## 4. Workstreams C, D, E & F — Carousel, Location Polish, Bankstown & Vendor Digital Card

### New Files
- `src/components/reviews/review-carousel.tsx` — Framer Motion `ReviewCarousel` (3/2/1 responsive grid, solid black stars, `#6d28d9` purple links, autoplay + pause + keyboard/swipe + reduced motion).
- `src/components/locations/suburb-category-banners.tsx` — Data-driven suburb category banner cards (live inventory > 0 only).
- `src/app/(public)/locations/[city]/suburbs/[suburb]/[category]/page.tsx` — Dynamic suburb + category landing route with canonical metadata, breadcrumb/FAQ JSON-LD, live fleet grid, and `ReviewCarousel`.
- `src/lib/vendor/vcard.ts` — RFC 6350 `.vcf` vCard serializer (`buildVendorVCard`).
- `src/components/vendor/vendor-digital-card.tsx` — Sticky/responsive `VendorDigitalCard` with `qrcode.react` SVG + PNG export, scanner brackets, Share Profile, Copy Link, Save `.vcf`, and Download QR.

### Modified Files
- `src/app/page.tsx` — Added `ReviewCarousel` section backed by real published reviews.
- `src/app/(public)/locations/[city]/page.tsx` — Styled hero, 3-card Market Insights stat grid, verbatim copy preserved, `ReviewCarousel`, Plus/Minus FAQ accordion, category pills, Popular Suburbs links.
- `src/app/(public)/locations/[city]/suburbs/[suburb]/page.tsx` — Styled hero stat card, `SuburbCategoryBanners`, `ReviewCarousel`, visible Plus/Minus FAQ accordion.
- `src/components/locations/sydney-content.tsx` — Brand-orange header + zebra price table, editorial cards, icon tip cards; **zero wording/link/price/footnote changes**.
- `src/lib/seo/schema.ts` — Added conditional `aggregateRating` to `buildAutoRentalSchema()` strictly when `rating.count > 0`.
- `src/components/vendor-profile-header.tsx` — Added optional backward-compatible `logoUrl?` prop.
- `src/app/(public)/vendors/[slug]/page.tsx` — Two-column desktop sticky layout (`lg:grid-cols-12`), `VendorDigitalCard`, `ReviewCarousel` (`maxDesktopColumns={2}`), `AggregateRating` JSON-LD.

---

## 5. Automated Tests

### New Test Files
- `src/__tests__/seo-auto-indexing.test.ts` (8 tests)
- `src/__tests__/admin-reviews-and-carousel.test.tsx` (5 tests)
- `src/__tests__/location-polish-and-suburb-categories.test.tsx` (2 tests)
- `src/__tests__/vendor-digital-card.test.tsx` (3 tests)

### Updated Existing Test Files
- `src/lib/seo/__tests__/suburb-accuracy.test.ts` — Updated Scenario 2 expectation for approved suburb auto-indexing rule.
- `src/lib/seo/__tests__/suburbs.test.ts` — Updated Sydney suburb count (`9 → 10`, asserting `bankstown`) and total curated count (`24 → 25`).
- `src/__tests__/marketplace-client-enhancements.test.ts` — Updated `moderateReview("delete")` test to assert reversible soft-delete (`update`) instead of destructive hard `delete`.
