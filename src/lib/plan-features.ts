import type { PlanCode } from "@/lib/types";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";

export type PlanFeature =
  | "directContact"
  | "contactAnalytics"
  | "realtimeLeads"
  | "bulkUpload"
  | "featuredPlacement"
  | "aiSeoContent"
  | "apiAccess"
  | "prioritySupport";

const FEATURES_BY_PLAN: Record<PlanCode, PlanFeature[]> = {
  starter: [],
  growth: [
    "directContact",
    "contactAnalytics",
    "realtimeLeads",
  ],
  pro: [
    "directContact",
    "contactAnalytics",
    "realtimeLeads",
    "bulkUpload",
    "featuredPlacement",
    "aiSeoContent",
    "apiAccess",
    "prioritySupport",
  ],
};

const BRANCH_LIMITS: Record<PlanCode, number | null> = {
  starter: 1,
  growth: 3,
  pro: null,
};

export function planHasFeature(
  planCode: string | null | undefined,
  feature: PlanFeature,
): boolean {
  if (!planCode) return false;
  const normalized = planCode.trim().toLowerCase() as PlanCode;
  const features = FEATURES_BY_PLAN[normalized];
  if (!features) return false;
  return features.includes(feature);
}

export function getBranchLimit(planCode: string | null | undefined): number | null {
  if (!planCode) return 0;
  const normalized = planCode.trim().toLowerCase() as PlanCode;
  const limit = BRANCH_LIMITS[normalized];
  if (limit === undefined) return 0;
  return limit;
}

export async function getOrganizationPlanCode(
  organizationId: string,
  branchId?: string | null,
): Promise<PlanCode | null> {
  const effective = await getEffectiveVendorPlan({ organizationId, branchId });
  return (effective.planCode as PlanCode) ?? null;
}

export async function organizationHasFeature(
  organizationId: string,
  feature: PlanFeature,
  branchId?: string | null,
): Promise<boolean> {
  const planCode = await getOrganizationPlanCode(organizationId, branchId);
  return planHasFeature(planCode, feature);
}

export async function requirePlanFeature(
  organizationId: string,
  feature: PlanFeature,
  branchId?: string | null,
): Promise<void> {
  const allowed = await organizationHasFeature(organizationId, feature, branchId);
  if (!allowed) {
    throw new Error(
      `Your current plan does not include this feature. Please upgrade to access it.`,
    );
  }
}

export function getSupportTierLabel(planCode: string | null | undefined): string {
  if (planCode === "pro") return "Dedicated Phone, Priority Email, Account Manager, Same-Day Response";
  if (planCode === "growth") return "Priority email + Phone support";
  return "Email support";
}
