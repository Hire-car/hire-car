# Stripe Payment Setup Verification Report

**Audit Date:** 2026-12-18  
**Scope:** End-to-end code & schema audit of Checkout (`POST /api/billing/checkout`), Post-checkout sync (`POST /api/billing/confirm`), Billing Portal (`POST /api/billing/portal`), Webhook Handler (`POST /api/stripe/webhook`), Reconciliation Cron (`GET /api/cron/reconcile-subscriptions`), and Admin Billing UI (`/admin/billing`).  
**Security Note:** Zero `.env` values, Stripe keys, webhook secrets, or credentials were printed or exposed. Environment variable **names** only were audited.

---

## 1. Executive Verdict — Is Stripe Payment Setup Complete?

### Codebase Verdict: **MOSTLY COMPLETE IN CODE, WITH 3 GAPS FIXED/IDENTIFIED**
- **End-to-end Stripe integration IS implemented in code**: Checkout Session creation (`src/app/api/billing/checkout/route.ts`, `src/lib/billing/stripe.ts`), idempotent webhook processing (`src/app/api/stripe/webhook/route.ts`, `src/lib/billing/webhook-helpers.ts`), post-checkout fallback confirmation (`src/app/api/billing/confirm/route.ts`, `src/lib/billing/sync-checkout-session.ts`), Stripe Customer Billing Portal (`src/app/api/billing/portal/route.ts`), and past-due/cancellation reconciliation (`src/app/api/cron/reconcile-subscriptions/route.ts`).

### Production Data Verdict for Screenshot 1 (`—` in Period Start & Period End): **THOSE 5 `active` ROWS ARE ALMOST CERTAINLY NOT REAL STRIPE-WEBHOOK SUBSCRIPTIONS**
- **Proof from Code:** Both `POST /api/stripe/webhook` (`route.ts:231, 583, 815`) and `syncCheckoutSessionForOrganization` (`sync-checkout-session.ts:112`) **fail closed** if `current_period_end` is missing from Stripe (`throw new Error("Authoritative billing period end is missing...")`).
- Therefore, **no subscription activated through the current Stripe checkout/webhook code can have `status = 'active'` with `current_period_end = NULL`!**
- The rows showing `active` with `—` for Period Start and Period End in Screenshot 1 come from one of two non-Stripe sources:
  1. **Owner/Admin manual plan assignment** (`admin_assign_branch_plan` / `admin_create_vendor_and_branch` / `mirrorOrgSubscription`), which sets `status = 'active'`, `payment_source = 'manual_offline'`, and leaves `stripe_subscription_id`, `current_period_start`, and `current_period_end` as `NULL`.
  2. **Legacy free-starter onboarding or manual DB rows** created before strict payment enforcement, where `stripe_subscription_id IS NULL` and `payment_source` defaulted to `'stripe'` via schema default (`DEFAULT 'stripe'`).
- **Why this looked misleading:** Previously `/admin/billing` displayed a plain green `active` badge for ALL of these rows without distinguishing a real Stripe-paid subscription from a manual/admin grant or unlinked local DB row. This branch fixes `/admin/billing` to display an explicit truthfulness badge (`Stripe` vs `Manual / Admin` vs `Local (no Stripe ID)`).

---

## 2. End-to-End Component Matrix

