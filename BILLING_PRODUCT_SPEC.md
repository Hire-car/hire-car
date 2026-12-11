# Billing & Product Specification

## 1. Available Plans
- **Starter**: $20/mo (or $216/year). Limits: 5 vehicles. Basic profile + inquiry leads.
- **Growth**: $49/mo (or $529/year). Limits: 20 vehicles. WhatsApp, phone tracking, analytics, GPS badge.
- **Pro**: $99/mo (or $1,069/year). Limits: 50 vehicles. Everything in Growth + featured placement, AI SEO, priority support.
- **Business/Enterprise**: Custom sales-led tiers.

## 2. Billing Intervals
- **Monthly**: Standard tier pricing. Starter: $20/mo, Growth: $49/mo, Pro: $99/mo.
- **Annual**: 10% discount for paying upfront for 12 months. Starter: $216/year, Growth: $529/year, Pro: $1,069/year.
  
## 3. Upgrades & Downgrades
- **Upgrades**: Processed immediately. Users pay a prorated amount for the remainder of the billing cycle. Premium access granted as soon as Stripe confirms the payment (`customer.subscription.updated` / `checkout.session.completed`).
- **Downgrades**: Scheduled for the end of the current billing cycle. Access remains at the higher tier until the new cycle starts to prevent accidental feature loss.

## 4. Cancellation Behavior
- **Policy**: Cancel at period end.
- **Access**: The user retains full access to their plan features until the exact date their current paid period expires.
- **Reactivation**: Users can resume their subscription via the Customer Portal before the period fully ends without losing data.

## 5. Failed Payments
- **Behavior**: If an invoice fails, the subscription state changes to `past_due`. 
- **Access**: Soft lock. The user is prompted to update their payment method in the Billing Dashboard. Paid features may be temporarily restricted or put into a grace period based on business logic. Once paid, access is fully restored.

## 6. Invoices
- **Access**: All invoices are retrievable from the `/vendor/billing` dashboard.
- **Downloads**: Users can click to view or download a Stripe-hosted PDF of any finalized invoice.
- **Transparency**: Every successful charge generates a corresponding invoice visible to organization members.

## 7. Edge Cases & Support
- **Duplicate Signups**: Handled by passing `stripe_customer_id` strictly.
- **Webhook Delays**: The UI will poll or prompt the user to wait briefly after checkout.
- **Admin Tools**: Support can look up the `stripe_customer_id` via Supabase to assist with refunds or stuck states directly in the Stripe Dashboard.

## 8. Effective Plan Resolution & Branch vs. Organization Source of Truth
Because plans can exist both at the **organization** level (`public.subscriptions`, populated via Stripe webhooks or admin mirroring) and at the **branch** level (`public.branch_subscriptions`, populated via owner-only manual assignment), all vendor-facing UI (`/vendor/billing`) and server-side entitlement/feature checks (`getVehicleLimitInfo`, `getOrganizationPlanCode`, `organizationHasFeature`, `requirePlanFeature`, and direct-contact gating on `/cars/[slug]`) MUST resolve plans through the single canonical helper `getEffectiveVendorPlan({ organizationId, branchId? })` in [src/lib/billing/get-effective-plan.ts](file:///c:/Users/yadav/Downloads/hire-car/src/lib/billing/get-effective-plan.ts).

### Resolution Order
1. **Branch Override (`source = 'branch'`)**: If `branchId` is provided and `public.branch_subscriptions` has an `active` row for that branch, that branch's plan wins immediately.
2. **Organization Subscription (`source = 'organization'`)**: Otherwise, if `public.subscriptions` has an authorized `active` row (either a non-expired Stripe subscription with `stripe_subscription_id`, or an admin-granted row with `payment_source = 'manual_offline'`) for `organizationId`, that organization plan applies cleanly—including newly created branches that do not yet have their own `branch_subscriptions` row.
3. **Org-Wide Branch Fallback**: If no `branchId` was specified and `public.subscriptions` has no active row, any `active` row in `public.branch_subscriptions` for `organizationId` is used (`source = 'branch'`).
4. **No Active Plan (`source = 'none'`, `requiresPayment = true`)**: Otherwise `plan` is `null` and the `"Payment Required"` badge + vehicle/feature blocks apply. Whenever `plan !== null`, `"Payment Required"` MUST stay hidden.

### Admin Dual-Write & Stripe Preservation Rule
- Manual plan assignments from `/admin/subscriptions` (`assignBranchPlanAction` and `createVendorAndBranchAction`) atomically upsert `public.branch_subscriptions` (`payment_source = 'manual_offline'`, `status = 'active'`) **and** mirror the assignment to `public.subscriptions` (`status = 'active'`, `payment_source = 'manual_offline'`), writing audit rows to `public.admin_action_logs` for both `branch` and `organization`.
- **Stripe Protection**: If `public.subscriptions` holds a live Stripe-managed subscription (`stripe_subscription_id IS NOT NULL` and `payment_source = 'stripe'`), manual branch overrides update only `public.branch_subscriptions` and leave the Stripe-managed `public.subscriptions` row untouched.
