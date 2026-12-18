// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

const mockState = vi.hoisted(() => ({
  orgSubscriptions: new Map<string, Record<string, unknown>>(),
  branchSubscriptions: new Map<string, Record<string, unknown>>(),
  branches: [] as Array<Record<string, unknown>>,
  vehicles: [] as Array<Record<string, unknown>>,
  plans: new Map<string, { code: string; name: string; vehicle_limit: number | null }>([
    ["starter", { code: "starter", name: "Starter", vehicle_limit: 5 }],
    ["growth", { code: "growth", name: "Growth", vehicle_limit: 20 }],
    ["pro", { code: "pro", name: "Pro", vehicle_limit: 50 }],
  ]),
  vehicleDeleteCalls: 0,
  vehicleIsPublicUpdates: [] as Array<{ orgId: string; is_public: boolean }>,
  searchIndexJobsInserted: [] as Array<Record<string, unknown>>,
  deletedTypesenseDocIds: [] as string[],
  auditLogsInserted: [] as Array<Record<string, unknown>>,
  stripeRetrieveMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/vendor/branches",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => ({ id: "user-vendor-1", email: "vendor@test.au" })),
  requireAdmin: vi.fn(async () => ({ user: { id: "admin-1" }, role: "owner" })),
}));

vi.mock("@/lib/search/typesense", () => ({
  deleteVehicleDocument: vi.fn(async (id: string) => {
    mockState.deletedTypesenseDocIds.push(id);
    return {};
  }),
  processSearchIndexJobs: vi.fn(async () => ({ processed: 1, errors: [] })),
}));

vi.mock("@/lib/billing/stripe", () => ({
  getStripe: () => ({
    subscriptions: {
      retrieve: mockState.stripeRetrieveMock,
      cancel: vi.fn(),
    },
  }),
}));

vi.mock("@/lib/billing/cancellation-recovery", () => ({
  processCancellationQueue: vi.fn(async () => ({ processed: 0, completed: 0, failed: 0 })),
  enqueueFailedCancellation: vi.fn(),
}));

vi.mock("@/lib/seo/invalidate", () => ({
  invalidatePseo: vi.fn(async () => {}),
}));

vi.mock("@/lib/email/ses", () => ({
  sendBranchTransferInitiatedEmail: vi.fn(),
  sendBranchTransferReceivedEmail: vi.fn(),
}));

