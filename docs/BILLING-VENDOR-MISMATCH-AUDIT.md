# Admin Billing vs Vendor Moderation — Name Mismatch & Consistency Audit

**Branch:** `fix/admin-billing-vendor-consistency`  
**Audit Date:** 2026-12-18  
**Affected Pages:** `/admin/billing` · `/admin/vendors?status=approved` · `/admin/subscriptions`  
**Production Access:** Read-only code audit only (zero production DB writes or queries). Local reproduction verified against local Docker Postgres (`supabase_db_Carhire`).

---

## 1. Executive Answer to Owner's Question

> **"Is this a bug? Why does Billing show vendor names that Vendor Moderation does not?"**

1. **Both pages query the exact same column (`public.organizations.name`).** There is **no** alternate display-name field, Stripe customer-name override, or owner-name substitution. Moreover, `public.subscriptions.organization_id` enforces `NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE`, so **orphaned subscription rows cannot exist in PostgreSQL**. Every vendor visible on `/admin/billing` exists in `public.organizations` with that exact `name` (barring a 60-second stale cache window after a vendor renames their business).
2. **Why `"Karthik Tours and Transport Pty ltd"` and `"Aplus Car Hire"` were visible in `/admin/billing` (Screenshot 1) but NOT on `/admin/vendors?status=approved` Page 1 (Screenshot 2):**
   - **Cause A — Status Filter Difference (`EXPECTED BEHAVIOUR`, with a `CONFIRMED UX BUG` in Billing):** `/admin/billing` queries all `public.subscriptions` rows (limit 200) across **all** organization statuses (`pending`, `approved`, `suspended`, `rejected`) and previously neither selected nor displayed `organizations.status`. `/admin/vendors?status=approved` filters strictly to `.eq("status", "approved")`. Any vendor that is `suspended` (8 in Screenshot 2), `pending`, or `rejected` appears in `/admin/billing` with no visual clue that it sits on another Vendors tab.
   - **Cause B — Pagination & Page-1 Search Blindness (`EXPECTED BEHAVIOUR` + `CONFIRMED UX GAP`):** Screenshot 2 shows **`Approved (33)`**, while `src/app/admin/vendors/page.tsx` fetches only **`pageSize = 20`** rows ordered by `created_at DESC` (`.range(0, 19)`). Rows 21–33 live on `?status=approved&page=2`, and the client-side search input in `AdminVendorsTable` only filters the 20 rows currently loaded on Page 1.
   - **Cause C — Independent 60-Second Caches Without Cross-Invalidation (`CONFIRMED BUG`):**
     - Renaming an organization in `src/app/vendor/settings/actions.ts` (`updateOrganizationProfile`) did **not** invalidate `admin-billing`, `admin-vendors`, or `admin-subscriptions`.
     - Moderating a vendor in `src/app/admin/actions.ts` (`moderateVendor`) invalidated `admin-vendors` and `admin-subscriptions`, but **omitted** `admin-billing` and `subscriptions`.
     - Stripe webhooks (`upsertSubscriptionRecord`, `approveOrganizationIfEligible`, `invoice.*`, `customer.subscription.*`) did **not** invalidate `admin-billing`, `admin-vendors`, or `admin-subscriptions`.
3. **Why `/admin/subscriptions` can show a third view (`EXPECTED BEHAVIOUR` / Architecture Note):**
   - `/admin/billing` reads only org-level `public.subscriptions` (Stripe + mirrored manual plans).
   - `/admin/subscriptions` reads all `organizations` + `branches` + `subscriptions` + `branch_subscriptions` (so an org like `Adelaide Executive Fleet` with only a `branch_subscriptions` row appears in `/admin/subscriptions` and `/admin/vendors`, but not in `/admin/billing`).

---

## 2. Local Docker Database Name-by-Name Diff Table (Reproduced 2026-12-18)

Actual query executed against local Docker Postgres (`supabase_db_Carhire`) after seeding local-only QA fixtures mirroring the owner's production screenshots:

