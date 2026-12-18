# Billing vs Vendor Consistency — Targeted Fix Report

**Branch:** `fix/admin-billing-vendor-consistency`  
**Status:** Implemented and verified locally. **Not committed, pushed, PR'd, merged, or deployed.**  
**Note on Branch State:** Because the prior `feature/seo-reviews-content-polish` work was uncommitted locally awaiting owner approval, `fix/admin-billing-vendor-consistency` was created without discarding or reverting any of those files. The table below lists **only** the files created/modified specifically for this Billing vs Vendors consistency & payment audit fix.

---

## 1. Classification of Every Finding

| # | Finding | Classification | Resolution in This Branch |
|---|---|---|---|
| 1 | Both `/admin/billing` and `/admin/vendors` read `organizations.name`; FK `subscriptions.organization_id -> organizations.id` prevents orphan rows. | **EXPECTED BEHAVIOUR** | Extracted shared `resolveCanonicalVendorIdentity()` + `CANONICAL_VENDOR_IDENTITY_SELECT` so `/admin/billing`, `/admin/vendors`, and `/admin/subscriptions` can never diverge. |
| 2 | `/admin/billing` displays subscriptions for `pending`, `suspended`, and `rejected` vendors without indicating their organization status (causing confusion when compared against `/admin/vendors?status=approved`). | **CONFIRMED BUG (UX/Clarity)** | Added clickable non-approved status chip (`Pending` / `Suspended` / `Rejected`) next to the vendor name in `/admin/billing`, linking directly to `/admin/vendors?status=<status>`. |
| 3 | `/admin/billing` displays a plain green `active` badge for non-Stripe rows (`stripe_subscription_id IS NULL`), hiding whether a subscription is real Stripe revenue, manual/admin-assigned, or an unlinked local DB flag. | **CONFIRMED BUG (Misleading Status)** | Added `classifyBillingSource()` and truthful billing-source chips in `/admin/billing`: `Stripe` (verified `sub_*`), `Manual / Admin` (`manual_offline`), or `Local (no Stripe ID)` (amber warning for unlinked rows). Period Start/End render real `en-AU` dates when present and honest `—` when null (never fabricated). |
| 4 | `/admin/vendors` paginated at 20 rows (`Approved (33)` spans 2 pages) with client-only search over those 20 rows, hiding page-2 vendors during search. | **CONFIRMED BUG (Search + Pagination)** | Moved vendor search server-side (`src/lib/admin/vendors-query.ts`) across name, ABN, `billing_email`, and owner `full_name` BEFORE pagination, synced to URL params (`status`, `page`, `q`), and updated pagination footer to `"Showing X–Y of Z <status> vendors (Page N of M)"`. |
| 5 | Cache invalidation gaps: org rename (`updateOrganizationProfile`), vendor moderation (`moderateVendor`), and Stripe webhooks (`upsertSubscriptionRecord`, `approveOrganizationIfEligible`, `invoice.*`, `customer.subscription.*`) did not invalidate `admin-billing` / `admin-vendors` / `admin-subscriptions` consistently. | **CONFIRMED BUG** | Added `invalidateAdminVendorAndBillingCaches()` and wired it into all 4 mutation paths + added `admin-vendors` / `vendors` cache tags to `/admin/billing` and `/admin/subscriptions`. |
| 6 | Stripe webhook `invoice.paid` / `invoice.payment_succeeded` updated `current_period_end` but omitted `current_period_start`; `upsertSubscriptionRecord` did not explicitly set `payment_source: "stripe"`. | **CONFIRMED BUG** | Updated `webhook/route.ts` to write `current_period_start` from `invoice.period_start` when present, and updated `upsertSubscriptionRecord` to write `payment_source: "stripe"` (with legacy fallback). |
| 7 | `/api/cron/reconcile-subscriptions` was not scheduled in `vercel.json` and failed open if `CRON_SECRET` was unset. | **CONFIRMED CONFIG & SECURITY GAP** | Appended `/api/cron/reconcile-subscriptions` (`0 2 * * *` daily — compatible with Vercel Hobby daily cron limit) to `vercel.json` (preserving existing crons) and hardened its `CRON_SECRET` guard to fail closed with `401 Unauthorized` when missing or mismatched. |
| 8 | Production `subscriptions` rows with `stripe_subscription_id IS NULL` and `payment_source = 'stripe'` default. | **DATA GAP (Needs Approved SQL)** | Read-only diagnostic SQL provided below; optional approval-gated `UPDATE` proposal separated clearly below (NOT executed). |
| 9 | Live Stripe Dashboard webhook URL, live vs test keys, Price IDs, and event delivery logs. | **UNVERIFIED (Needs Stripe Dashboard Access)** | Documented in owner checklist in `docs/PAYMENT-SETUP-VERIFICATION.md`. |

---

## 2. Files Changed Specifically for This Fix

### New Files
- `src/lib/admin/vendor-identity.ts` — Shared `CANONICAL_VENDOR_IDENTITY_SELECT`, `resolveCanonicalVendorIdentity()`, `classifyBillingSource()`, and `invalidateAdminVendorAndBillingCaches()`.
- `src/__tests__/admin-billing-vendor-consistency.test.tsx` — 4 automated unit/component tests covering canonical name resolution, billing-source truthfulness, real vs `—` period dates, non-approved status chips, and cache-tag invalidation.
- `docs/BILLING-VENDOR-MISMATCH-AUDIT.md`, `docs/PAYMENT-SETUP-VERIFICATION.md`, `docs/BILLING-VENDOR-FIX-REPORT.md`.

