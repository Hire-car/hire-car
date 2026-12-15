/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const OWNER_USER_ID = "99999999-9999-4999-8999-999999999999";
const ORG_ID = "10000000-0000-4000-8000-000000000001";
const BRANCH_1_ID = "b0000000-0000-4000-8000-000000000001";
const BRANCH_NEW_ID = "b0000000-0000-4000-8000-000000000002";

const mockState = {
  plans: [
    { code: "starter", name: "Starter", vehicle_limit: 5 },
    { code: "growth", name: "Growth", vehicle_limit: 20 },
    { code: "pro", name: "Pro", vehicle_limit: 50 },
  ] as Array<{ code: string; name: string; vehicle_limit: number | null }>,
  branches: [
    {
      id: BRANCH_1_ID,
      organization_id: ORG_ID,
      name: "EASY WAY Primary Branch",
      city: "Sydney",
      state: "NSW",
      status: "approved",
    },
    {
      id: BRANCH_NEW_ID,
      organization_id: ORG_ID,
      name: "EASY WAY New Branch",
      city: "Melbourne",
      state: "VIC",
      status: "approved",
    },
  ],
  branchSubscriptions: new Map<string, Record<string, unknown>>(),
  orgSubscriptions: new Map<string, Record<string, unknown>>(),
  adminActionLogs: [] as Array<Record<string, unknown>>,
  vehicleCount: 3,
  selectedBranchIdParam: undefined as string | undefined,
};

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
  }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) =>
    React.createElement("a", { href, ...rest }, children),
}));

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => ({
    id: OWNER_USER_ID,
    email: "owner@hirecar.test",
  })),
  requireOwnerOrSuperAdmin: vi.fn(async () => ({
    id: OWNER_USER_ID,
    email: "owner@hirecar.test",
  })),
  requireAdminRole: vi.fn(async () => ({
    id: OWNER_USER_ID,
    email: "owner@hirecar.test",
  })),
}));

vi.mock("@/lib/billing/sync-checkout-session", () => ({
  syncCheckoutSessionForOrganization: vi.fn(async () => {}),
}));

vi.mock("@/app/vendor/billing/_components/billing-forms", () => ({
  PortalForm: ({ buttonText }: { buttonText: string }) =>
    React.createElement(
      "button",
      { type: "button", "data-testid": "portal-form-btn" },
      buttonText,
    ),
  CheckoutForm: ({ buttonText }: { buttonText: string }) =>
    React.createElement(
      "button",
      { type: "button", "data-testid": "checkout-form-btn" },
      buttonText,
    ),
}));

vi.mock("@/lib/data/vendor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/data/vendor")>();
  return {
    ...actual,
    getVendorContext: vi.fn(async () => ({
      organizations: [
        {
          id: ORG_ID,
          name: "EASY WAY CAR HIRE",
          slug: "easy-way-car-hire",
          status: "approved",
          abn: "51824753556",
          branches: mockState.branches.map((b) => ({
            ...b,
            suburb: b.city,
            postcode: "2000",
            address: "100 George St",
            phone: null,
            whatsapp: null,
            latitude: null,
            longitude: null,
            serviceSuburbs: [],
          })),
        },
      ],
    })),
    fetchVendorContextFromDb: vi.fn(async () => ({ organizations: [] })),
    invalidateVendorContext: vi.fn(),
    invalidateVendorMetrics: vi.fn(),
  };
});