| Vendor (`organizations.name`) | In `/admin/billing`? | Billing Plan / Status / Source | Period Start → End | In `/admin/vendors` Tab | Classification |
|---|---|---|---|---|---|
| `Veloora Hire Car` | Yes | `pro` / `active` / `Stripe` (`sub_test_veloora_qa`) | `01/12/2026` → `01/01/2027` | `Approved` | **Match** — Real Stripe-backed subscription on approved vendor |
| `Karthik Tours and Transport Pty ltd` | Yes | `starter` / `active` / `Manual / Admin` (`stripe_subscription_id = NULL`) | `—` → `—` | `Suspended` | **(a) Different status tab** — Expected filter split; previously unlabeled in Billing (now shows clickable `Suspended` chip + `Manual / Admin` pill) |
| `Aplus Car Hire` | Yes | `starter` / `active` / `Local (no Stripe ID)` (`stripe_subscription_id = NULL`) | `—` → `—` | `Pending` | **(a) Different status tab + Unlinked local row** — Now shows clickable `Pending` chip + `Local (no Stripe ID)` warning pill |
| `Sydney Prestige Cars` | Yes | `pro` / `active` / `Manual / Admin` (`stripe_subscription_id = NULL`) | `—` → `—` | `Approved` | **Match** — Local/manual org subscription (no Stripe ID) |
| `Melbourne Drive Co` | Yes | `pro` / `active` / `Manual / Admin` (`stripe_subscription_id = NULL`) | `—` → `—` | `Approved` | **Match** — Local/manual org subscription (no Stripe ID) |
| `Perth Luxury Fleet` | Yes | `pro` / `active` / `Manual / Admin` (`stripe_subscription_id = NULL`) | `—` → `—` | `Approved` | **Match** — Local/manual org subscription (no Stripe ID) |
| `Adelaide Executive Fleet` | No (`subscriptions` empty) | Has active `growth` in `branch_subscriptions` only | N/A | `Approved` | **Branch-only plan** — Visible in `/admin/vendors` & `/admin/subscriptions`, absent from org-level `/admin/billing` |
| `Brisbane Coastal Rentals` | No | No subscription row | N/A | `Approved` | **Expected** — Unsubscribed vendor |

---

## 3. Read-Only Diagnostic SQL for Production (Run Safely in Supabase SQL Editor)

> **READ-ONLY (`SELECT` ONLY).** Run this in your production Supabase SQL Editor to confirm the exact status, page rank, and Stripe linkage of `"Karthik Tours and Transport Pty ltd"`, `"Aplus Car Hire"`, `"Veloora Hire Car"`, `"Odisha car"`, `"Bikash"`, and every other subscription row:

```sql
-- 1. Name-by-name comparison: every Billing row vs its exact Organization status & page rank in /admin/vendors
WITH ranked_orgs AS (
  SELECT
    o.id,
    o.name,
    o.abn,
    o.status AS org_status,
    o.created_at,
    ROW_NUMBER() OVER (PARTITION BY o.status ORDER BY o.created_at DESC) AS tab_row_num,
    CEIL(ROW_NUMBER() OVER (PARTITION BY o.status ORDER BY o.created_at DESC)::numeric / 20) AS vendors_page_num
  FROM public.organizations o
)
SELECT
  r.name AS vendor_name,
  r.org_status,
  r.tab_row_num,
  r.vendors_page_num,
  s.plan_code,
  s.status AS sub_status,
  s.payment_source,
  (s.stripe_subscription_id IS NOT NULL AND s.stripe_subscription_id LIKE 'sub_%') AS is_real_stripe_sub,
  s.stripe_customer_id IS NOT NULL AS has_stripe_customer,
  s.current_period_start,
  s.current_period_end,
  s.created_at AS sub_created_at
FROM public.subscriptions s
LEFT JOIN ranked_orgs r ON r.id = s.organization_id
ORDER BY s.created_at DESC;

-- 2. Check specifically for the 5 vendors from Screenshot 1 across ALL statuses
SELECT
  o.id,
  o.name,
  o.status AS org_status,
  o.abn,
  o.created_at,
  s.plan_code,
  s.status AS sub_status,
  s.payment_source,
  s.stripe_subscription_id,
  s.current_period_start,
  s.current_period_end
FROM public.organizations o
LEFT JOIN public.subscriptions s ON s.organization_id = o.id
WHERE o.name ILIKE '%Karthik%'
   OR o.name ILIKE '%Aplus%'
   OR o.name ILIKE '%Veloora%'
   OR o.name ILIKE '%Odisha%'
   OR o.name ILIKE '%Bikash%'
ORDER BY o.created_at DESC;

-- 3. Check whether ANY Stripe webhook events or invoices have ever been recorded in production
SELECT
  (SELECT COUNT(*) FROM public.stripe_webhook_events) AS total_stripe_webhook_events,
  (SELECT COUNT(*) FROM public.stripe_webhook_events WHERE processing_status = 'processed') AS processed_webhooks,
  (SELECT COUNT(*) FROM public.stripe_webhook_events WHERE processing_status = 'failed') AS failed_webhooks,
  (SELECT COUNT(*) FROM public.invoices) AS total_stripe_invoices,
  (SELECT COUNT(*) FROM public.subscriptions WHERE stripe_subscription_id IS NOT NULL) AS subs_with_stripe_id,
  (SELECT COUNT(*) FROM public.subscriptions WHERE stripe_subscription_id IS NULL) AS subs_without_stripe_id;
```
