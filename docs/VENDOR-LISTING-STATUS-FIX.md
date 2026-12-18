# Vendor Listing Status Flow & Optional ABN Fix

**Branch:** `feature/final-polish-logo-cards-listing`  
**Date:** 2026-12-18

---

## 1. Root Causes Resolved

1. **AI Moderation Auto-Suspending Vendor Listings (`src/app/vendor/vehicles/actions.ts`):**
   - Previously, `createVehicle` and `updateVehicle` called `evaluateVehicleListing()` (Gemini AI) and automatically overwrote `status = "suspended"` whenever `!moderation.isApproved`. Listings with short titles or blank optional `notes` could be silently suspended on creation.
   - `updateVehicle` also cleared `suspended_at = null` when AI approved an edit, risking interference with manual admin suspensions.
2. **Completeness Sync Conflating Approval Status with Subscription (`src/app/vendor/vehicles/actions.ts`):**
   - `syncVehicleCompletenessStatus()` previously flipped `status` from `"approved"` to `"pending"` when a vendor lacked an active subscription, mixing listing approval status with payment visibility.
3. **ABN Hard-Required Across DB, RPCs, Zod, and UI:**
   - `public.organizations.abn` had `NOT NULL` and `CHECK (abn ~ '^[0-9]{11}$')`.
   - `onboardingSchema`, `transferBranchSchema`, `createVendorOrgSchema`, and multiple UI modals/forms blocked submission when ABN was left blank.
   - Several admin/vendor tables called `.toLowerCase()` / `.includes()` on `vendor.abn` without null-safety.

---

## 2. New Forward Behavior (Live-by-Default + Optional ABN)

### Vehicle Creation & Updates
- **`createVehicle`:** Always inserts new vehicles with `status = "approved"` (live-by-default) even when all optional fields (VIN, license plate, color, notes, weekly/monthly/offer rates, gallery images) are left blank.
- **Advisory AI Review:** `evaluateVehicleListing()` remains active strictly as an **advisory signal** — if flagged, it inserts an open `fraud_flags` record (`reason: "AI Advisory Review (listing kept live): ..."`) for admin visibility **without** suspending the vehicle.
- **`updateVehicle`:** Never auto-suspends on vendor edits and never clears `suspended_at` or modifies `status` on an admin-suspended vehicle.
- **`syncVehicleCompletenessStatus`:** Never demotes `status` from `"approved"` to `"pending"` or `"suspended"`. Syncs `is_public = limitInfo.hasActiveSubscription` (gracefully skipping if `is_public` column is absent in pre-migration environments) and keeps the search index aligned.

### Optional ABN (All Flows + Null Safety)
- **Additive Migration (`supabase/migrations/20261218150000_optional_abn_and_listing_defaults.sql`):**
  - Drops `NOT NULL` on `public.organizations.abn` and updates `organizations_abn_check` to `CHECK (abn IS NULL OR abn = '' OR abn ~ '^[0-9]{11}$')`.
  - Updates `app_private.create_vendor_onboarding()` and `public.admin_create_vendor_and_branch()` to normalize blank ABN to `NULL` via `NULLIF(TRIM(COALESCE(..., '')), '')` while preserving `app_private.is_owner_or_super_admin()` RBAC.
  - Paired rollback saved at `supabase/rollbacks/20261218150000_optional_abn_and_listing_defaults.down.sql`.
- **Zod & Forms:** Added `optionalAbnSchema` in `src/lib/validation/schemas.ts`, relaxed `createVendorOrgSchema.abn` in `src/lib/validation/admin-panel.ts`, removed HTML `required` on ABN inputs in onboarding, admin vendor creation modal, and branch transfer dialogs. Non-empty malformed ABNs are still rejected with a clear error message.
- **Null Safety:** Hardened `subscriptions-client.tsx`, `subscriptions/page.tsx`, `share-lead-dialog.tsx`, and `vendor/branches/page.tsx` so `abn = null` never causes runtime errors.

