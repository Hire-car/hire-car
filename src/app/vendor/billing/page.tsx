import { redirect } from "next/navigation";
import Link from "next/link";
import { cookies } from "next/headers";
import { syncCheckoutSessionForOrganization } from "@/lib/billing/sync-checkout-session";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { requireUser } from "@/lib/security/auth";
import {
  getVendorContext,
  fetchVendorContextFromDb,
  invalidateVendorContext,
  invalidateVendorMetrics,
} from "@/lib/data/vendor";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CheckCircle, Clock, AlertTriangle, Zap,
  ArrowRight, Building2, Package, TrendingUp, Shield,
  FileText, Download, Sparkles, Star
} from "lucide-react";
import { PortalForm, CheckoutForm } from "./_components/billing-forms";

export const metadata = {
  title: "Billing",
};

const PLANS = [
  {
    code: "starter",
    name: "Starter",
    price: { monthly: 20, annual: 216 },
    vehicles: 5,
    leadsPerMonth: 0,
    color: "border-slate-200",
    badge: null,
    features: ["5 vehicle listings", "1 branch", "Vendor profile page", "Email lead notifications", "Email support"],
  },
  {
    code: "growth",
    name: "Growth",
    price: { monthly: 49, annual: 529 },
    vehicles: 20,
    leadsPerMonth: 10,
    color: "border-amber-400",
    badge: "Most Popular",
    features: ["20 vehicle listings", "WhatsApp click button", "Phone click tracking", "Analytics dashboard", "Priority email + Phone support"],
  },
  {
    code: "pro",
    name: "Pro",
    price: { monthly: 99, annual: 1069 },
    vehicles: 50,
    leadsPerMonth: 25,
    color: "border-slate-200",
    badge: null,
    features: ["50 vehicle listings", "All Growth features", "Featured placement", "AI SEO content", "Dedicated Phone, Priority Email, Account Manager, Same-Day Response"],
  },
] as const;

