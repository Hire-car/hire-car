// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockState = vi.hoisted(() => ({
  plans: [
    { code: "starter", name: "Starter", vehicle_limit: 5, contact_sales: false },
    { code: "growth", name: "Growth", vehicle_limit: 20, contact_sales: false },
    { code: "pro", name: "Pro", vehicle_limit: 50, contact_sales: false },
    { code: "business", name: "Business", vehicle_limit: 300, contact_sales: true },
    { code: "enterprise", name: "Enterprise", vehicle_limit: null, contact_sales: true },
  ] as Array<{
    code: string;
    name: string;
    vehicle_limit: number | null;
    contact_sales?: boolean;
  }>,
  orgSubscriptions: new Map<string, Record<string, unknown>>(),
  branchSubscriptions: new Map<string, Record<string, unknown>>(),
  adminActionLogs: [] as Array<Record<string, unknown>>,
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

const ORG_ID = "30000000-0000-4000-8000-000000000001";
const BRANCH_ID = "31000000-0000-4000-8000-000000000001";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/subscriptions",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockState.toastSuccess(...args),
    error: (...args: unknown[]) => mockState.toastError(...args),
  },
}));

vi.mock("@/lib/security/auth", () => ({
  requireOwnerOrSuperAdmin: vi.fn(async () => ({
    id: "admin-owner-1",
    email: "owner@hirecar.test",
  })),
  requireAdminRole: vi.fn(async () => ({
    id: "admin-owner-1",
    email: "owner@hirecar.test",
  })),
}));

vi.mock("@/lib/data/vendor", () => ({
  invalidateVendorMetrics: vi.fn(),
}));