### Admin Moderation & Payment Enforcement Preserved
- **Admin Manual Moderation:** Admins retain full manual approve, suspend, reject, and soft-delete controls via `/admin/listings`, `/admin/vendors/[vendorId]/listings`, `updateVehicleStatusAction`, and `/api/admin/moderation`. Manually suspended vehicles are never re-promoted by vendor edits or reindex jobs.
- **Payment Enforcement (`is_public`):**
  - `createVehicle` writes `is_public = Boolean(limitInfo.hasActiveSubscription)` (with graceful schema fallback if `is_public` is not yet deployed).
  - Public loaders (`src/lib/search/typesense.ts`, `src/lib/data/featured.ts`, `src/lib/data/public.ts`, `src/app/(public)/vendors/[slug]/page.tsx`) gracefully select `is_public` and exclude any row where `is_public === false`.
  - When a vendor's subscription expires and `is_public` flips to `false`, the vehicle keeps `status = "approved"` (zero data/photo deletion, no false suspension) while staying completely hidden from public search and storefront pages.

---

## 3. Approval-Gated Production SQL (NOT RUN ON PRODUCTION)

> **STOP — DO NOT AUTO-RUN.** Run Step A (read-only preview) first in the production Supabase SQL Editor, review every returned row, and only run Step B and Step C after explicit owner confirmation.

Full standalone SQL file: [`supabase/approval-gated/FINAL-POLISH-RECOVERY-SQL.sql`](../supabase/approval-gated/FINAL-POLISH-RECOVERY-SQL.sql)

### Step A — Read-Only Preview of Existing Auto-Suspended Vehicles (Safe to Run Anytime)
```sql
SELECT
  v.id,
  v.slug,
  v.title,
  v.status,
  v.created_at,
  v.updated_at,
  o.name AS vendor_name,
  o.status AS vendor_status,
  b.name AS branch_name,
  b.status AS branch_status,
  ff.reason AS latest_fraud_flag_reason
FROM public.vehicles v
JOIN public.organizations o ON o.id = v.organization_id
JOIN public.branches b ON b.id = v.branch_id
LEFT JOIN LATERAL (
  SELECT reason
  FROM public.fraud_flags
  WHERE resource_type = 'vehicle'
    AND resource_id = v.id
  ORDER BY created_at DESC
  LIMIT 1
) ff ON true
WHERE v.status = 'suspended'
  AND COALESCE(v.is_deleted, false) = false
  AND o.status = 'approved'
  AND b.status = 'approved'
  AND COALESCE(b.is_deleted, false) = false
  AND (
    ff.reason ILIKE 'AI Moderation Auto-Suspension%'
    OR ff.reason IS NULL
  )
ORDER BY v.created_at DESC;
```

### Step B — Commented Approval-Gated Recovery `UPDATE` (Uncomment ONLY After Reviewing Step A)
```sql
-- BEGIN;
--
-- -- Re-activate ONLY vehicles that were auto-suspended by AI moderation
-- -- (never touches manually suspended or soft-deleted listings).
-- UPDATE public.vehicles v
-- SET
--   status = 'approved',
--   suspended_at = NULL,
--   updated_at = now()
-- WHERE v.status = 'suspended'
--   AND COALESCE(v.is_deleted, false) = false
--   AND EXISTS (
--     SELECT 1
--     FROM public.fraud_flags ff
--     WHERE ff.resource_type = 'vehicle'
--       AND ff.resource_id = v.id
--       AND ff.reason ILIKE 'AI Moderation Auto-Suspension%'
--   )
-- RETURNING v.id, v.title, v.status;
--
-- COMMIT;
```

### Step C — Optional ABN Additive Schema Migration
Apply `supabase/migrations/20261218150000_optional_abn_and_listing_defaults.sql` in the production Supabase SQL Editor when ready to allow blank ABN on production vendor onboarding/creation.