### Modified Files
- `src/app/admin/billing/page.tsx` — Fetches `organizations(id, name, status)`, `payment_source`, `stripe_customer_id`, `stripe_subscription_id`, `billing_interval`, `cancel_at_period_end` (with legacy fallback); maps via `resolveCanonicalVendorIdentity` & `classifyBillingSource`; subscribes to `["admin-billing", "subscriptions", "admin-vendors", "vendors"]` cache tags.
- `src/app/admin/billing/billing-table.tsx` — Preserves exact layout/columns; adds clickable non-approved vendor status chip (`pending`/`suspended`/`rejected`), truthful billing-source badge (`Stripe` / `Manual / Admin` / `Local (no Stripe ID)`), safe `formatPeriodDate()` (`—` fallback), and search matching on status & source.
- `src/app/admin/vendors/page.tsx` — Uses `resolveCanonicalVendorIdentity()` and displays `"Showing X–Y of Z <status> vendors (Page N of M)"`.
- `src/app/admin/subscriptions/page.tsx` — Uses `resolveCanonicalVendorIdentity()` and adds `admin-vendors` / `vendors` cache tags.
- `src/lib/billing/webhook-helpers.ts` — Sets `payment_source: "stripe"` on Stripe upserts (with legacy fallback) and calls `invalidateAdminVendorAndBillingCaches()` in `upsertSubscriptionRecord` and `approveOrganizationIfEligible`.
- `src/app/api/stripe/webhook/route.ts` — Writes `current_period_start` on `invoice.paid` / `invoice.payment_succeeded` / `invoice.finalized` and calls `invalidateAdminVendorAndBillingCaches()` on invoice/subscription mutations.
- `src/app/admin/actions.ts` — Adds `revalidatePath("/admin/billing")`, `revalidatePath("/admin/subscriptions")`, `safeRevalidateTag("admin-billing")`, `safeRevalidateTag("subscriptions")` to `moderateVendor`.
- `src/app/vendor/settings/actions.ts` — Calls `invalidateAdminVendorAndBillingCaches(organizationId)` + `revalidatePath("/vendors", "layout")` in `updateOrganizationProfile`.

---

## 3. Verification Results

- `npx tsc --noEmit`: **PASS (0 errors)**
- `npx eslint` (all 10 touched files): **PASS (0 errors, 0 warnings)**
- `npx vitest run --maxWorkers=4`: **PASS (86/86 files, 655/655 tests)**
- `npm run build`: **PASS (81/81 routes)**
- Playwright Authenticated Local QA (`http://localhost:3005`, viewports `1024px`, `1440px`, `1920px`):
  - `/admin/billing`: **PASS (`overflowX: false` at 1024/1440/1920)** — verified `Veloora Hire Car` (`active` + `Stripe`, `01/12/2026` → `01/01/2027`), `Aplus Car Hire` (`Pending` chip + `Local (no Stripe ID)` + `—`), `Karthik Tours and Transport Pty ltd` (`Suspended` chip + `Manual / Admin` + `—`).
  - `/admin/vendors?status=approved` & `/admin/vendors?status=suspended`: **PASS (`overflowX: false` at 1024/1440/1920)** — verified identical canonical names and `"Showing 1–6 of 6 approved vendors (Page 1 of 1)"`.
  - Archived screenshots (outside git repo): `qa-admin-billing-after-1440.png`, `qa-admin-vendors-approved-1440.png`, `qa-admin-vendors-suspended-1440.png`.

---

## 4. Proposed Production SQL (SEPARATED — DO NOT RUN `UPDATE` WITHOUT REVIEW)

### A. Read-Only Diagnostic SQL (`SELECT` ONLY — Safe to run immediately)
See full diagnostic queries in `docs/BILLING-VENDOR-MISMATCH-AUDIT.md` Section 3.

### B. Optional Approval-Gated Cleanup Proposal (`UPDATE` — Awaiting Owner Approval)
**ONLY** after running the `SELECT` diagnostic above and confirming which rows with `stripe_subscription_id IS NULL` were intentionally granted offline by you (vs accidental unpaid rows):

```sql
-- PROPOSAL ONLY — DO NOT RUN UNTIL YOU REVIEW THE SELECT OUTPUT ABOVE.
-- Option 1: Re-label intentionally granted offline plans whose payment_source defaulted to 'stripe'
-- (Replace the UUID list with ONLY the specific organization_ids you explicitly granted offline.)
-- UPDATE public.subscriptions
-- SET payment_source = 'manual_offline',
--     updated_at = now()
-- WHERE stripe_subscription_id IS NULL
--   AND payment_source = 'stripe'
--   AND organization_id IN (
--     '00000000-0000-0000-0000-000000000000'
--   );

-- Option 2: Mark genuinely unpaid / accidental local-flag rows as 'incomplete' instead of 'active'
-- (NEVER delete rows; reversible status update only, after verifying with SELECT.)
-- UPDATE public.subscriptions
-- SET status = 'incomplete',
--     updated_at = now()
-- WHERE stripe_subscription_id IS NULL
--   AND payment_source <> 'manual_offline'
--   AND status = 'active'
--   AND organization_id IN (
--     '00000000-0000-0000-0000-000000000000'
--   );
```