function makeMockSupabase() {
  return {
    from(table: string) {
      if (table === "plans") {
        return {
          select: () => ({
            eq: (_col: string, code: string) => {
              const found = mockState.plans.find((p) => p.code === code) ?? null;
              return {
                maybeSingle: async () => ({ data: found, error: null }),
                single: async () => ({ data: found, error: null }),
              };
            },
          }),
        };
      }

      if (table === "branches") {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({
                data: mockState.branches.find((b) => b.id === id) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "branch_subscriptions") {
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        const chain: Record<string, any> = {
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            return chain;
          },
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => {
            const rows = Array.from(mockState.branchSubscriptions.values()).filter((r) =>
              filters.every((fn) => fn(r)),
            );
            return { data: rows[0] ?? null, error: null };
          },
        };
        return {
          select: () => chain,
          upsert: async (row: Record<string, unknown>) => {
            mockState.branchSubscriptions.set(String(row.branch_id), {
              id: `bsub-${row.branch_id}`,
              ...row,
            });
            return { error: null };
          },
        };
      }

      if (table === "subscriptions") {
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        const chain: Record<string, any> = {
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            return chain;
          },
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => {
            const rows = Array.from(mockState.orgSubscriptions.values()).filter((r) =>
              filters.every((fn) => fn(r)),
            );
            return { data: rows[0] ?? null, error: null };
          },
        };
        return {
          select: () => chain,
          upsert: async (row: Record<string, unknown>) => {
            const existing = mockState.orgSubscriptions.get(String(row.organization_id));
            mockState.orgSubscriptions.set(String(row.organization_id), {
              ...(existing ?? { id: `sub-${row.organization_id}` }),
              ...row,
            });
            return { error: null };
          },
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, id: string) => {
              for (const [orgId, sub] of mockState.orgSubscriptions.entries()) {
                if (sub.id === id || orgId === id) {
                  mockState.orgSubscriptions.set(orgId, { ...sub, ...patch });
                }
              }
              return { error: null };
            },
          }),
          insert: async (row: Record<string, unknown>) => {
            mockState.orgSubscriptions.set(String(row.organization_id), {
              id: `sub-${row.organization_id}`,
              ...row,
            });
            return { error: null };
          },
        };
      }

      if (table === "invoices") {
        const chain: Record<string, any> = {
          eq: () => chain,
          order: async () => ({ data: [], error: null }),
        };
        return { select: () => chain };
      }

      if (table === "vehicles") {
        return {
          select: () => ({
            eq: async () => ({ count: mockState.vehicleCount, error: null }),
          }),
        };
      }

      if (table === "admin_action_logs") {
        return {
          insert: async (row: Record<string, unknown>) => {
            mockState.adminActionLogs.push(row);
            return { error: null };
          },
        };
      }

      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
      };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => makeMockSupabase(),
}));

import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { getOrganizationPlanCode, organizationHasFeature } from "@/lib/plan-features";
import { getVehicleLimitInfo } from "@/lib/data/vendor";
import { assignBranchPlanAction } from "@/app/admin/lifecycle-actions";
import VendorBillingPage from "@/app/vendor/billing/page";

