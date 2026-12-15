export interface PricingPlanConfig {
  code: "starter" | "growth" | "pro";
  name: string;
  monthlyPrice: number;
  annualPrice: number;
  vehicles: number;
  leadsPerMonth: number;
  highlight: boolean;
  badge: string | null;
  cta: string;
  description: string;
  features: {
    listings: string;
    branches: string;
    leads: boolean;
    realtime: boolean;
    analytics: string;
    support: string;
    api: boolean;
    bulk: boolean;
    featured: boolean;
  };
}

export interface PlanChecklistItem {
  text: string;
  included: boolean;
}

export const PRICING_PLANS: readonly PricingPlanConfig[] = [
  {
    code: "starter",
    name: "Starter",
    monthlyPrice: 20,
    annualPrice: 216,
    vehicles: 5,
    leadsPerMonth: 0,
    highlight: false,
    badge: null,
    cta: "Start listing",
    description: "Perfect for small local operators just getting started.",
    features: {
      listings: "5 vehicles",
      branches: "1 branch",
      leads: true,
      realtime: false,
      analytics: "Basic",
      support: "Email",
      api: false,
      bulk: false,
      featured: false,
    },
  },
  {
    code: "growth",
    name: "Growth",
    monthlyPrice: 49,
    annualPrice: 529,
    vehicles: 20,
    leadsPerMonth: 10,
    highlight: true,
    badge: "Most Popular",
    cta: "Start listing",
    description: "For growing rental shops expanding to multiple locations.",
    features: {
      listings: "20 vehicles",
      branches: "3 branches",
      leads: true,
      realtime: true,
      analytics: "Advanced",
      support: "Priority email + Phone",
      api: false,
      bulk: false,
      featured: false,
    },
  },
  {
    code: "pro",
    name: "Pro",
    monthlyPrice: 99,
    annualPrice: 1069,
    vehicles: 50,
    leadsPerMonth: 25,
    highlight: false,
    badge: "Best Value",
    cta: "Start listing",
    description: "For established fleets needing full platform access.",
    features: {
      listings: "50 vehicles",
      branches: "Unlimited",
      leads: true,
      realtime: true,
      analytics: "Full + exports",
      support: "Dedicated Phone, Priority Email, Account Manager, Same-Day Response",
      api: true,
      bulk: true,
      featured: true,
    },
  },
] as const;

/**
 * Builds ordered checklist entries shared by `/pricing` and `/vendor/billing`.
 * Monthly lead allowances are rendered separately via `PlanLeadsHighlight`
 * between `topItems` (listings/branches) and `remainingItems`.
 */
export function getPlanChecklistItems(plan: PricingPlanConfig): {
  topItems: PlanChecklistItem[];
  remainingItems: PlanChecklistItem[];
} {
  return {
    topItems: [
      { text: plan.features.listings, included: true },
      {
        text: plan.features.branches === "Unlimited" ? "Unlimited branches" : plan.features.branches,
        included: true,
      },
    ],
    remainingItems: [
      { text: "Lead email notifications", included: true },
      { text: "Real-time lead alerts", included: plan.features.realtime },
      {
        text:
          plan.features.analytics === "Full + exports"
            ? "Full analytics + exports"
            : `${plan.features.analytics} analytics`,
        included: true,
      },
      { text: "Featured placement eligibility", included: plan.features.featured },
      { text: "Bulk vehicle upload", included: plan.features.bulk },
      { text: "API access", included: plan.features.api },
      {
        text: plan.code === "pro" ? plan.features.support : `${plan.features.support} support`,
        included: true,
      },
    ],
  };
}