| Component | Code Path | Verified Locally? | Findings & Status |
|---|---|---|---|
| **Env Variable Wiring** | `src/lib/billing/stripe.ts`, `webhook/route.ts` | Variable names verified in `.env.local` | Consumes `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRICE_STARTER(_MONTHLY/_ANNUAL)`, `STRIPE_PRICE_GROWTH(_MONTHLY/_ANNUAL)`, `STRIPE_PRICE_PRO(_MONTHLY/_ANNUAL)`. Live production values are **UNVERIFIED** (must check Vercel Production env vars). |
| **Checkout Session Creation** | `src/app/api/billing/checkout/route.ts` | Unit tested (`27/27` in `subscription-payment-enforcement.test.ts`) | Verified: creates Stripe Checkout Session (`mode: "subscription"`, `payment_method_collection: "always"`), passes `client_reference_id = organizationId` + metadata, guards against duplicate active subscriptions and stale sessions. |
| **Webhook Signature & Idempotency** | `src/app/api/stripe/webhook/route.ts` | Unit tested (`17/17` in `billing-concurrency-and-recovery.test.ts`) | Verified: validates `stripe-signature` via `STRIPE_WEBHOOK_SECRET`, claims event atomically in `stripe_webhook_events`, rejects stale out-of-order events, prevents unauthorized secondary checkout overwrites. |
| **Period Date & Source Sync** | `webhook-helpers.ts`, `webhook/route.ts` | Unit tested + fixed in this branch | **CONFIRMED BUGS FIXED:** (1) `invoice.paid` / `invoice.payment_succeeded` updated `current_period_end` but omitted `current_period_start` — **fixed**; (2) `upsertSubscriptionRecord` did not explicitly set `payment_source: "stripe"` when a previously manual org upgraded via Stripe — **fixed**; (3) Webhook handlers did not invalidate `admin-billing` / `admin-vendors` / `admin-subscriptions` caches — **fixed**. |
| **Failed Payment (`past_due`) Handling** | `webhook/route.ts:753–786`, `reconcile-subscriptions/route.ts` | Unit tested | `invoice.payment_failed` sets `status = 'past_due'`. `AdminBillingTable` renders `past_due` with a `warning` badge. |
| **Scheduled Reconciliation Cron** | `vercel.json` vs `src/app/api/cron/reconcile-subscriptions/route.ts` | Code audited | **CONFIRMED CONFIG GAP:** `/api/cron/reconcile-subscriptions` is implemented (handles 7-day `past_due` grace expiry + failed Stripe cancellation retry queue) but is **NOT registered in `vercel.json` `crons`** (which only schedules `/api/cron/daily-blog` and `/api/cron/warm-cache`). Not modified in this branch per read-only deployment constraints; requires owner decision to add to `vercel.json` or external cron. |
| **Stripe API Version** | `src/lib/billing/stripe.ts:9` | Code audited | Uses `apiVersion: "2026-04-22.dahlia"`. `getSubscriptionPeriodFields()` reads both top-level `subscription.current_period_*` and Basil/Dahlia item-level `subscription.items.data[0].current_period_*`. |

---

## 3. UNVERIFIED — Owner Production Verification Checklist

Because we are strictly read-only against production and do not access your Stripe Dashboard or Vercel Production environment variables, please verify these 6 items yourself:

1. **Run the Read-Only SQL** in `docs/BILLING-VENDOR-MISMATCH-AUDIT.md` (Query #3) in production Supabase SQL Editor:
   - If `total_stripe_webhook_events = 0` and `subs_with_stripe_id = 0`, no real live Stripe webhook has ever landed in production yet.
   - If `failed_webhooks > 0`, inspect `SELECT id, event_type, last_error, created_at FROM public.stripe_webhook_events WHERE processing_status = 'failed' ORDER BY created_at DESC LIMIT 20;`.
2. **Stripe Dashboard → Developers → Webhooks (Live Mode):**
   - Confirm an active webhook endpoint exists at `https://www.hirecarmarketplace.com.au/api/stripe/webhook`.
   - Confirm it listens for: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`, `invoice.finalized`.
   - Check **Event Delivery Logs** for any `400 Invalid Stripe signature` or `500` errors.
3. **Vercel Production Environment Variables (Live vs Test mode):**
   - Confirm `STRIPE_SECRET_KEY` starts with `sk_live_` (not `sk_test_`) and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` starts with `pk_live_`.
   - Confirm `STRIPE_WEBHOOK_SECRET` (`whsec_...`) matches the **Live** webhook endpoint above (not a CLI or Test-mode secret).
   - Confirm all 6 Price IDs (`STRIPE_PRICE_STARTER_MONTHLY`, `STRIPE_PRICE_STARTER_ANNUAL`, `STRIPE_PRICE_GROWTH_MONTHLY`, `STRIPE_PRICE_GROWTH_ANNUAL`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_ANNUAL`) exist in **Live Mode** in Stripe (test-mode `price_...` IDs will fail checkout in live mode).
4. **Stripe Dashboard → Settings → Billing → Customer Portal:**
   - Confirm the Customer Billing Portal is activated in Live Mode (required for `POST /api/billing/portal`).
5. **Reconciliation Cron Schedule:**
   - Decide whether to add `/api/cron/reconcile-subscriptions` to `vercel.json` (note: Vercel Hobby plan limits cron frequency/count — verify quota before adding).
6. **Live $1 / Test-Card End-to-End Smoke Test:**
   - Complete one real checkout (or test-mode preview checkout) and verify that `stripe_webhook_events` records `processed`, `subscriptions` gets `stripe_subscription_id = 'sub_...'` + real `current_period_start` & `current_period_end`, and `/admin/billing` shows `[active] [Stripe]` with populated dates.