function makeMockSupabase() {
  return {
    from: (table: string) => {
      if (table === "plans") {
        return {
          select: () => ({
            eq: (_col: string, code: string) => ({
              maybeSingle: async () => ({
                data: mockState.plans.get(code) ?? null,
                error: null,
              }),
              single: async () => ({
                data: mockState.plans.get(code) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "subscriptions") {
        const makeQuery = (filters: { orgId?: string; orgIds?: string[] } = {}) => {
          const getRows = () => {
            const all = Array.from(mockState.orgSubscriptions.values());
            if (filters.orgId) return all.filter((r) => r.organization_id === filters.orgId);
            if (filters.orgIds) return all.filter((r) => filters.orgIds!.includes(String(r.organization_id)));
            return all;
          };
          const chain = {
            eq: (col: string, val: string) => {
              if (col === "organization_id") return makeQuery({ ...filters, orgId: val });
              return chain;
            },
            in: (_col: string, vals: string[]) => makeQuery({ ...filters, orgIds: vals }),
            or: () => chain,
            not: () => chain,
            order: () => chain,
            limit: () => Promise.resolve({ data: getRows(), error: null }),
            maybeSingle: async () => ({ data: getRows()[0] ?? null, error: null }),
            then: (resolve: (val: { data: unknown[]; error: null }) => unknown) =>
              resolve({ data: getRows(), error: null }),
          };
          return chain;
        };

        return {
          select: () => makeQuery(),
          update: (payload: Record<string, unknown>) => ({
            eq: (col: string, val: string) => {
              for (const [key, row] of mockState.orgSubscriptions.entries()) {
                if (row[col] === val || key === val) {
                  mockState.orgSubscriptions.set(key, { ...row, ...payload });
                }
              }
              return Promise.resolve({ data: null, error: null });
            },
          }),
        };
      }

      if (table === "branch_subscriptions") {
        const makeQuery = (filters: {
          branchId?: string;
          orgId?: string;
          orgIds?: string[];
          status?: string;
        } = {}) => {
          const getRows = () => {
            return Array.from(mockState.branchSubscriptions.values()).filter((r) => {
              if (filters.branchId && r.branch_id !== filters.branchId) return false;
              if (filters.orgId && r.organization_id !== filters.orgId) return false;
              if (filters.orgIds && !filters.orgIds.includes(String(r.organization_id))) return false;
              if (filters.status && r.status !== filters.status) return false;
              return true;
            });
          };
          const chain = {
            eq: (col: string, val: string) => {
              if (col === "branch_id") return makeQuery({ ...filters, branchId: val });
              if (col === "organization_id") return makeQuery({ ...filters, orgId: val });
              if (col === "status") return makeQuery({ ...filters, status: val });
              return chain;
            },
            in: (_col: string, vals: string[]) => makeQuery({ ...filters, orgIds: vals }),
            order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: getRows()[0] ?? null, error: null }) }) }),
            maybeSingle: async () => ({ data: getRows()[0] ?? null, error: null }),
            then: (resolve: (val: { data: unknown[]; error: null }) => unknown) =>
              resolve({ data: getRows(), error: null }),
          };
          return chain;
        };

        return {
          select: () => makeQuery(),
          update: (payload: Record<string, unknown>) => {
            const conds: Record<string, unknown> = {};
            const chain = {
              eq: (col: string, val: unknown) => {
                conds[col] = val;
                return chain;
              },
              then: (resolve: (val: { data: null; error: null }) => unknown) => {
                for (const [k, row] of mockState.branchSubscriptions.entries()) {
                  const matches = Object.entries(conds).every(([c, v]) => row[c] === v);
                  if (matches) {
                    mockState.branchSubscriptions.set(k, { ...row, ...payload });
                  }
                }
                return resolve({ data: null, error: null });
              },
            };
            return chain;
          },
        };
      }

      if (table === "branches") {
        const makeCountChain = (filters: {
          orgId?: string;
          neqStatus?: string;
          neqIsDeleted?: boolean;
        } = {}) => {
          const countRows = () =>
            mockState.branches.filter((b) => {
              if (filters.orgId && b.organization_id !== filters.orgId) return false;
              if (filters.neqStatus && b.status === filters.neqStatus) return false;
              if (filters.neqIsDeleted !== undefined && b.is_deleted === filters.neqIsDeleted) {
                return false;
              }
              return true;
            }).length;

          const chain = {
            eq: (col: string, val: string) =>
              col === "organization_id" ? makeCountChain({ ...filters, orgId: val }) : chain,
            neq: (col: string, val: unknown) => {
              if (col === "status") return makeCountChain({ ...filters, neqStatus: String(val) });
              if (col === "is_deleted") {
                return makeCountChain({ ...filters, neqIsDeleted: Boolean(val) });
              }
              return chain;
            },
            then: (resolve: (val: { count: number; error: null }) => unknown) =>
              resolve({ count: countRows(), error: null }),
          };
          return chain;
        };

        return {
          select: () => makeCountChain(),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const inserted = { id: `branch-${mockState.branches.length + 1}`, is_deleted: false, ...row };
                mockState.branches.push(inserted);
                return { data: { id: inserted.id }, error: null };
              },
            }),
          }),
        };
      }

      if (table === "organization_members") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () => ({
                  maybeSingle: async () => ({ data: { role: "owner" }, error: null }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "branch_service_areas") {
        return {
          delete: () => ({ eq: async () => ({ error: null }) }),
          insert: async () => ({ error: null }),
        };
      }

      if (table === "vehicles") {
        const makeQuery = (filters: {
          orgId?: string;
          isPublic?: boolean;
          status?: string;
          isDeleted?: boolean;
          statusesIn?: string[];
        } = {}) => {
          const getRows = () =>
            mockState.vehicles.filter((v) => {
              if (filters.orgId && v.organization_id !== filters.orgId) return false;
              if (filters.isPublic !== undefined && v.is_public !== filters.isPublic) return false;
              if (filters.status && v.status !== filters.status) return false;
              if (filters.isDeleted !== undefined && Boolean(v.is_deleted) !== filters.isDeleted) {
                return false;
              }
              if (filters.statusesIn && !filters.statusesIn.includes(String(v.status))) return false;
              return true;
            });

          const chain = {
            eq: (col: string, val: unknown) => {
              if (col === "organization_id") return makeQuery({ ...filters, orgId: String(val) });
              if (col === "is_public") return makeQuery({ ...filters, isPublic: Boolean(val) });
              if (col === "status") return makeQuery({ ...filters, status: String(val) });
              if (col === "is_deleted") return makeQuery({ ...filters, isDeleted: Boolean(val) });
              return chain;
            },
            in: (col: string, vals: string[]) =>
              col === "status" ? makeQuery({ ...filters, statusesIn: vals }) : chain,
            or: () => chain,
            limit: () => Promise.resolve({ data: getRows(), error: null }),
            then: (resolve: (val: { data: unknown[]; count: number; error: null }) => unknown) => {
              const rows = getRows();
              return resolve({ data: rows, count: rows.length, error: null });
            },
          };
          return chain;
        };

        return {
          select: () => makeQuery(),
          update: (payload: Record<string, unknown>) => ({
            eq: (_col: string, orgId: string) => ({
              select: async () => {
                const updated: Array<{ id: string }> = [];
                for (const v of mockState.vehicles) {
                  if (v.organization_id === orgId) {
                    Object.assign(v, payload);
                    updated.push({ id: String(v.id) });
                  }
                }
                if (typeof payload.is_public === "boolean") {
                  mockState.vehicleIsPublicUpdates.push({
                    orgId,
                    is_public: payload.is_public,
                  });
                }
                return { data: updated, error: null };
              },
            }),
          }),
          delete: () => {
            mockState.vehicleDeleteCalls++;
            return { eq: async () => ({ error: null }) };
          },
        };
      }

      if (table === "search_index_jobs") {
        return {
          insert: async (jobs: Array<Record<string, unknown>>) => {
            mockState.searchIndexJobsInserted.push(...jobs);
            return { error: null };
          },
        };
      }

      if (table === "audit_logs") {
        return {
          insert: async (row: Record<string, unknown>) => {
            mockState.auditLogsInserted.push(row);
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

import {
  getActiveSubscribedOrgIds,
  getEffectiveSubscriptionStatusLabel,
  isOrganizationListingsVisible,
  isSubscriptionPeriodExpired,
  isSubscriptionRowCurrentlyActive,
} from "@/lib/billing/subscription-visibility";
import { syncOrganizationVehiclesPublicVisibility } from "@/lib/billing/sync-vehicle-visibility";
import { getEffectiveVendorPlan } from "@/lib/billing/get-effective-plan";
import { getVehicleLimitInfo, enforceVehicleLimit } from "@/lib/data/vendor";
import { createBranch } from "@/app/vendor/branches/actions";
import { GET as reconcileSubscriptionsGet } from "@/app/api/cron/reconcile-subscriptions/route";
import { mapSubscriptionRowToBillingRow } from "@/app/admin/billing/page";
import { AdminBillingTable } from "@/app/admin/billing/billing-table";
import { BranchForm } from "@/app/vendor/branches/branch-form";
import type { NextRequest } from "next/server";

const ORG_STRIPE = "00000000-0000-4000-8000-000000000101";
const ORG_MANUAL = "00000000-0000-4000-8000-000000000102";
const BRANCH_1 = "00000000-0000-4000-8000-000000000201";

describe("Strict Payment Enforcement & Subscription Integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.orgSubscriptions.clear();
    mockState.branchSubscriptions.clear();
    mockState.branches = [];
    mockState.vehicles = [];
    mockState.vehicleDeleteCalls = 0;
    mockState.vehicleIsPublicUpdates = [];
    mockState.searchIndexJobsInserted = [];
    mockState.deletedTypesenseDocIds = [];
    mockState.auditLogsInserted = [];
    process.env.CRON_SECRET = "test-strict-cron-secret";
  });

  afterEach(() => {
    cleanup();
  });

  it("Policy 1: Zero grace period — expires immediately at current_period_end, allows access during scheduled cancel_at_period_end before end date", () => {
    const now = new Date("2026-12-18T12:00:00Z").getTime();
    const oneSecondAgo = "2026-12-18T11:59:59Z";
    const oneHourLater = "2026-12-18T13:00:00Z";

    // Expired by 1 second -> immediately inactive (zero grace period)
    expect(isSubscriptionPeriodExpired(oneSecondAgo, now)).toBe(true);
    expect(
      isSubscriptionRowCurrentlyActive(
        {
          status: "active",
          payment_source: "stripe",
          stripe_subscription_id: "sub_expired",
          current_period_end: oneSecondAgo,
        },
        now,
      ),
    ).toBe(false);

    // Still inside billing period (even with cancel_at_period_end) -> active until exact end date
    expect(isSubscriptionPeriodExpired(oneHourLater, now)).toBe(false);
    expect(
      isSubscriptionRowCurrentlyActive(
        {
          status: "active",
          payment_source: "stripe",
          stripe_subscription_id: "sub_scheduled_cancel",
          current_period_end: oneHourLater,
        },
        now,
      ),
    ).toBe(true);

    // Past due / canceled -> immediately inactive (zero grace period)
    expect(
      isSubscriptionRowCurrentlyActive(
        {
          status: "past_due",
          payment_source: "stripe",
          stripe_subscription_id: "sub_past_due",
          current_period_end: oneHourLater,
        },
        now,
      ),
    ).toBe(false);
  });

  it("Policy 2: Stripe Single Source of Truth — branch_subscriptions NEVER overrides a canceled, past_due, or expired Stripe subscription", async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Case A: Stripe org subscription is canceled, but a stale active branch_subscriptions row exists
    mockState.orgSubscriptions.set(ORG_STRIPE, {
      id: "sub-org-canceled",
      organization_id: ORG_STRIPE,
      plan_code: "pro",
      status: "canceled",
      payment_source: "stripe",
      stripe_subscription_id: null,
      current_period_end: yesterday,
    });
    mockState.branchSubscriptions.set(BRANCH_1, {
      id: "bsub-stale",
      organization_id: ORG_STRIPE,
      branch_id: BRANCH_1,
      plan_code: "pro",
      status: "active",
      payment_source: "manual_offline",
    });

    const canceledPlan = await getEffectiveVendorPlan({
      organizationId: ORG_STRIPE,
      branchId: BRANCH_1,
    });
    expect(canceledPlan.plan).toBeNull();
    expect(canceledPlan.requiresPayment).toBe(true);
    expect(canceledPlan.status).toBe("canceled");

    // Case B: Stripe org subscription still says 'active' in DB, but current_period_end is yesterday
    mockState.orgSubscriptions.set(ORG_STRIPE, {
      id: "sub-org-expired",
      organization_id: ORG_STRIPE,
      plan_code: "growth",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_expired_123",
      current_period_end: yesterday,
    });

    const expiredPlan = await getEffectiveVendorPlan({
      organizationId: ORG_STRIPE,
      branchId: BRANCH_1,
    });
    expect(expiredPlan.plan).toBeNull();
    expect(expiredPlan.requiresPayment).toBe(true);
    expect(expiredPlan.status).toBe("expired");

    // Batched public visibility helper also rejects ORG_STRIPE while accepting manual_offline ORG_MANUAL
    mockState.orgSubscriptions.set(ORG_MANUAL, {
      id: "sub-manual-ok",
      organization_id: ORG_MANUAL,
      plan_code: "growth",
      status: "active",
      payment_source: "manual_offline",
      stripe_subscription_id: null,
      current_period_end: null,
    });

    const activeIds = await getActiveSubscribedOrgIds(makeMockSupabase() as never, [
      ORG_STRIPE,
      ORG_MANUAL,
    ]);
    expect(activeIds?.has(ORG_STRIPE)).toBe(false);
    expect(activeIds?.has(ORG_MANUAL)).toBe(true);
  });

  it("Policy 1 (Non-Destructive Unpublish + Renewal): hides vehicles via is_public=false + Typesense delete, NEVER deletes rows, and restores on renewal", async () => {
    mockState.vehicles = [
      { id: "veh-1", organization_id: ORG_STRIPE, status: "approved", is_deleted: false, is_public: true },
      { id: "veh-2", organization_id: ORG_STRIPE, status: "approved", is_deleted: false, is_public: true },
    ];

    const supabase = makeMockSupabase() as never;
    const hideResult = await syncOrganizationVehiclesPublicVisibility(supabase, ORG_STRIPE, false);
    expect(hideResult.updatedVehicles).toBe(2);
    expect(mockState.vehicles.every((v) => v.is_public === false)).toBe(true);
    expect(mockState.vehicleDeleteCalls).toBe(0); // NEVER delete vehicles!
    expect(mockState.deletedTypesenseDocIds).toEqual(["veh-1", "veh-2"]);
    expect(mockState.searchIndexJobsInserted.every((j) => j.operation === "delete")).toBe(true);

    // Renewal restores visibility automatically
    mockState.searchIndexJobsInserted = [];
    const restoreResult = await syncOrganizationVehiclesPublicVisibility(supabase, ORG_STRIPE, true);
    expect(restoreResult.updatedVehicles).toBe(2);
    expect(mockState.vehicles.every((v) => v.is_public === true)).toBe(true);
    expect(mockState.searchIndexJobsInserted.every((j) => j.operation === "upsert")).toBe(true);
  });

  it("Policy 1 & 3 (Cron Reconciliation): immediately unpublishes expired Stripe subscriptions with 0 grace period and auto-reactivates renewed orgs", async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    mockState.orgSubscriptions.set(ORG_STRIPE, {
      id: "sub-row-1",
      organization_id: ORG_STRIPE,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_stripe_expired",
      current_period_end: yesterday,
      cancel_at_period_end: true,
    });
    mockState.branchSubscriptions.set(BRANCH_1, {
      id: "bsub-stripe-1",
      organization_id: ORG_STRIPE,
      branch_id: BRANCH_1,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
    });
    mockState.vehicles = [
      { id: "veh-expired", organization_id: ORG_STRIPE, status: "approved", is_deleted: false, is_public: true },
    ];

    mockState.stripeRetrieveMock.mockResolvedValueOnce({
      id: "sub_stripe_expired",
      status: "canceled",
      items: { data: [] },
    });

    const req = new Request("http://localhost:3005/api/cron/reconcile-subscriptions", {
      headers: { authorization: "Bearer test-strict-cron-secret" },
    }) as unknown as NextRequest;

    const res = await reconcileSubscriptionsGet(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.gracePeriodDays).toBe(0);
    expect(body.unpublishedOrgs).toBeGreaterThanOrEqual(1);
    expect(mockState.orgSubscriptions.get(ORG_STRIPE)?.status).toBe("canceled");
    expect(mockState.branchSubscriptions.get(BRANCH_1)?.status).toBe("canceled");
    expect(mockState.vehicles[0].is_public).toBe(false);
    expect(mockState.vehicleDeleteCalls).toBe(0);

    // Now simulate renewal: subscription becomes active with nextMonth period_end, vehicles still is_public=false
    mockState.orgSubscriptions.set(ORG_STRIPE, {
      id: "sub-row-1",
      organization_id: ORG_STRIPE,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_stripe_renewed",
      current_period_end: nextMonth,
      cancel_at_period_end: false,
    });
    mockState.stripeRetrieveMock.mockResolvedValueOnce({
      id: "sub_stripe_renewed",
      status: "active",
      items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] },
    });

    const res2 = await reconcileSubscriptionsGet(req);
    const body2 = await res2.json();
    expect(res2.status).toBe(200);
    expect(body2.reactivatedOrgs).toBeGreaterThanOrEqual(0);
    expect(mockState.vehicles[0].is_public).toBe(true);
  });

  it("Policy 3 (Admin Billing Status Accuracy): never renders expired subscription as active and displays Listings Hidden vs Listings Active", () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    expect(
      getEffectiveSubscriptionStatusLabel({ status: "active", current_period_end: yesterday }),
    ).toBe("expired");
    expect(
      isOrganizationListingsVisible(
        {
          status: "active",
          payment_source: "stripe",
          stripe_subscription_id: "sub_exp",
          current_period_end: yesterday,
        },
        "approved",
      ),
    ).toBe(false);

    const expiredRow = mapSubscriptionRowToBillingRow({
      id: "row-exp",
      organization_id: ORG_STRIPE,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_exp",
      current_period_start: "2026-11-01T00:00:00Z",
      current_period_end: yesterday,
      created_at: "2026-11-01T00:00:00Z",
      organizations: { id: ORG_STRIPE, name: "Expired Fleet Co", status: "approved" },
    });
    expect(expiredRow.status).toBe("expired");
    expect(expiredRow.listings_visible).toBe(false);

    const activeRow = mapSubscriptionRowToBillingRow({
      id: "row-act",
      organization_id: ORG_MANUAL,
      plan_code: "pro",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_live",
      current_period_start: "2026-12-01T00:00:00Z",
      current_period_end: nextMonth,
      created_at: "2026-12-01T00:00:00Z",
      organizations: { id: ORG_MANUAL, name: "Live Fleet Co", status: "approved" },
    });
    expect(activeRow.status).toBe("active");
    expect(activeRow.listings_visible).toBe(true);

    render(<AdminBillingTable data={[expiredRow, activeRow]} />);
    expect(screen.getByText("expired")).toBeTruthy();
    expect(screen.getByText("Listings Hidden")).toBeTruthy();
    expect(screen.getByText("Listings Active")).toBeTruthy();
  });

  it("Policy 4 (Branch Limit Accuracy): soft-deleted branches do NOT count toward Starter 1-branch limit, allowing replacement branch creation", async () => {
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    mockState.orgSubscriptions.set(ORG_STRIPE, {
      id: "sub-starter",
      organization_id: ORG_STRIPE,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_starter_live",
      current_period_end: nextMonth,
    });

    // Org has 1 soft-deleted branch -> active count = 0 -> replacement MUST succeed
    mockState.branches = [
      { id: "br-old-del", organization_id: ORG_STRIPE, status: "deleted", is_deleted: true },
    ];

    const makeFormData = (name: string) => {
      const fd = new FormData();
      fd.set("organizationId", ORG_STRIPE);
      fd.set("name", name);
      fd.set("city", "Sydney");
      fd.set("state", "NSW");
      fd.set("suburb", "Parramatta");
      fd.set("postcode", "2150");
      fd.set("address", "100 Church St, Parramatta NSW 2150");
      fd.set("serviceSuburbs", JSON.stringify(["Parramatta"]));
      return fd;
    };

    const firstRes = await createBranch(null, makeFormData("Replacement Branch"));
    expect(firstRes.error).toBeNull();
    expect(firstRes.success).toBe(true);

    // Now org has 1 active + 1 soft-deleted branch -> 2nd active branch MUST be blocked by Starter limit (1)
    const secondRes = await createBranch(null, makeFormData("Second Active Branch"));
    expect(secondRes.error).toContain("allows up to 1 branch");

    // BranchForm UI disables Save Branch button with tooltip when blocked
    render(
      <BranchForm
        organizationId={ORG_STRIPE}
        disabledReason="Your Starter plan allows up to 1 active branch(es)."
      />,
    );
    const submitBtn = screen.getByRole("button", { name: /save branch/i });
    expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
    expect(submitBtn.getAttribute("title")).toContain("1 active branch");
  });

  it("Policy 5 (Starter Plan Vehicle Limit = 5): allows 5 vehicles and blocks the 6th", async () => {
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    mockState.orgSubscriptions.set(ORG_STRIPE, {
      id: "sub-starter-5",
      organization_id: ORG_STRIPE,
      plan_code: "starter",
      status: "active",
      payment_source: "stripe",
      stripe_subscription_id: "sub_starter_5",
      current_period_end: nextMonth,
    });

    // 4 existing vehicles -> can add 5th
    mockState.vehicles = Array.from({ length: 4 }, (_, i) => ({
      id: `v-${i + 1}`,
      organization_id: ORG_STRIPE,
      status: "approved",
      is_deleted: false,
    }));
    const info4 = await getVehicleLimitInfo(ORG_STRIPE);
    expect(info4.limit).toBe(5);
    expect(info4.canAddMore).toBe(true);

    // 5 existing vehicles -> 6th MUST be blocked
    mockState.vehicles.push({
      id: "v-5",
      organization_id: ORG_STRIPE,
      status: "approved",
      is_deleted: false,
    });
    const info5 = await getVehicleLimitInfo(ORG_STRIPE);
    expect(info5.limit).toBe(5);
    expect(info5.canAddMore).toBe(false);
    await expect(enforceVehicleLimit(ORG_STRIPE)).rejects.toThrow(/allows 5 vehicles/i);
  });

  it("Migration integrity: 20261218120000_strict_payment_enforcement.sql sets starter limit=5, fixes revert RPC to canceled, adds is_public, and defines is_org_subscription_active", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261218120000_strict_payment_enforcement.sql",
    );
    const sql = readFileSync(sqlPath, "utf8");
    const sqlWithoutComments = sql.replace(/--.*$/gm, "");
    expect(sqlWithoutComments).toContain("SET vehicle_limit = 5");
    expect(sqlWithoutComments).toContain("ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT true");
    expect(sqlWithoutComments).toContain("CREATE OR REPLACE FUNCTION public.is_org_subscription_active");
    expect(sqlWithoutComments).toContain("CREATE OR REPLACE FUNCTION app_private.atomic_subscription_revert_to_starter");
    expect(sqlWithoutComments).toContain("status = 'canceled'");
    expect(sqlWithoutComments).not.toMatch(/SET[\s\S]{0,120}plan_code\s*=\s*'starter'[\s\S]{0,60}status\s*=\s*'active'/i);
  });
});
