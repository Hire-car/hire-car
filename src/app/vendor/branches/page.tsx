/* eslint-disable @typescript-eslint/no-explicit-any */
// import removed
import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { getCurrentVendorContext } from "./actions";
import { BranchForm } from "./branch-form";
import { BranchCard } from "./branch-card";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { getBranchLimit } from "@/lib/plan-features";
import { GitBranch, CheckCircle, Clock, AlertCircle, AlertTriangle } from "lucide-react";
import { redirect } from "next/navigation";

async function BranchesContent() {
  const context = await getCurrentVendorContext();
  
  if (context.organizations.length === 0) {
    redirect("/vendor/upgrade");
  }

  const cookieStore = await cookies();
  const selectedOrgId = cookieStore.get("vendor_org_id")?.value;
  const organization = context.organizations.find((o) => o.id === selectedOrgId) || context.organizations[0];

  const isApproved = organization.status === "approved";
  const effectivePlan = await getEffectiveVendorPlan({ organizationId: organization.id });
  const hasActiveSubscription = effectivePlan.plan !== null && !effectivePlan.requiresPayment;
  const planCode = hasActiveSubscription ? effectivePlan.planCode : null;
  const branchLimit = getBranchLimit(planCode);
  const activeBranchCount = organization.branches.length;
  const isAtBranchLimit =
    !hasActiveSubscription || (branchLimit !== null && activeBranchCount >= branchLimit);

  const addBranchDisabledReason = !hasActiveSubscription
    ? "Your subscription has expired. Renew your plan to add branches."
    : isAtBranchLimit
      ? `Your ${effectivePlan.planName ?? planCode ?? "current"} plan allows up to ${branchLimit} active branch(es). Delete an unused branch or upgrade your plan to add more.`
      : null;

  return (
    <>
      {!hasActiveSubscription && (
        <div
          role="alert"
          data-testid="vendor-branches-subscription-expired"
          className="rounded-2xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-red-900">
                Your subscription has expired. Your listings are currently hidden. Renew to reactivate.
              </p>
              <p className="mt-0.5 text-xs text-red-700">
                An active paid subscription is required to add new branches.
              </p>
            </div>
          </div>
          <Link
            href="/vendor/billing"
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 transition-colors"
          >
            Renew Plan
          </Link>
        </div>
      )}

      {context.setupError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <p className="text-sm text-red-800 font-medium">{context.setupError}</p>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Org Header */}
        <div className="border-b border-slate-100 px-6 py-5 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-slate-200 text-xl font-bold text-slate-900 shadow-sm">
              {organization.name.charAt(0)}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{organization.name}</h2>
              {organization.abn && (
                <p className="text-sm text-slate-500">ABN {organization.abn}</p>
              )}
            </div>
          </div>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
            isApproved ? "bg-emerald-100 text-emerald-700" :
            organization.status === "pending" ? "bg-amber-100 text-amber-700" :
            "bg-red-100 text-red-700"
          }`}>
            {isApproved ? <CheckCircle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
            {organization.status}
          </span>
        </div>

        {/* Branches List */}
        <div className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-slate-400" />
              Active Branches ({activeBranchCount}
              {hasActiveSubscription ? ` / ${branchLimit ?? "∞"}` : ""})
            </h3>
            {hasActiveSubscription && branchLimit !== null && activeBranchCount >= branchLimit && (
              <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2.5 py-0.5">
                Branch limit reached · <Link href="/vendor/billing" className="underline font-semibold">Upgrade</Link>
              </span>
            )}
          </div>
          
          {organization.branches.length === 0 ? (
            <div className="text-center py-8 rounded-xl border border-dashed border-slate-300 bg-slate-50">
              <p className="text-sm text-slate-500">No branches added yet. Add one below.</p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {organization.branches.map((branch) => (
                <BranchCard 
                  key={branch.id} 
                  branch={branch as any} 
                  organizationId={organization.id} 
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5 sm:p-6 shadow-sm">
        <BranchForm
          organizationId={organization.id}
          showHeader
          disabledReason={addBranchDisabledReason}
        />
      </div>
    </>
  );
}

function BranchesSkeleton() {
  return (
    <div className="space-y-6 animate-pulse mt-6">
      <div className="h-[300px] rounded-2xl bg-slate-200"></div>
      <div className="h-[200px] rounded-2xl bg-slate-200"></div>
    </div>
  );
}

export default function VendorBranchesPage() {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Branches</h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage your pickup locations. Vehicles belong to branches so public visibility and lead routing remain precise.
        </p>
      </div>

      <Suspense fallback={<BranchesSkeleton />}>
        <BranchesContent />
      </Suspense>
    </div>
  );
}

