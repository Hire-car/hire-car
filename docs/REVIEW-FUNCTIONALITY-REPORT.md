# Review Functionality Report — Admin Management, No-OTP Submission & Public Carousel

**Scope:** Workstreams B & C (`supabase/migrations/20261218100000_reviews_management_and_audit.sql`, `src/app/admin/reviews/*`, `src/app/api/reviews/route.ts`, `src/lib/data/reviews.ts`, `src/components/reviews/review-carousel.tsx`).

---

## 1. Database Schema & Additive Migration

- **Forward Migration:** `supabase/migrations/20261218100000_reviews_management_and_audit.sql`
- **Paired Rollback:** `supabase/migrations/rollback_20261218100000_reviews_management_and_audit.sql`
- **Applied Locally:** Applied cleanly to local Docker Postgres (`supabase_db_Carhire`); **NOT yet applied to production**.
- **Columns Added to `public.reviews` (all nullable or defaulted; zero destructive changes):**
  - `reviewed_at` (`timestamptz`)
  - `review_source` (`text`, default `'customer_web'`)
  - `is_verified` (`boolean`, default `false`)
  - `reviewer_avatar_url` (`text`)
  - `is_deleted` (`boolean`, default `false`)
  - `deleted_at` (`timestamptz`)
  - `created_by_admin_id` (`uuid`)
  - `updated_by_admin_id` (`uuid`)
  - `edited_at` (`timestamptz`)
  - `edit_reason` (`text`)
- **Public RLS Policy:** Updated so anonymous/public reads ONLY return rows where `status = 'approved' AND is_deleted = false`.
- **Legacy Schema Compatibility:** `src/lib/data/reviews.ts`, `src/app/admin/reviews/page.tsx`, `src/app/admin/reviews/actions.ts`, and `src/app/api/reviews/route.ts` include graceful fallbacks if new columns are queried before production migration executes.

---

## 2. Super Admin Review Management (`/admin/reviews`)

- **RBAC Enforcement:** All server actions (`createAdminReviewAction`, `updateAdminReviewAction`, `toggleReviewPublishAction`, `softDeleteReviewAction`, `restoreReviewAction`) enforce server-side admin/owner/moderator authorization before any database query or mutation.
- **Full Lifecycle Capabilities:**
  - **KPI Strip:** Total Published, Pending Review, Average Published Rating, Added in Last 7 Days.
  - **Status Tabs:** All Active, Pending, Published (`approved`), Rejected, and Deleted (soft-deleted, restorable).
  - **Filters:** Free-text search (customer, vendor, vehicle, body), star rating (`1–5`), Vendor dropdown, cascading Vehicle dropdown, and Date Range (`7 / 30 / 90` days).
  - **Add Review Dialog:** Cascading Vendor → Vehicle selector, reviewer name, star rating, review date, body, optional avatar URL, optional booking/lead UUID, initial status.
  - **Edit Review Dialog:** Edits reviewer name, rating, body, vehicle, review date, avatar URL, and optional `edit_reason` — persisted with `updated_by_admin_id`, `edited_at`, and logged to `admin_action_logs` + `audit_logs`.
  - **Publish / Unpublish Toggle:** Flips status between `approved` and `pending`/`rejected` with immediate cache revalidation (`revalidateTag("reviews", "max")`, `revalidateTag("testimonials", "max")`, `revalidateTag("vendors", "max")`, plus concrete vendor/location/home paths).
  - **Soft Delete & Restore:** Reversible soft-delete (`is_deleted = true`, `status = 'deleted'`, `deleted_at = now()`) replacing hard `.delete()` across both `src/app/admin/reviews/actions.ts` and legacy `src/app/admin/actions.ts`.

---

## 3. Truthful Verification & No-OTP Customer Submission

- **Truthful `is_verified` Rule:**
  - Admin-created reviews are **never** marked verified unless a valid `bookingRef` / `lead_id` UUID is verified server-side against `public.leads` for that exact `organization_id`.
  - Customer reviews submitted via `POST /api/reviews` derive `is_verified = true` ONLY when a matching lead exists for that authenticated customer's email + vendor. Unverified customer feedback is accepted without mandatory SMS OTP (`is_verified = false`, `status = 'pending'`) and routed to the admin moderation queue.
- **Anti-Spam Protection Without OTP Friction:**
  - Authenticated session required (`401` if signed out).
  - Sliding-window rate limiting per user (`5/hr`) and per IP (`10/hr`).
  - Duplicate submission prevention (`409`).
  - Automated AI spam/policy moderation via `evaluateReview()`.

---

## 4. Public Framer Motion Review Carousel (`ReviewCarousel`)

- **Component:** `src/components/reviews/review-carousel.tsx`
- **Placements:**
  1. Homepage (`/`) — 3 desktop / 2 tablet / 1 mobile
  2. City pages (`/locations/[city]`) — 3 / 2 / 1
  3. Suburb pages (`/locations/[city]/suburbs/[suburb]`) — 3 / 2 / 1
  4. Suburb category pages (`/locations/[city]/suburbs/[suburb]/[category]`) — 3 / 2 / 1
  5. Vendor pages (`/vendors/[slug]`) — `maxDesktopColumns={2}` inside the 8-column main panel / 2 tablet / 1 mobile
- **Visual & Accessibility Verification (Playwright Local QA):**
  - Clean single-track `AnimatePresence mode="wait"` transitions (fixed initial `popLayout` card overlap caught during visual QA).
  - Solid black 5-star icons (`fill="#0f172a"`), `#6d28d9` purple vehicle/vendor link, circular avatar or initials badge, 2–4 line clamped body, bold customer name, AU-formatted date (`10 Dec 2026`), and honest `Verified booking` badge rendered **only** when `isVerified === true`.
  - Aggregate rating pill (`★ 5.0 (3 reviews)`) and top-right `<` `>` circular chevrons, keyboard `ArrowLeft`/`ArrowRight`, touch swipe, pause on hover/focus, and `prefers-reduced-motion` support.
  - **Local QA Seed Note:** 5 local-only QA test reviews (`e0000000-0000-4000-8000-000000000001..5`) were inserted into local Docker Postgres (`supabase_db_Carhire`) strictly for visual QA and never touched production.
