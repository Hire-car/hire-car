import { createAdminClient } from "@/lib/supabase/admin";
import {
  getEffectiveSubscriptionStatusLabel,
  isOrgSubscriptionBlockingBranchOverride,
  isSubscriptionRowCurrentlyActive,
} from "@/lib/billing/subscription-visibility";

export type EffectivePlanSource = "branch" | "organization" | "none";

export interface EffectivePlanDetails {
  code: string;
  name: string;
  vehicleLimit: number | null;
}

export interface EffectiveVendorPlan {
  plan: EffectivePlanDetails | null;
  planCode: string | null;
  planName: string | null;
  vehicleLimit: number | null;
  status: string | null;
  source: EffectivePlanSource;
  requiresPayment: boolean;
  paymentSource: "manual_offline" | "stripe" | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  billingInterval: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

type RawPlanRow = {
  code: string;
  name: string;
  vehicle_limit: number | null;
};

type RawBranchSubRow = {
  plan_code?: string | null;
  status?: string | null;
  payment_source?: string | null;
};

type RawOrgSubRow = {
  plan_code?: string | null;
  status?: string | null;
  payment_source?: string | null;
  stripe_subscription_id?: string | null;
  stripe_customer_id?: string | null;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean | null;
  billing_interval?: string | null;
};

function isMissingSchemaError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(
      error.message?.includes("does not exist") ||
        error.message?.includes("Could not find"),
    )
  );
}

function formatFallbackPlanName(planCode: string): string {
  const clean = planCode.trim();
  if (!clean) return "Plan";
  return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

async function resolvePlanDetails(
  supabase: ReturnType<typeof createAdminClient>,
  planCode: string,
): Promise<EffectivePlanDetails> {
  try {
    const query = supabase
      .from("plans")
      .select("code, name, vehicle_limit")
      .eq("code", planCode);

    const res =
      typeof query.maybeSingle === "function"
        ? await query.maybeSingle()
        : await query.single();

    const row = res?.data as RawPlanRow | null;
    if (row) {
      return {
        code: row.code ?? planCode,
        name: row.name ?? formatFallbackPlanName(planCode),
        vehicleLimit: row.vehicle_limit ?? null,
      };
    }
  } catch {
    // Fallback below if plans lookup unavailable in a minimal mock
  }

  return {
    code: planCode,
    name: formatFallbackPlanName(planCode),
    vehicleLimit: null,
  };
}

async function queryOrgSubscription(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
): Promise<RawOrgSubRow | null> {
  try {
    const withPaymentSource = await supabase
      .from("subscriptions")
      .select(
        "plan_code, status, payment_source, stripe_subscription_id, stripe_customer_id, current_period_end, cancel_at_period_end, billing_interval",
      )
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (!withPaymentSource.error) {
      return (withPaymentSource.data as RawOrgSubRow | null) ?? null;
    }

    if (!isMissingSchemaError(withPaymentSource.error)) {
      throw new Error(
        `Failed to get subscription: ${withPaymentSource.error.message}`,
      );
    }

    // Legacy fallback when subscriptions.payment_source column is not yet present
    const legacy = await supabase
      .from("subscriptions")
      .select(
        "plan_code, status, stripe_subscription_id, stripe_customer_id, current_period_end, cancel_at_period_end, billing_interval",
      )
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (legacy.error && !isMissingSchemaError(legacy.error)) {
      throw new Error(`Failed to get subscription: ${legacy.error.message}`);
    }

    if (!legacy.error) {
      return (legacy.data as RawOrgSubRow | null) ?? null;
    }

    const minimal = await supabase
      .from("subscriptions")
      .select("plan_code, status, stripe_subscription_id, current_period_end")
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (minimal.error) {
      if (isMissingSchemaError(minimal.error)) return null;
      throw new Error(`Failed to get subscription: ${minimal.error.message}`);
    }

    return (minimal.data as RawOrgSubRow | null) ?? null;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Failed to get subscription:")) {
      throw err;
    }
    return null;
  }
}