describe("Effective Plan Resolver, Admin Dual-Write, Backfill & Vendor Billing Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.branchSubscriptions.clear();
    mockState.orgSubscriptions.clear();
    mockState.adminActionLogs = [];
    mockState.vehicleCount = 3;
    mockState.selectedBranchIdParam = undefined;
  });

  it("1. Org active + new branch with NO branch_subscriptions row -> resolves org plan (regression for EASY WAY CAR HIRE)", async () => {
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-easyway",
      organization_id: ORG_ID,
      plan_code: "growth",
      status: "active",
      payment_source: "manual_offline",
      stripe_subscription_id: null,
    });

    const effective = await getEffectiveVendorPlan({
      organizationId: ORG_ID,
      branchId: BRANCH_NEW_ID,
    });

    expect(effective.plan).toEqual({ code: "growth", name: "Growth", vehicleLimit: 20 });
    expect(effective.planCode).toBe("growth");
    expect(effective.planName).toBe("Growth");
    expect(effective.vehicleLimit).toBe(20);
    expect(effective.status).toBe("active");
    expect(effective.source).toBe("organization");
    expect(effective.requiresPayment).toBe(false);

    // Feature gates & vehicle limits follow the same resolved plan
    expect(await getOrganizationPlanCode(ORG_ID, BRANCH_NEW_ID)).toBe("growth");
    expect(await organizationHasFeature(ORG_ID, "directContact", BRANCH_NEW_ID)).toBe(true);
    expect(await organizationHasFeature(ORG_ID, "featuredPlacement", BRANCH_NEW_ID)).toBe(false);

    const limitInfo = await getVehicleLimitInfo(ORG_ID, BRANCH_NEW_ID);
    expect(limitInfo.hasActiveSubscription).toBe(true);
    expect(limitInfo.planCode).toBe("growth");
    expect(limitInfo.limit).toBe(20);
    expect(limitInfo.canAddMore).toBe(true);

    // Vendor billing page hides "No Active Plan" & "Payment Required" when effective plan exists
    const element = await VendorBillingPage({
      searchParams: Promise.resolve({ branchId: BRANCH_NEW_ID }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain("Growth");
    expect(html).toContain("Active");
    expect(html).not.toContain("No Active Plan");
    expect(html).not.toContain("Payment Required");
  });

  it("2. Branch row present -> branch plan wins over organization plan", async () => {
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-org",
      organization_id: ORG_ID,
      plan_code: "starter",
      status: "active",
      payment_source: "manual_offline",
    });
    mockState.branchSubscriptions.set(BRANCH_1_ID, {
      id: "bsub-1",
      branch_id: BRANCH_1_ID,
      organization_id: ORG_ID,
      plan_code: "pro",
      status: "active",
      payment_source: "manual_offline",
    });

    const branchEffective = await getEffectiveVendorPlan({
      organizationId: ORG_ID,
      branchId: BRANCH_1_ID,
    });

    expect(branchEffective.planCode).toBe("pro");
    expect(branchEffective.planName).toBe("Pro");
    expect(branchEffective.vehicleLimit).toBe(50);
    expect(branchEffective.source).toBe("branch");
    expect(branchEffective.requiresPayment).toBe(false);
    expect(await organizationHasFeature(ORG_ID, "featuredPlacement", BRANCH_1_ID)).toBe(true);
  });

  it("3. Neither branch nor org row -> returns plan: null, requiresPayment: true and renders Payment Required badge", async () => {
    const effective = await getEffectiveVendorPlan({
      organizationId: ORG_ID,
      branchId: BRANCH_NEW_ID,
    });

    expect(effective.plan).toBeNull();
    expect(effective.planCode).toBeNull();
    expect(effective.source).toBe("none");
    expect(effective.requiresPayment).toBe(true);

    const limitInfo = await getVehicleLimitInfo(ORG_ID, BRANCH_NEW_ID);
    expect(limitInfo.hasActiveSubscription).toBe(false);
    expect(limitInfo.limit).toBe(0);

    const element = await VendorBillingPage({
      searchParams: Promise.resolve({ branchId: BRANCH_NEW_ID }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain("No Active Plan");
    expect(html).toContain("Payment Required");
  });

  it("4. Admin manual assignment updates BOTH branch_subscriptions & subscriptions + logs branch & org audit rows", async () => {
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-easyway",
      organization_id: ORG_ID,
      plan_code: "growth",
      status: "active",
      payment_source: "manual_offline",
      stripe_subscription_id: null,
    });

    const res = await assignBranchPlanAction(BRANCH_1_ID, "pro");
    expect(res.success).toBe(true);

    expect(mockState.branchSubscriptions.get(BRANCH_1_ID)).toMatchObject({
      branch_id: BRANCH_1_ID,
      organization_id: ORG_ID,
      plan_code: "pro",
      status: "active",
      payment_source: "manual_offline",
    });

    expect(mockState.orgSubscriptions.get(ORG_ID)).toMatchObject({
      organization_id: ORG_ID,
      plan_code: "pro",
      status: "active",
      payment_source: "manual_offline",
    });

    expect(mockState.adminActionLogs).toHaveLength(2);
    expect(mockState.adminActionLogs.map((l) => l.target_type)).toEqual([
      "branch",
      "organization",
    ]);
    expect(mockState.adminActionLogs.every((l) => l.action === "plan_assign")).toBe(true);
  });

  it("5. Stripe-managed org rows are NOT clobbered when owner assigns a manual branch plan", async () => {
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-stripe-org",
      organization_id: ORG_ID,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_stripe_live_999",
      stripe_customer_id: "cus_stripe_live_999",
    });

    const res = await assignBranchPlanAction(BRANCH_1_ID, "pro");
    expect(res.success).toBe(true);

    // Branch gets manual Pro override
    expect(mockState.branchSubscriptions.get(BRANCH_1_ID)).toMatchObject({
      branch_id: BRANCH_1_ID,
      plan_code: "pro",
      status: "active",
      payment_source: "manual_offline",
    });

    // Stripe-managed org subscription row remains completely intact
    expect(mockState.orgSubscriptions.get(ORG_ID)).toMatchObject({
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_stripe_live_999",
      stripe_customer_id: "cus_stripe_live_999",
    });

    // Org audit entry records stripe_preserved = true
    const orgLog = mockState.adminActionLogs.find((l) => l.target_type === "organization");
    expect(orgLog?.new_state).toMatchObject({
      stripe_preserved: true,
      mirrored: false,
    });
  });

  it("6. Backfill migration 20261211160000 is idempotent (ON CONFLICT DO NOTHING, preserves branch overrides)", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261211160000_backfill_branch_subscriptions_from_org.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("INSERT INTO public.branch_subscriptions");
    expect(sql).toContain("ON CONFLICT (branch_id) DO NOTHING");
    expect(sql).toContain("'manual_offline'");
    expect(sql).toContain("NULL AS assigned_by_admin_id");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.admin_assign_branch_plan");
    expect(sql).toContain("app_private.is_owner_or_super_admin()");
  });

  it("7. VendorBillingPage highlights '10 leads / month' (orange) for Growth and '25 leads / month' (blue) for Pro, with zero 'leads' copy on Starter", async () => {
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-starter",
      organization_id: ORG_ID,
      plan_code: "starter",
      status: "active",
      payment_source: "manual_offline",
    });

    const starterEl = await VendorBillingPage({
      searchParams: Promise.resolve({}),
    });
    const starterHtml = renderToStaticMarkup(starterEl);

    const starterCardStart = starterHtml.indexOf('data-testid="billing-plan-card-starter"');
    const growthCardStart = starterHtml.indexOf('data-testid="billing-plan-card-growth"');
    const proCardStart = starterHtml.indexOf('data-testid="billing-plan-card-pro"');
    expect(starterCardStart).toBeGreaterThan(-1);
    expect(growthCardStart).toBeGreaterThan(starterCardStart);
    expect(proCardStart).toBeGreaterThan(growthCardStart);

    const starterCardHtml = starterHtml.slice(starterCardStart, growthCardStart);
    expect(starterCardHtml).not.toMatch(/\bleads\b/i);
    expect(starterHtml).not.toContain("billing-current-leads-starter");
    expect(starterHtml).not.toContain("billing-plan-leads-starter");

    const currentIncludesStart = starterHtml.indexOf('data-testid="billing-current-plan-includes"');
    const currentIncludesEnd = starterHtml.indexOf("Total vehicles listed");
    expect(starterHtml.slice(currentIncludesStart, currentIncludesEnd)).not.toMatch(/\bleads\b/i);

    expect(starterHtml).toContain("billing-plan-leads-growth");
    expect(starterHtml).toContain("10 leads / month");
    expect(starterHtml).toContain("bg-orange-50");
    expect(starterHtml).toContain("text-orange-700");

    expect(starterHtml).toContain("billing-plan-leads-pro");
    expect(starterHtml).toContain("25 leads / month");
    expect(starterHtml).toContain("bg-blue-50");
    expect(starterHtml).toContain("text-blue-700");

    // Current Plan view also shows the highlighted monthly leads allowance when Growth or Pro is active
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-growth",
      organization_id: ORG_ID,
      plan_code: "growth",
      status: "active",
      payment_source: "manual_offline",
    });

    const growthEl = await VendorBillingPage({
      searchParams: Promise.resolve({}),
    });
    const growthHtml = renderToStaticMarkup(growthEl);
    expect(growthHtml).toContain("billing-current-leads-growth");
    expect(growthHtml).toContain("10 leads / month");

    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-pro",
      organization_id: ORG_ID,
      plan_code: "pro",
      status: "active",
      payment_source: "manual_offline",
    });

    const proEl = await VendorBillingPage({
      searchParams: Promise.resolve({}),
    });
    const proHtml = renderToStaticMarkup(proEl);
    expect(proHtml).toContain("billing-current-leads-pro");
    expect(proHtml).toContain("25 leads / month");
  });

  it("8. VendorBillingPage plan cards match /pricing content, badges, annual toggle, current plan indicator, and checkout CTAs while preserving Billing History", async () => {
    // When no active plan exists, CTA buttons show 'Start listing'
    const noPlanEl = await VendorBillingPage({
      searchParams: Promise.resolve({}),
    });
    const noPlanHtml = renderToStaticMarkup(noPlanEl);
    expect(noPlanHtml).toContain("Start listing");
    expect(noPlanHtml).toContain("Most Popular");
    expect(noPlanHtml).toContain("Best Value");
    expect(noPlanHtml).toContain("Billing History");
    expect(noPlanHtml).toContain("Business &amp; Enterprise");

    // When Starter is active, Starter card shows 'Current plan' badge and Growth/Pro show 'Upgrade to ...'
    mockState.orgSubscriptions.set(ORG_ID, {
      id: "sub-starter-cards",
      organization_id: ORG_ID,
      plan_code: "starter",
      status: "active",
      payment_source: "manual_offline",
    });

    const starterEl = await VendorBillingPage({
      searchParams: Promise.resolve({}),
    });
    const starterHtml = renderToStaticMarkup(starterEl);

    const starterStart = starterHtml.indexOf('data-testid="billing-plan-card-starter"');
    const growthStart = starterHtml.indexOf('data-testid="billing-plan-card-growth"');
    const proStart = starterHtml.indexOf('data-testid="billing-plan-card-pro"');
    const starterCard = starterHtml.slice(starterStart, growthStart);
    const growthCard = starterHtml.slice(growthStart, proStart);
    const proCard = starterHtml.slice(proStart);

    expect(starterCard).toContain("billing-current-badge-starter");
    expect(starterCard).toContain("5 vehicles");
    expect(starterCard).toContain("1 branch");
    expect(starterCard).toContain("Lead email notifications");
    expect(starterCard).toContain("Basic analytics");
    expect(starterCard).toContain("Email support");
    expect(starterCard).not.toMatch(/\bleads\b/i);

    expect(growthCard).toContain("$49");
    expect(growthCard).toContain("Most Popular");
    expect(growthCard).toContain("20 vehicles");
    expect(growthCard).toContain("3 branches");
    expect(growthCard).toContain("10 leads / month");
    expect(growthCard).toContain("Real-time lead alerts");
    expect(growthCard).toContain("Advanced analytics");
    expect(growthCard).toContain("Priority email + Phone support");
    expect(growthCard).toContain("Upgrade to Growth");

    expect(proCard).toContain("$99");
    expect(proCard).toContain("Best Value");
    expect(proCard).toContain("50 vehicles");
    expect(proCard).toContain("Unlimited branches");
    expect(proCard).toContain("25 leads / month");
    expect(proCard).toContain("Full analytics + exports");
    expect(proCard).toContain("Featured placement eligibility");
    expect(proCard).toContain("Bulk vehicle upload");
    expect(proCard).toContain("API access");
    expect(proCard).toContain("Dedicated Phone, Priority Email, Account Manager, Same-Day Response");
    expect(proCard).toContain("Upgrade to Pro");

    // Annual interval displays discounted annual pricing and effective monthly savings
    const annualEl = await VendorBillingPage({
      searchParams: Promise.resolve({ interval: "annual" }),
    });
    const annualHtml = renderToStaticMarkup(annualEl);
    expect(annualHtml).toContain("$216");
    expect(annualHtml).toContain("$529");
    expect(annualHtml).toContain("$1069");
    expect(annualHtml).toContain("Save 10%");
  });
});