function makeMockSupabase() {
  return {
    from: (table: string) => {
      if (table === "plans") {
        return {
          select: () => ({
            order: async () => ({ data: mockState.plans, error: null }),
            eq: (_col: string, code: string) => ({
              maybeSingle: async () => ({
                data: mockState.plans.find((p) => p.code === code) ?? null,
                error: null,
              }),
              single: async () => ({
                data: mockState.plans.find((p) => p.code === code) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "organizations") {
        return {
          select: () => ({
            order: () => ({
              limit: async () => ({
                data: [
                  {
                    id: ORG_ID,
                    name: "Harbour City Rentals",
                    abn: "51824753556",
                    billing_email: "ops@harbour.com.au",
                    status: "approved",
                    created_at: "2026-12-01T00:00:00Z",
                    branches: [
                      {
                        id: BRANCH_ID,
                        name: "Sydney CBD Branch",
                        city: "Sydney",
                        state: "NSW",
                        status: "approved",
                      },
                    ],
                    subscriptions: mockState.orgSubscriptions.has(ORG_ID)
                      ? [mockState.orgSubscriptions.get(ORG_ID)]
                      : [],
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "branches") {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({
                data:
                  id === BRANCH_ID
                    ? {
                        id: BRANCH_ID,
                        organization_id: ORG_ID,
                        name: "Sydney CBD Branch",
                        status: "approved",
                      }
                    : null,
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "branch_subscriptions") {
        return {
          select: () => ({
            eq: (col: string, val: string) => {
              const chain = {
                eq: () => chain,
                maybeSingle: async () => {
                  const rows = Array.from(mockState.branchSubscriptions.values()).filter(
                    (r) => r[col] === val,
                  );
                  return { data: rows[0] ?? null, error: null };
                },
                then: (resolve: (v: { data: unknown[]; error: null }) => unknown) => {
                  const rows = Array.from(mockState.branchSubscriptions.values()).filter(
                    (r) => r[col] === val,
                  );
                  return resolve({ data: rows, error: null });
                },
              };
              return chain;
            },
          }),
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
        return {
          select: () => ({
            eq: (_col: string, orgId: string) => ({
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({
                    data: mockState.orgSubscriptions.get(orgId) ?? null,
                    error: null,
                  }),
                }),
              }),
              maybeSingle: async () => ({
                data: mockState.orgSubscriptions.get(orgId) ?? null,
                error: null,
              }),
            }),
          }),
          upsert: async (row: Record<string, unknown>) => {
            mockState.orgSubscriptions.set(String(row.organization_id), {
              id: `sub-${row.organization_id}`,
              ...row,
            });
            return { error: null };
          },
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, val: string) => {
              const existing = mockState.orgSubscriptions.get(val) ?? mockState.orgSubscriptions.get(ORG_ID);
              if (existing) {
                mockState.orgSubscriptions.set(ORG_ID, { ...existing, ...patch });
              }
              return { error: null };
            },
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

      if (table === "vehicles") {
        return {
          update: () => ({
            eq: async () => ({ error: null }),
          }),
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

import AdminSubscriptionsPage from "@/app/admin/subscriptions/page";
import { AdminSubscriptionsClient } from "@/app/admin/subscriptions/subscriptions-client";
import { assignBranchPlanAction } from "@/app/admin/lifecycle-actions";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { isAssignableAdminPlanCode } from "@/lib/validation/admin-panel";

describe("Admin Manual Plan Assignment — Ghost Plan Cleanup & Optional Expiry Date", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.orgSubscriptions.clear();
    mockState.branchSubscriptions.clear();
    mockState.adminActionLogs = [];
  });

  afterEach(() => {
    cleanup();
  });

  it("Test 1 (Ghost Plans): excludes Business & Enterprise from admin dropdown and rejects them on server action", async () => {
    expect(isAssignableAdminPlanCode("starter", false)).toBe(true);
    expect(isAssignableAdminPlanCode("growth", false)).toBe(true);
    expect(isAssignableAdminPlanCode("pro", false)).toBe(true);
    expect(isAssignableAdminPlanCode("business", true)).toBe(false);
    expect(isAssignableAdminPlanCode("enterprise", true)).toBe(false);
    expect(isAssignableAdminPlanCode("business", false)).toBe(false);
    expect(isAssignableAdminPlanCode("enterprise", false)).toBe(false);

    // Server page dynamically filters public.plans so Business & Enterprise never reach the UI
    const pageEl = await AdminSubscriptionsPage();
    const { container } = render(pageEl);
    expect(container.textContent).not.toContain("Business (300");
    expect(container.textContent).not.toContain("Enterprise (Unlimited");

    // Server action rejects ghost plans even if called directly
    const bizRes = await assignBranchPlanAction(BRANCH_ID, "business", null);
    expect(bizRes.success).toBe(false);
    expect(bizRes.message).toMatch(/not available for manual assignment/i);

    const entRes = await assignBranchPlanAction(BRANCH_ID, "enterprise", null);
    expect(entRes.success).toBe(false);
    expect(entRes.message).toMatch(/not available for manual assignment/i);
  });

  it("Test 2 (Manual Assignment WITH End Date + Expiry Simulation): sets current_period_end, stays active before date, expires when date is in past", async () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);

    const res = await assignBranchPlanAction(BRANCH_ID, "starter", tomorrowStr);
    expect(res.success).toBe(true);
    expect(res.message).toContain("Plan assigned.");
    expect(res.message).toContain("Will expire on");

    const savedOrgSub = mockState.orgSubscriptions.get(ORG_ID);
    expect(savedOrgSub?.plan_code).toBe("starter");
    expect(savedOrgSub?.status).toBe("active");
    expect(savedOrgSub?.payment_source).toBe("manual_offline");
    expect(savedOrgSub?.current_period_end).toBe(`${tomorrowStr}T23:59:59.999Z`);

    // Before expiry -> Active
    const activeEffective = await getEffectiveVendorPlan({
      organizationId: ORG_ID,
      branchId: BRANCH_ID,
    });
    expect(activeEffective.status).toBe("active");
    expect(activeEffective.requiresPayment).toBe(false);
    expect(activeEffective.planCode).toBe("starter");

    // Simulation: change DB current_period_end to Yesterday -> MUST expire even with active branch_subscriptions row!
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    mockState.orgSubscriptions.set(ORG_ID, {
      ...savedOrgSub,
      current_period_end: yesterday,
    });

    const expiredEffective = await getEffectiveVendorPlan({
      organizationId: ORG_ID,
      branchId: BRANCH_ID,
    });
    expect(expiredEffective.status).toBe("expired");
    expect(expiredEffective.requiresPayment).toBe(true);
    expect(expiredEffective.plan).toBeNull();
  });

  it("Test 3 (Manual Assignment WITHOUT End Date = Lifetime): sets current_period_end to NULL and remains active indefinitely", async () => {
    // First assign with an expiry date, then clear it by passing null/blank to verify idempotency doesn't skip date changes
    const tomorrowStr = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await assignBranchPlanAction(BRANCH_ID, "pro", tomorrowStr);
    expect(mockState.orgSubscriptions.get(ORG_ID)?.current_period_end).toBe(
      `${tomorrowStr}T23:59:59.999Z`,
    );

    // Now assign Pro with BLANK / NULL end date -> clears current_period_end to NULL
    const res = await assignBranchPlanAction(BRANCH_ID, "pro", "");
    expect(res.success).toBe(true);
    expect(res.message).toBe("Plan assigned. Active indefinitely.");

    const savedOrgSub = mockState.orgSubscriptions.get(ORG_ID);
    expect(savedOrgSub?.plan_code).toBe("pro");
    expect(savedOrgSub?.status).toBe("active");
    expect(savedOrgSub?.current_period_end).toBeNull();

    const effective = await getEffectiveVendorPlan({
      organizationId: ORG_ID,
      branchId: BRANCH_ID,
    });
    expect(effective.status).toBe("active");
    expect(effective.requiresPayment).toBe(false);
    expect(effective.planCode).toBe("pro");
    expect(effective.currentPeriodEnd).toBeNull();
  });

  it("UI Date Picker & Toast Feedback: renders Plan Expiry Date (Optional) input, helper text, and submits date or null cleanly", async () => {
    const cleanPlans = [
      { code: "starter", name: "Starter", vehicleLimit: 5 },
      { code: "growth", name: "Growth", vehicleLimit: 20 },
      { code: "pro", name: "Pro", vehicleLimit: 50 },
    ];

    render(
      <AdminSubscriptionsClient
        plans={cleanPlans}
        vendors={[
          {
            id: ORG_ID,
            name: "Harbour City Rentals",
            abn: "51824753556",
            billing_email: "ops@harbour.com.au",
            status: "approved",
            branches: [
              {
                id: BRANCH_ID,
                name: "Sydney CBD Branch",
                city: "Sydney",
                state: "NSW",
                status: "approved",
                planCode: "starter",
                currentPeriodEnd: null,
              },
            ],
          },
        ]}
      />,
    );

    // Helper text & label present
    expect(
      screen.getByText(/Leave blank for lifetime access\. Set a date to auto-expire the plan\./i),
    ).toBeTruthy();

    const dateInput = screen.getByTestId(`plan-expiry-input-${BRANCH_ID}`) as HTMLInputElement;
    expect(dateInput.type).toBe("date");
    expect(dateInput.value).toBe("");

    // Pick a future date and assign
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    fireEvent.change(dateInput, { target: { value: nextWeek } });
    fireEvent.click(screen.getByTestId(`assign-plan-btn-${BRANCH_ID}`));

    await waitFor(() => {
      expect(mockState.toastSuccess).toHaveBeenCalledWith(
        expect.stringContaining("Plan assigned. Will expire on"),
      );
    });
    expect(mockState.orgSubscriptions.get(ORG_ID)?.current_period_end).toBe(
      `${nextWeek}T23:59:59.999Z`,
    );

    // Clear date back to blank (lifetime) and assign again
    fireEvent.click(screen.getByTestId(`clear-expiry-btn-${BRANCH_ID}`));
    expect(dateInput.value).toBe("");
    fireEvent.click(screen.getByTestId(`assign-plan-btn-${BRANCH_ID}`));

    await waitFor(() => {
      expect(mockState.toastSuccess).toHaveBeenCalledWith(
        "Plan assigned. Active indefinitely.",
      );
    });
    expect(mockState.orgSubscriptions.get(ORG_ID)?.current_period_end).toBeNull();
  });
});