async function queryBranchSubscriptionByBranchId(
  supabase: ReturnType<typeof createAdminClient>,
  branchId: string,
): Promise<RawBranchSubRow | null> {
  try {
    const res = await supabase
      .from("branch_subscriptions")
      .select("plan_code, status, payment_source")
      .eq("branch_id", branchId)
      .eq("status", "active")
      .maybeSingle();

    if (!res.error) {
      return (res.data as RawBranchSubRow | null) ?? null;
    }

    if (isMissingSchemaError(res.error)) {
      const retry = await supabase
        .from("branch_subscriptions")
        .select("plan_code, status")
        .eq("branch_id", branchId)
        .eq("status", "active")
        .maybeSingle();
      if (!retry.error) {
        return (retry.data as RawBranchSubRow | null) ?? null;
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function queryBranchSubscriptionByOrgId(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
): Promise<RawBranchSubRow | null> {
  try {
    const query = supabase
      .from("branch_subscriptions")
      .select("plan_code, status, payment_source")
      .eq("organization_id", organizationId)
      .eq("status", "active");

    const res =
      typeof query.order === "function"
        ? await query.order("updated_at", { ascending: false }).limit(1).maybeSingle()
        : await query.maybeSingle();

    if (!res.error) {
      return (res.data as RawBranchSubRow | null) ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

function isOrgRowAuthorized(orgSub: RawOrgSubRow | null): boolean {
  if (!orgSub || !orgSub.plan_code) return false;
  return isSubscriptionRowCurrentlyActive(orgSub);
}

/**
 * Single source of truth for resolving an organization/branch subscription plan:
 *   1. Stripe Single Source of Truth: if `public.subscriptions` has a canceled, past_due,
 *      unpaid, incomplete, unlinked, or expired row, it ALWAYS fails closed (`requiresPayment: true`)
 *      and `public.branch_subscriptions` MUST NEVER override it.
 *   2. If `branchId` is provided and `public.branch_subscriptions` has an `active` row
 *      (and no blocking org subscription exists) -> branch plan wins.
 *   3. Else if `public.subscriptions` has an `active` unexpired authorized row -> organization plan.
 *   4. Else if no `branchId` and no org row exists, and `public.branch_subscriptions` has an
 *      `active` manual_offline row -> branch plan.
 *   5. Else -> `{ plan: null, requiresPayment: true, source: 'none' }`.
 */
export async function getEffectiveVendorPlan({
  organizationId,
  branchId,
  supabase: providedClient,
}: {
  organizationId: string;
  branchId?: string | null;
  supabase?: ReturnType<typeof createAdminClient>;
}): Promise<EffectiveVendorPlan> {
  const supabase = providedClient ?? createAdminClient();

  const [branchSub, orgSub] = await Promise.all([
    branchId ? queryBranchSubscriptionByBranchId(supabase, branchId) : Promise.resolve(null),
    queryOrgSubscription(supabase, organizationId),
  ]);

  // Policy 2: Stripe / Org Subscription Single Source of Truth.
  // A canceled, past_due, unpaid, incomplete, unlinked, or expired org subscription
  // MUST fail closed immediately and can NEVER be overridden by branch_subscriptions.
  // When current_period_end is NULL on manual_offline, it remains active indefinitely.
  if (orgSub && isOrgSubscriptionBlockingBranchOverride(orgSub)) {
    return {
      plan: null,
      planCode: null,
      planName: null,
      vehicleLimit: null,
      status: getEffectiveSubscriptionStatusLabel(orgSub),
      source: "none",
      requiresPayment: true,
      paymentSource: null,
      currentPeriodEnd: orgSub.current_period_end ?? null,
      cancelAtPeriodEnd: Boolean(orgSub.cancel_at_period_end),
      billingInterval: orgSub.billing_interval ?? null,
      stripeCustomerId: orgSub.stripe_customer_id ?? null,
      stripeSubscriptionId: orgSub.stripe_subscription_id ?? null,
    };
  }

  if (branchSub && branchSub.status === "active" && branchSub.plan_code) {
    const branchIsStripe = branchSub.payment_source === "stripe";
    // Stripe-backed branch_subscriptions rows are only honored when backed by an active unexpired org Stripe sub
    if (!branchIsStripe || isOrgRowAuthorized(orgSub)) {
      const plan = await resolvePlanDetails(supabase, branchSub.plan_code);
      return {
        plan,
        planCode: plan.code,
        planName: plan.name,
        vehicleLimit: plan.vehicleLimit,
        status: "active",
        source: "branch",
        requiresPayment: false,
        paymentSource: branchIsStripe ? "stripe" : "manual_offline",
        currentPeriodEnd: orgSub?.current_period_end ?? null,
        cancelAtPeriodEnd: Boolean(orgSub?.cancel_at_period_end),
        billingInterval: orgSub?.billing_interval ?? null,
        stripeCustomerId: orgSub?.stripe_customer_id ?? null,
        stripeSubscriptionId: orgSub?.stripe_subscription_id ?? null,
      };
    }
  }

  if (orgSub && isOrgRowAuthorized(orgSub) && orgSub.plan_code) {
    const plan = await resolvePlanDetails(supabase, orgSub.plan_code);
    return {
      plan,
      planCode: plan.code,
      planName: plan.name,
      vehicleLimit: plan.vehicleLimit,
      status: "active",
      source: "organization",
      requiresPayment: false,
      paymentSource:
        orgSub.payment_source === "manual_offline" || !orgSub.stripe_subscription_id
          ? "manual_offline"
          : "stripe",
      currentPeriodEnd: orgSub.current_period_end ?? null,
      cancelAtPeriodEnd: Boolean(orgSub.cancel_at_period_end),
      billingInterval: orgSub.billing_interval ?? null,
      stripeCustomerId: orgSub.stripe_customer_id ?? null,
      stripeSubscriptionId: orgSub.stripe_subscription_id ?? null,
    };
  }

  // Fallback for org-level callers (no branchId passed and no blocking org row) when plan only exists on manual_offline branch_subscriptions
  if (!branchId && !orgSub) {
    const orgBranchSub = await queryBranchSubscriptionByOrgId(supabase, organizationId);
    if (
      orgBranchSub &&
      orgBranchSub.status === "active" &&
      orgBranchSub.plan_code &&
      orgBranchSub.payment_source !== "stripe"
    ) {
      const plan = await resolvePlanDetails(supabase, orgBranchSub.plan_code);
      return {
        plan,
        planCode: plan.code,
        planName: plan.name,
        vehicleLimit: plan.vehicleLimit,
        status: "active",
        source: "branch",
        requiresPayment: false,
        paymentSource: "manual_offline",
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        billingInterval: null,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
      };
    }
  }

  return {
    plan: null,
    planCode: null,
    planName: null,
    vehicleLimit: null,
    status: orgSub ? getEffectiveSubscriptionStatusLabel(orgSub) : null,
    source: "none",
    requiresPayment: true,
    paymentSource: null,
    currentPeriodEnd: orgSub?.current_period_end ?? null,
    cancelAtPeriodEnd: Boolean(orgSub?.cancel_at_period_end),
    billingInterval: orgSub?.billing_interval ?? null,
    stripeCustomerId: orgSub?.stripe_customer_id ?? null,
    stripeSubscriptionId: orgSub?.stripe_subscription_id ?? null,
  };
}
