/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { MetricCard } from "@/components/metric-card";
import { requireUser } from "@/lib/security/auth";
import {
  getVendorContext,
  getDashboardMetrics,
  fetchVendorContextFromDb,
  invalidateVendorContext,
} from "@/lib/data/vendor";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { getBranchLimit } from "@/lib/plan-features";
import {
  Car, BarChart3, MessageSquare, TrendingUp,
  GitBranch, CreditCard, ArrowRight, Bell,
  CheckCircle, Clock, XCircle, Zap, AlertTriangle
} from "lucide-react";

export const metadata = {
  title: "Dashboard",
};

async function DashboardContent({
  organization,
  userId,
  welcome,
}: {
  organization: any;
  userId: string;
  welcome?: boolean;
}) {
  const [metrics, effectivePlan] = await Promise.all([
    getDashboardMetrics(organization.id, userId),
    getEffectiveVendorPlan({ organizationId: organization.id }),
  ]);

  const isApproved = organization.status === "approved";
  const hasActiveSubscription = metrics.planCode !== null && !effectivePlan.requiresPayment;
  const isExpiredOrInactive =
    !hasActiveSubscription &&
    (Boolean(effectivePlan.status && effectivePlan.status !== "active") || metrics.vehicleCount > 0);
  const isVehicleLimitReached =
    !hasActiveSubscription ||
    (metrics.planLimit !== null && metrics.vehicleCount >= metrics.planLimit);
  const branchLimit = getBranchLimit(metrics.planCode);
  const isBranchLimitReached =
    !hasActiveSubscription ||
    (branchLimit !== null && metrics.branchCount >= branchLimit);

  const addVehicleDisabledReason = !hasActiveSubscription
    ? "Your subscription has expired. Renew your plan to add vehicles."
    : isVehicleLimitReached
      ? `Vehicle limit reached (${metrics.vehicleCount}/${metrics.planLimit}). Upgrade your plan to add more.`
      : undefined;

  const quickActions: Array<{
    label: string;
    href: string;
    icon: typeof Car;
    color: string;
    badge?: number;
    disabled?: boolean;
    disabledTitle?: string;
  }> = [
    {
      label: "Add Vehicle",
      href: "/vendor/vehicles",
      icon: Car,
      color: "text-amber-600 bg-amber-50 hover:bg-amber-100",
      disabled: isVehicleLimitReached,
      disabledTitle: addVehicleDisabledReason,
    },
    { label: "View Leads", href: "/vendor/leads", icon: MessageSquare, color: "text-blue-600 bg-blue-50 hover:bg-blue-100", badge: metrics.newLeads > 0 ? metrics.newLeads : undefined },
    {
      label: "Manage Branches",
      href: "/vendor/branches",
      icon: GitBranch,
      color: "text-emerald-600 bg-emerald-50 hover:bg-emerald-100",
      disabledTitle: isBranchLimitReached
        ? !hasActiveSubscription
          ? "Your subscription has expired. Renew to add branches."
          : `Branch limit reached (${metrics.branchCount}/${branchLimit}).`
        : undefined,
    },
    { label: "Analytics", href: "/vendor/analytics", icon: BarChart3, color: "text-purple-600 bg-purple-50 hover:bg-purple-100" },
    { label: "Billing", href: "/vendor/billing", icon: CreditCard, color: "text-slate-600 bg-slate-50 hover:bg-slate-100" },
  ];

  return (
    <div className="space-y-6">
      {/* Welcome Banner after checkout */}
      {welcome && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm flex items-start gap-4">
          <CheckCircle className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-base font-bold text-emerald-900">Welcome to Hire Car Marketplace!</h3>
            <p className="mt-1 text-sm text-emerald-700">
              Your subscription is active. You can now add vehicles, manage your branches, and start receiving direct inquiries.
            </p>
          </div>
        </div>
      )}

      {/* Subscription Expired / Hidden Listings Alert Banner */}
      {isExpiredOrInactive && (
        <div
          role="alert"
          data-testid="vendor-subscription-expired-banner"
          className="rounded-2xl border border-red-200 bg-red-50 p-6 shadow-sm flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3.5">
            <AlertTriangle className="h-6 w-6 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-bold text-red-900">
                Your subscription has expired. Your listings are currently hidden. Renew to reactivate.
              </h3>
              <p className="mt-1 text-sm text-red-700">
                All of your vehicles and photographs are safely preserved and will automatically become visible again once your subscription is renewed.
              </p>
            </div>
          </div>
          <Link
            href="/vendor/billing"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700 transition-colors"
          >
            <Zap className="h-4 w-4" fill="currentColor" />
            Renew Plan
          </Link>
        </div>
      )}

      {/* High-Converting Upsell Banner for brand-new unsubscribed vendors */}
      {!hasActiveSubscription && !isExpiredOrInactive && (
        <div className="relative overflow-hidden rounded-2xl bg-slate-950 p-8 shadow-xl border border-white/5">
          {/* Subtle orange accent line */}
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary via-orange-400 to-transparent" />
          <div className="relative z-10 flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl text-white">
              <p className="text-[11px] font-black uppercase tracking-widest text-primary mb-2">Fleet owners</p>
              <h2 className="text-2xl font-black tracking-tight sm:text-3xl text-white">Ready to start receiving leads?</h2>
              <p className="mt-2 text-slate-400 font-medium text-base">
                Start your subscription today to list your fleet and get connected with verified customers across Australia.
              </p>
            </div>
            <Link
              href="/vendor/billing"
              className="group inline-flex shrink-0 items-center gap-2 rounded-xl bg-primary px-7 py-3.5 text-sm font-bold text-white shadow-lg transition-all hover:bg-orange-500 active:scale-[0.98]"
            >
              <Zap className="h-4 w-4 transition-transform group-hover:scale-110" fill="currentColor" />
              Select Plan
            </Link>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-2xl font-bold text-slate-900">{organization.name}</h1>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                isApproved
                  ? "bg-emerald-100 text-emerald-700"
                  : organization.status === "pending"
                    ? "bg-amber-100 text-amber-700"
                    : "bg-red-100 text-red-700"
              }`}>
                {isApproved ? <CheckCircle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                {organization.status === "approved" ? "Approved" : organization.status === "pending" ? "Pending" : organization.status}
              </span>
            </div>
            <p className="text-sm text-slate-500">
              Manage your fleet, track leads, and grow your rental business.
            </p>
          </div>
        </div>

        {!isApproved && (
          <div className="mt-4 flex items-start gap-3 rounded-xl bg-amber-50 border border-amber-200 p-4">
            <Bell className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
            <p className="text-sm text-amber-800">
              Your organization is pending admin approval. You will be able to list vehicles once approved.
            </p>
          </div>
        )}
      </div>

      {/* Metrics Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Active Listings"
          value={String(hasActiveSubscription ? metrics.activeListings : 0)}
          helper={
            !hasActiveSubscription
              ? "Hidden — renew subscription to reactivate"
              : metrics.pendingListings > 0
                ? `${metrics.pendingListings} pending approval`
                : "Live & searchable"
          }
          icon="car"
          accent={hasActiveSubscription ? "emerald" : "amber"}
        />
        <Link href="/vendor/leads" className="block group">
          <div className={`h-full transition-all rounded-2xl ${metrics.newLeads > 0 ? "ring-2 ring-blue-500/50" : ""}`}>
            <MetricCard
              label="New Leads"
              value={String(metrics.newLeads)}
              helper={metrics.newLeads > 0 ? "Awaiting your response" : "No new enquiries"}
              icon="leads"
              accent="blue"
            />
          </div>
        </Link>
        <MetricCard
          label="Listing Views"
          value={String(metrics.totalViews)}
          helper="All-time vehicle page views"
          icon="eye"
          accent="amber"
        />
        <MetricCard
          label="Contact Clicks"
          value={String(metrics.clickStats.total)}
          helper="Phone & WhatsApp (30d)"
          icon="phone"
          accent="green"
        />
      </div>

      {/* Quick Actions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4">Quick Actions</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {quickActions.map(({ label, href, icon: Icon, color, badge, disabled, disabledTitle }) =>
            disabled ? (
              <button
                key={label}
                type="button"
                disabled
                title={disabledTitle}
                data-testid={`quick-action-disabled-${label.toLowerCase().replace(/\s+/g, "-")}`}
                className="relative flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm font-semibold text-slate-400 cursor-not-allowed opacity-70"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-xs text-center leading-tight">{label}</span>
              </button>
            ) : (
              <Link
                key={label}
                href={href}
                title={disabledTitle}
                className="relative flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-4 text-sm font-semibold text-slate-600 transition-all hover:border-primary/30 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98]"
              >
                {badge !== undefined && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white">
                    {badge}
                  </span>
                )}
                <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-xs text-center leading-tight">{label}</span>
              </Link>
            ),
          )}
        </div>
      </div>

      {/* Bottom Row */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Fleet Overview */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-base font-semibold text-slate-900">Fleet Overview</h2>
            <Link href="/vendor/vehicles" className="text-xs font-medium text-amber-600 hover:text-amber-700 flex items-center gap-1">
              Manage <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-4">
            {[
              { label: "Active Listings", value: metrics.activeListings, color: "bg-emerald-500", textColor: "text-emerald-700" },
              { label: "Pending Approval", value: metrics.pendingListings, color: "bg-amber-400", textColor: "text-amber-700" },
              { label: "Total Vehicles", value: metrics.vehicleCount, color: "bg-slate-400", textColor: "text-slate-700" },
            ].map(({ label, value, color, textColor }) => (
              <div key={label}>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="text-slate-600">{label}</span>
                  <span className={`font-semibold ${textColor}`}>{value}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100">
                  <div
                    className={`h-2 rounded-full ${color} transition-all duration-500`}
                    style={{ width: metrics.vehicleCount > 0 ? `${(value / metrics.vehicleCount) * 100}%` : "0%" }}
                  />
                </div>
              </div>
            ))}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500">Plan Limit</span>
                <span className="font-semibold text-slate-700">{metrics.planUsage}</span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-slate-100">
                <div
                  className="h-2 rounded-full bg-slate-950 transition-all duration-500"
                  style={{
                    width: `${metrics.planLimit ? Math.min((metrics.vehicleCount / metrics.planLimit) * 100, 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
            <Link href="/vendor/analytics" className="text-xs font-medium text-amber-600 hover:text-amber-700 flex items-center gap-1">
              Full analytics <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-3">
            {metrics.newLeads > 0 && (
              <div className="flex items-center gap-4 rounded-xl bg-blue-50 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {metrics.newLeads} new lead{metrics.newLeads !== 1 ? "s" : ""}
                  </p>
                  <p className="text-xs text-slate-500">Waiting for your response</p>
                </div>
                <Link href="/vendor/leads" className="text-xs font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap">
                  View →
                </Link>
              </div>
            )}
            {metrics.clickStats.phone > 0 && (
              <div className="flex items-center gap-4 rounded-xl bg-slate-50 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{metrics.clickStats.phone} phone calls</p>
                  <p className="text-xs text-slate-500">{metrics.clickStats.whatsapp} WhatsApp messages · Last 30 days</p>
                </div>
              </div>
            )}
            {metrics.newLeads === 0 && metrics.clickStats.total === 0 && (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 mb-3">
                  <BarChart3 className="h-7 w-7 text-slate-400" />
                </div>
                <p className="text-sm font-medium text-slate-600">No activity yet</p>
                <p className="text-xs text-slate-400 mt-1">Activity will appear here when customers interact with your listings.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-[100px] rounded-2xl bg-slate-200"></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-[120px] rounded-2xl bg-slate-200"></div>
        ))}
      </div>
      <div className="h-[200px] rounded-2xl bg-slate-200"></div>
    </div>
  );
}

async function DashboardWrapper({ welcome }: { welcome?: boolean }) {
  const user = await requireUser();
  let context = await getVendorContext(user.id);

  if (context.setupError) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 mb-4">
          <XCircle className="h-7 w-7 text-red-500" />
        </div>
        <h1 className="text-lg font-semibold text-red-800">Setup Required</h1>
        <p className="mt-2 text-red-700 text-sm">{context.setupError}</p>
      </div>
    );
  }

  if (context.organizations.length === 0) {
    // Fail-safe: check database directly before redirecting to upgrade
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

  return <DashboardContent organization={organization} userId={user.id} welcome={welcome} />;
}

export default async function VendorDashboardPage(props: {
  searchParams?: Promise<{ welcome?: string }>;
}) {
  const searchParams = props.searchParams ? await props.searchParams : undefined;
  const welcome = searchParams?.welcome === "1";

  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardWrapper welcome={welcome} />
    </Suspense>
  );
}