function PlanLeadsHighlight({
  planCode,
  leadsPerMonth,
  asListItem = false,
}: {
  planCode: string;
  leadsPerMonth: number;
  asListItem?: boolean;
}) {
  if (leadsPerMonth <= 0) return null;

  const isPro = planCode === "pro";
  const classes = `flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm font-bold ${
    isPro
      ? "border-blue-200/80 bg-blue-50 text-blue-700"
      : "border-orange-200/80 bg-orange-50 text-orange-700"
  }`;

  const content = (
    <>
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
          isPro ? "bg-blue-100 text-blue-600" : "bg-orange-100 text-orange-600"
        }`}
      >
        {isPro ? (
          <Star className="h-3 w-3 fill-current" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
      </span>
      {leadsPerMonth} leads / month
    </>
  );

  return asListItem ? (
    <li data-testid={`billing-plan-leads-${planCode}`} className={classes}>
      {content}
    </li>
  ) : (
    <div data-testid={`billing-current-leads-${planCode}`} className={classes}>
      {content}
    </div>
  );
}

const STATUS_CONFIG = {
  active: { label: "Active", icon: CheckCircle, cls: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  trialing: { label: "Payment Required", icon: Clock, cls: "bg-amber-100 text-amber-700 border-amber-200" },
  past_due: { label: "Past Due", icon: AlertTriangle, cls: "bg-red-100 text-red-700 border-red-200" },
  canceled: { label: "Canceled", icon: AlertTriangle, cls: "bg-slate-100 text-slate-600 border-slate-200" },
  unpaid: { label: "Unpaid", icon: AlertTriangle, cls: "bg-red-100 text-red-700 border-red-200" },
  incomplete: { label: "Incomplete", icon: Clock, cls: "bg-amber-100 text-amber-700 border-amber-200" },
} as const;

export default async function VendorBillingPage(props: {
  searchParams: Promise<{
    interval?: string;
    checkout?: string;
    session_id?: string;
    synced?: string;
    plan?: string;
    branchId?: string;
  }>;
}) {
  const user = await requireUser();
  let context = await getVendorContext(user.id);
  const searchParams = await props.searchParams;
  const interval = searchParams.interval === "annual" ? "annual" : "monthly";
  let checkoutSyncError: string | null = null;

  if (context.setupError) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
        <h1 className="text-lg font-semibold text-red-800">Setup Required</h1>
        <p className="mt-2 text-red-700">{context.setupError}</p>
      </div>
    );
  }

  if (context.organizations.length === 0) {
    // Fail-safe check directly from database before redirecting to upgrade
    const directContext = await fetchVendorContextFromDb(user.id);
    if (directContext.organizations.length > 0) {
      context = directContext;
      invalidateVendorContext(user.id);
    } else {
      redirect("/vendor/upgrade");
    }
  }

  const cookieStore = await cookies();
  const selectedOrgId = cookieStore.get("vendor_org_id")?.value;
  const organization = context.organizations.find((o) => o.id === selectedOrgId) || context.organizations[0];

  if (searchParams.checkout === "success" && searchParams.synced !== "1") {
    try {
      await syncCheckoutSessionForOrganization(
        organization.id,
        searchParams.session_id,
      );
      // Invalidate metrics and context cache so dashboard and vehicles immediately reflect active plan
      invalidateVendorMetrics(organization.id, user.id);
    } catch (error) {
      checkoutSyncError =
        error instanceof Error ? error.message : "Could not activate your subscription";
      console.error("[billing] checkout sync failed:", checkoutSyncError);
    }

    // redirect() throws NEXT_REDIRECT internally — must stay outside try/catch
    if (!checkoutSyncError) {
      redirect("/vendor/dashboard?welcome=1");
    }
  }

  const supabase = createAdminClient();

  // Resolve effective subscription plan (branch override -> organization -> none)
  const [effectivePlan, { data: invoices }, { count: vehicleCount }] = await Promise.all([
    getEffectiveVendorPlan({
      organizationId: organization.id,
      branchId: searchParams.branchId,
    }),
    supabase
      .from("invoices")
      .select("*")
      .eq("organization_id", organization.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("vehicles")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organization.id),
  ]);

  const hasActivePlan = effectivePlan.plan !== null && !effectivePlan.requiresPayment;
  const hasStripeManagement = Boolean(
    effectivePlan.stripeCustomerId && effectivePlan.stripeSubscriptionId,
  );

  const usagePercent =
    effectivePlan.vehicleLimit && vehicleCount != null
      ? Math.min(Math.round((vehicleCount / effectivePlan.vehicleLimit) * 100), 100)
      : 0;

  const statusKey = (effectivePlan.status ?? "incomplete") as keyof typeof STATUS_CONFIG;
  const statusCfg = STATUS_CONFIG[statusKey] ?? STATUS_CONFIG.incomplete;
  const StatusIcon = statusCfg.icon;

  const periodEnd = effectivePlan.currentPeriodEnd
    ? new Date(effectivePlan.currentPeriodEnd).toLocaleDateString("en-AU", {
        day: "numeric", month: "long", year: "numeric",
      })
    : null;

  return (
    <div className="space-y-6">
      {searchParams.synced === "1" && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-emerald-900">Subscription Active</h3>
              <p className="text-sm text-emerald-800 mt-0.5">
                Your subscription has been activated successfully. You can now add vehicles and manage your fleet.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Link
              href="/vendor/dashboard"
              className="flex-1 sm:flex-initial text-center rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors shadow-sm"
            >
              Go to Dashboard
            </Link>
            <Link
              href="/vendor/vehicles/new"
              className="flex-1 sm:flex-initial text-center rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 transition-colors"
            >
              Add First Vehicle
            </Link>
          </div>
        </div>
      )}

      {effectivePlan.status === "past_due" && effectivePlan.stripeCustomerId && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-sm text-red-800">
            <p className="font-semibold">Payment failed</p>
            <p className="mt-1">Update your payment method to keep listing vehicles and receiving leads.</p>
            <div className="mt-3">
              <PortalForm
                organizationId={organization.id}
                stripeCustomerId={effectivePlan.stripeCustomerId}
                buttonText="Update payment method"
                buttonClassName="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
              />
            </div>
          </div>
        </div>
      )}

      {searchParams.synced === "1" && hasActivePlan && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle className="h-6 w-6 text-emerald-600 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-emerald-900">Subscription Active</h3>
              <p className="text-sm text-emerald-700">
                Your subscription has been confirmed and activated.
              </p>
            </div>
          </div>
          <Link
            href="/vendor/dashboard"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 transition-colors"
          >
            Go to Dashboard
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {!hasActivePlan && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm flex items-start gap-3">
          <Zap className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <p className="text-sm text-emerald-800">
            <span className="font-semibold">Get started:</span> choose the $20/mo Starter plan to list up to 5 vehicles,
            or select Growth or Pro for expanding fleets.
          </p>
        </div>
      )}

      {checkoutSyncError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-800">
            <p>Payment succeeded on Stripe, but we could not activate your plan automatically.</p>
            <p className="mt-1">{checkoutSyncError}</p>
          </div>
        </div>
      )}

      {/* Cancellation Warning */}
      {effectivePlan.cancelAtPeriodEnd && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 shadow-sm flex items-start gap-4">
          <AlertTriangle className="h-6 w-6 text-amber-600 shrink-0" />
          <div>
            <h3 className="text-lg font-bold text-amber-900">Subscription Canceling</h3>
            <p className="mt-1 text-sm text-amber-800">
              Your subscription has been canceled and will end on <span className="font-semibold">{periodEnd}</span>.
              You will retain access to your plan features until then.
            </p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Billing & Subscription</h1>
            <p className="mt-1 text-sm text-slate-500">
              Manage your plan and billing for <span className="font-medium text-slate-700">{organization.name}</span>
            </p>
          </div>
          {hasActivePlan && hasStripeManagement && effectivePlan.stripeCustomerId && (
            <PortalForm
              organizationId={organization.id}
              stripeCustomerId={effectivePlan.stripeCustomerId}
              buttonText="Manage / Cancel Plan"
            />
          )}
        </div>
      </div>

      {/* Current Plan Card */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Plan Status */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-start justify-between mb-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-400 mb-2">Current Plan</p>
              <div className="flex items-center gap-3">
                <h2 className="text-3xl font-black text-slate-900">
                  {hasActivePlan ? (effectivePlan.planName ?? "No Plan") : "No Active Plan"}
                </h2>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${hasActivePlan ? statusCfg.cls : "bg-amber-100 text-amber-700 border-amber-200"}`}>
                  <StatusIcon className="h-3.5 w-3.5" />
                  {hasActivePlan ? statusCfg.label : "Payment Required"}
                </span>
              </div>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100">
              <Package className="h-6 w-6 text-slate-600" />
            </div>
          </div>

          {hasActivePlan && effectivePlan.plan ? (
            <div className="space-y-5">
              {/* Vehicle Usage */}
              <div>
                <div className="flex items-center justify-between text-sm mb-2">
                  <span className="font-medium text-slate-700">Vehicle listings used</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {vehicleCount ?? 0} / {effectivePlan.vehicleLimit ?? "∞"}
                  </span>
                </div>
                <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-3 rounded-full transition-all duration-700 ${
                      usagePercent > 85 ? "bg-red-500" : usagePercent > 60 ? "bg-amber-500" : "bg-emerald-500"
                    }`}
                    style={{ width: effectivePlan.vehicleLimit ? `${usagePercent}%` : "0%" }}
                  />
                </div>
                {usagePercent > 85 && (
                  <p className="mt-2 text-xs text-red-600 font-medium">
                    ⚠️ You are near your plan limit. Consider upgrading to add more vehicles.
                  </p>
                )}
              </div>

              {/* Period end */}
              {periodEnd && (
                <div className="flex items-center gap-3 rounded-xl bg-slate-50 border border-slate-100 px-4 py-3">
                  <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                  <p className="text-sm text-slate-600">
                    Next renewal{" "}
                    <span className="font-semibold text-slate-900">{periodEnd}</span>
                  </p>
                </div>
              )}

              {hasActivePlan && hasStripeManagement && effectivePlan.stripeCustomerId && (
                <PortalForm
                  organizationId={organization.id}
                  stripeCustomerId={effectivePlan.stripeCustomerId}
                  buttonText="Cancel or change plan"
                  buttonClassName="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-800 transition-colors"
                />
              )}

              {/* Features */}
              {effectivePlan.planCode && (() => {
                const activePlanConfig = PLANS.find((p) => p.code === effectivePlan.planCode);
                if (!activePlanConfig) return null;
                return (
                  <div data-testid="billing-current-plan-includes" className="pt-4 border-t border-slate-100">
                    <p className="text-xs font-semibold uppercase tracking-widest text-slate-400 mb-3">Plan Includes</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activePlanConfig.leadsPerMonth > 0 && (
                        <div className="sm:col-span-2">
                          <PlanLeadsHighlight
                            planCode={activePlanConfig.code}
                            leadsPerMonth={activePlanConfig.leadsPerMonth}
                          />
                        </div>
                      )}
                      {activePlanConfig.features.map((feature) => (
                        <div key={feature} className="flex items-center gap-2 text-sm text-slate-600">
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs text-emerald-600">✓</span>
                          {feature}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-5">
              <div className="flex items-start gap-3">
                <Zap className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-800">No active subscription</p>
                  <p className="text-sm text-amber-700 mt-1">
                    Choose a plan below to start listing your vehicles on the marketplace.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Stats sidebar */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 mb-3">
              <Building2 className="h-5 w-5 text-blue-600" />
            </div>
            <p className="text-2xl font-black text-slate-900 tabular-nums">{vehicleCount ?? 0}</p>
            <p className="text-sm text-slate-500 mt-0.5">Total vehicles listed</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 mb-3">
              <TrendingUp className="h-5 w-5 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-slate-900">{organization.branches.length}</p>
            <p className="text-sm text-slate-500 mt-0.5">Branches</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 mb-3">
              <Shield className="h-5 w-5 text-emerald-600" />
            </div>
            <p className="text-sm font-semibold text-slate-700">Secure billing</p>
            <p className="text-xs text-slate-400 mt-0.5">Powered by Stripe. We never store card data.</p>
          </div>
        </div>
      </div>

      {/* Plan Picker */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {hasActivePlan ? "Upgrade Your Plan" : "Choose a Plan"}
            </h2>

          </div>
          <div className="flex items-center gap-3 bg-slate-100 p-1 rounded-xl">
            <Link 
              href="?interval=monthly" 
              className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${interval === "monthly" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
            >
              Monthly
            </Link>
            <Link 
              href="?interval=annual" 
              className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${interval === "annual" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
            >
              Annual (-10%)
            </Link>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {PLANS.map((p) => {
            const isCurrent = Boolean(hasActivePlan && effectivePlan.planCode === p.code);
            const isPopular = p.badge === "Most Popular";

            return (
              <div
                key={p.code}
                data-testid={`billing-plan-card-${p.code}`}
                className={`relative rounded-2xl border-2 p-6 transition-all ${
                  isCurrent
                    ? "border-slate-950 bg-slate-950 text-white"
                    : isPopular
                      ? "border-amber-400 bg-gradient-to-br from-amber-50 to-orange-50"
                      : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
                  {p.badge && !isCurrent && (
                    <span className="inline-flex items-center rounded-full bg-amber-500 px-3 py-0.5 text-xs font-bold text-white shadow-sm whitespace-nowrap">
                      {p.badge}
                    </span>
                  )}
                  {isCurrent && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-950 border-2 border-emerald-400 px-3 py-0.5 text-xs font-bold text-emerald-400 whitespace-nowrap">
                      <CheckCircle className="h-3 w-3" /> Current plan
                    </span>
                  )}
                </div>

                <div className="mb-4">
                  <h3 className={`text-lg font-bold ${isCurrent ? "text-white" : "text-slate-900"}`}>
                    {p.name}
                  </h3>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className={`text-3xl font-black ${isCurrent ? "text-white" : "text-slate-900"}`}>
                      ${interval === "annual" ? p.price.annual : p.price.monthly}
                    </span>
                    <span className={`text-sm ${isCurrent ? "text-slate-400" : "text-slate-500"}`}>/{interval === "annual" ? "year" : "month"}</span>
                  </div>
                  <p className={`text-sm mt-1 ${isCurrent ? "text-slate-300" : "text-slate-500"}`}>
                    Up to {p.vehicles} vehicles
                  </p>
                </div>

                <ul className="space-y-2 mb-6">
                  <PlanLeadsHighlight
                    planCode={p.code}
                    leadsPerMonth={p.leadsPerMonth}
                    asListItem
                  />
                  {p.features.map((f) => (
                    <li key={f} className={`flex items-center gap-2 text-sm ${isCurrent ? "text-slate-200" : "text-slate-600"}`}>
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-xs ${isCurrent ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-600"}`}>
                        ✓
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>

                {isCurrent ? (
                  <div className={`rounded-xl py-2.5 text-center text-sm font-semibold bg-white/10 text-white`}>
                    Your current plan
                  </div>
                ) : hasActivePlan && hasStripeManagement && effectivePlan.stripeCustomerId ? (
                  <PortalForm
                    organizationId={organization.id}
                    stripeCustomerId={effectivePlan.stripeCustomerId}
                    className="w-full"
                    buttonClassName={`w-full rounded-xl py-2.5 text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                      isPopular
                        ? "bg-amber-500 text-white hover:bg-amber-600 shadow-sm"
                        : "bg-slate-950 text-white hover:bg-slate-800"
                    }`}
                    buttonText={`Switch to ${p.name}`}
                  />
                ) : (
                  <CheckoutForm
                    plan={p.code}
                    interval={interval}
                    organizationId={organization.id}
                    isPopular={isPopular}
                    buttonText={`Start ${p.name}`}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Enterprise callout */}
        <div className="mt-5 rounded-2xl bg-gradient-to-r from-slate-900 to-slate-800 p-5 flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-white">Business & Enterprise</p>
            <p className="text-sm text-slate-400 mt-0.5">300+ vehicles, API access, dedicated account manager, custom contracts.</p>
          </div>
          <Link
            href="/contact"
            className="shrink-0 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100 transition-colors"
          >
            Contact Sales <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Security note */}
        <p className="mt-4 text-center text-xs text-slate-400">
          🔒 Payments processed securely by Stripe · Cancel anytime · No setup fees
        </p>
      </div>
      {/* Invoices Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6">
          <h2 className="text-lg font-bold text-slate-900">Billing History</h2>
          <p className="text-sm text-slate-500 mt-0.5">View and download your past invoices</p>
        </div>

        {invoices && invoices.length > 0 ? (
          <div className="divide-y divide-slate-100">
            {invoices.map((invoice) => (
              <div key={invoice.id} className="flex items-center justify-between py-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50">
                    <FileText className="h-5 w-5 text-slate-400" />
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">
                      ${(invoice.amount_paid / 100).toFixed(2)} {invoice.currency.toUpperCase()}
                    </p>
                    <p className="text-sm text-slate-500">
                      {new Date(invoice.created_at).toLocaleDateString("en-AU", {
                        day: "numeric", month: "long", year: "numeric",
                      })}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    invoice.status === "paid" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-700"
                  }`}>
                    {invoice.status.toUpperCase()}
                  </span>
                  {invoice.hosted_invoice_url && (
                    <a
                      href={invoice.hosted_invoice_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center">
            <p className="text-sm text-slate-500">No invoices found.</p>
          </div>
        )}
      </div>
    </div>
  );
}
