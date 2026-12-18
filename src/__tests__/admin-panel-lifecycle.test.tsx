// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";

const ADMIN_ID = "99999999-9999-4999-8999-999999999999";
const ORG_ID = "10000000-0000-4000-8000-000000000001";
const BRANCH_ACTIVE_ID = "b0000000-0000-4000-8000-000000000001";
const BRANCH_EMPTY_ID = "b0000000-0000-4000-8000-000000000002";
const VEHICLE_ID = "c0000000-0000-4000-8000-000000000001";

const mockAuthState = {
  isAdmin: true,
  isOwner: true,
};

const mockDb = {
  plans: new Map<string, { code: string; name: string; vehicle_limit: number | null }>(),
  organizations: new Map<string, Record<string, unknown>>(),
  branches: new Map<string, Record<string, unknown>>(),
  vehicles: new Map<string, Record<string, unknown>>(),
  branch_subscriptions: new Map<string, Record<string, unknown>>(),
  subscriptions: [] as Array<Record<string, unknown>>,
  admin_action_logs: [] as Array<Record<string, unknown>>,
  search_index_jobs: [] as Array<Record<string, unknown>>,
  hardDeleteCalled: false,
  rpcMode: "ok" as "ok" | "missing",
  failBranchInsert: false,
};

const mockDeleteVehicleDocument = vi.fn(
  async (vehicleId: string) => ({ deleted: Boolean(vehicleId) }),
);

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/security/auth", () => ({
  requireAdminRole: vi.fn(async () => {
    if (!mockAuthState.isAdmin) {
      throw new Error("NEXT_REDIRECT");
    }
    return { id: ADMIN_ID, email: "superadmin@hirecar.com.au" };
  }),
  requireOwnerOrSuperAdmin: vi.fn(async () => {
    if (!mockAuthState.isAdmin || !mockAuthState.isOwner) {
      throw new Error("NEXT_REDIRECT:/admin?error=owner_only");
    }
    return { id: ADMIN_ID, email: "superadmin@hirecar.com.au" };
  }),
}));

vi.mock("@/lib/seo/vehicle-invalidation", () => ({
  invalidatePseoForVehicle: vi.fn(async () => {}),
}));

vi.mock("@/lib/search/typesense", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/search/typesense")>();
  return {
    ...actual,
    deleteVehicleDocument: (...args: Parameters<typeof actual.deleteVehicleDocument>) =>
      mockDeleteVehicleDocument(...args),
    processSearchIndexJobs: vi.fn(async () => ({ processed: 0, errors: [] })),
  };
});

function createMockSupabase() {
  return {
    async rpc(fnName: string, params: Record<string, unknown>) {
      if (fnName === "admin_create_vendor_and_branch") {
        if (mockDb.rpcMode === "missing") {
          return {
            data: null,
            error: { code: "PGRST202", message: "Could not find the function" },
          };
        }
        const plan = mockDb.plans.get(String(params.p_plan_code));
        if (!plan) {
          return {
            data: null,
            error: { code: "P0001", message: `Plan "${params.p_plan_code}" does not exist` },
          };
        }
        const orgId = "30000000-0000-4000-8000-000000000001";
        const branchId = "b0000000-0000-4000-8000-000000000099";
        const subId = "s0000000-0000-4000-8000-000000000099";
        mockDb.organizations.set(orgId, {
          id: orgId,
          name: params.p_org_name,
          slug: params.p_org_slug,
          abn: params.p_org_abn,
          billing_email: params.p_org_billing_email,
          status: params.p_org_status,
        });
        mockDb.branches.set(branchId, {
          id: branchId,
          organization_id: orgId,
          name: params.p_branch_name,
          city: params.p_branch_city,
          state: params.p_branch_state,
          address: params.p_branch_address,
          status: params.p_branch_status,
        });
        mockDb.branch_subscriptions.set(branchId, {
          id: subId,
          branch_id: branchId,
          organization_id: orgId,
          plan_code: plan.code,
          status: "active",
          payment_source: "manual_offline",
          assigned_by_admin_id: params.p_admin_user_id,
        });
        mockDb.admin_action_logs.push({
          admin_user_id: params.p_admin_user_id,
          target_type: "organization",
          target_id: orgId,
          action: "vendor_branch_create",
          previous_state: {},
          new_state: { plan_code: plan.code, payment_source: "manual_offline" },
        });
        return {
          data: {
            organization_id: orgId,
            organization_slug: params.p_org_slug,
            branch_id: branchId,
            branch_subscription_id: subId,
            plan_code: plan.code,
            plan_name: plan.name,
            payment_source: "manual_offline",
          },
          error: null,
        };
      }
      return { data: null, error: { code: "PGRST202", message: "Unknown RPC" } };
    },
    from(table: string) {
      if (table === "organizations") {
        return {
          select: () => ({
            eq: (col: string, val: string) => ({
              maybeSingle: async () => {
                const found = Array.from(mockDb.organizations.values()).find(
                  (o) => o[col] === val,
                );
                return { data: found ?? null, error: null };
              },
            }),
          }),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const id = "30000000-0000-4000-8000-000000000002";
                const record = { id, ...row };
                mockDb.organizations.set(id, record);
                return { data: record, error: null };
              },
            }),
          }),
          delete: () => ({
            eq: async (_col: string, id: string) => {
              mockDb.organizations.delete(id);
              return { error: null };
            },
          }),
        };
      }
      if (table === "plans") {
        return {
          select: () => ({
            eq: (_col: string, code: string) => ({
              maybeSingle: async () => ({
                data: mockDb.plans.get(code) ?? null,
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
                data: mockDb.branches.get(id) ?? null,
                error: null,
              }),
            }),
          }),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                if (mockDb.failBranchInsert) {
                  return { data: null, error: { message: "Simulated branch insert error" } };
                }
                const id = "b0000000-0000-4000-8000-000000000088";
                const record = { id, ...row };
                mockDb.branches.set(id, record);
                return { data: record, error: null };
              },
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, id: string) => {
              const existing = mockDb.branches.get(id);
              if (existing) {
                mockDb.branches.set(id, { ...existing, ...patch });
              }
              return { error: null };
            },
          }),
          delete: () => {
            mockDb.hardDeleteCalled = true;
            throw new Error("Hard delete on branches is forbidden — use soft delete!");
          },
        };
      }

      if (table === "vehicles") {
        const makeQuery = () => {
          const filters: Array<(v: Record<string, unknown>) => boolean> = [];
          let isHeadCount = false;
          const chain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              if (col === "organizations.status") {
                filters.push((v) => {
                  const org = v.organizations as { status?: string } | undefined;
                  return org?.status === val;
                });
              } else if (col === "branches.status") {
                filters.push((v) => {
                  const br = v.branches as { status?: string } | undefined;
                  return br?.status === val;
                });
              } else {
                filters.push((v) => v[col] === val);
              }
              return chain;
            },
            ilike: (col: string, val: string) => {
              filters.push((v) => String(v[col] ?? "").toLowerCase() === val.toLowerCase());
              return chain;
            },
            in: (col: string, vals: unknown[]) => {
              filters.push((v) => vals.includes(v[col]));
              return chain;
            },
            limit: () => chain,
            maybeSingle: async () => {
              const rows = Array.from(mockDb.vehicles.values()).filter((v) =>
                filters.every((fn) => fn(v)),
              );
              return { data: rows[0] ?? null, error: null };
            },
            then: (resolve: (value: unknown) => void) => {
              const rows = Array.from(mockDb.vehicles.values()).filter((v) =>
                filters.every((fn) => fn(v)),
              );
              if (isHeadCount) {
                resolve({ count: rows.length, data: null, error: null });
              } else {
                resolve({ data: rows, error: null });
              }
            },
          };
          return {
            select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
              isHeadCount = Boolean(opts?.head);
              return chain;
            },
          };
        };

        return {
          ...makeQuery(),
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, id: string) => {
              const existing = mockDb.vehicles.get(id);
              if (existing) {
                mockDb.vehicles.set(id, { ...existing, ...patch });
              }
              return { error: null };
            },
          }),
          delete: () => {
            mockDb.hardDeleteCalled = true;
            throw new Error("Hard delete on vehicles is forbidden — use soft delete!");
          },
        };
      }

      if (table === "branch_subscriptions") {
        return {
          select: () => {
            const filters: Array<(r: Record<string, unknown>) => boolean> = [];
            const chain: Record<string, unknown> = {
              eq: (col: string, val: unknown) => {
                filters.push((r) => r[col] === val);
                return chain;
              },
              maybeSingle: async () => {
                const rows = Array.from(mockDb.branch_subscriptions.values()).filter((r) =>
                  filters.every((fn) => fn(r)),
                );
                return { data: rows[0] ?? null, error: null };
              },
            };
            return chain;
          },
          upsert: async (row: Record<string, unknown>) => {
            mockDb.branch_subscriptions.set(String(row.branch_id), {
              id: `bsub-${row.branch_id}`,
              ...row,
            });
            return { error: null };
          },
        };
      }

      if (table === "subscriptions") {
        return {
          select: () => {
            const filters: Array<(r: Record<string, unknown>) => boolean> = [];
            const chain: Record<string, unknown> = {
              eq: (col: string, val: unknown) => {
                filters.push((r) => r[col] === val);
                return chain;
              },
              order: () => chain,
              limit: () => chain,
              maybeSingle: async () => {
                const rows = mockDb.subscriptions.filter((r) => filters.every((fn) => fn(r)));
                return { data: rows[0] ?? null, error: null };
              },
            };
            return chain;
          },
          upsert: async (row: Record<string, unknown>) => {
            const idx = mockDb.subscriptions.findIndex(
              (r) => r.organization_id === row.organization_id,
            );
            if (idx >= 0) {
              mockDb.subscriptions[idx] = { ...mockDb.subscriptions[idx], ...row };
            } else {
              mockDb.subscriptions.push({ id: `sub-${row.organization_id}`, ...row });
            }
            return { error: null };
          },
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, val: unknown) => {
              for (const sub of mockDb.subscriptions) {
                if (sub[_col] === val) Object.assign(sub, patch);
              }
              return { error: null };
            },
          }),
          insert: async (row: Record<string, unknown>) => {
            mockDb.subscriptions.push({ id: `sub-${row.organization_id}`, ...row });
            return { error: null };
          },
        };
      }

      if (table === "admin_action_logs") {
        return {
          insert: async (row: Record<string, unknown>) => {
            mockDb.admin_action_logs.push(row);
            return { error: null };
          },
        };
      }

      if (table === "search_index_jobs") {
        return {
          insert: (rows: Record<string, unknown> | Array<Record<string, unknown>>) => {
            const arr = Array.isArray(rows) ? rows : [rows];
            mockDb.search_index_jobs.push(...arr);
            return Promise.resolve({ error: null });
          },
        };
      }

      if (table === "vehicle_images" || table === "reviews") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          update: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          limit: () => chain,
          then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
        };
        return chain;
      }

      return {
        select: () => Promise.resolve({ data: [], error: null }),
        insert: () => Promise.resolve({ error: null }),
      };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => createMockSupabase(),
}));

import {
  assignBranchPlanAction,
  createVendorAndBranchAction,
  updateBranchStatusAction,
  updateVehicleStatusAction,
  softDeleteVehicleAction,
} from "@/app/admin/lifecycle-actions";
import { getCachedVehicleDetails, getCachedVehicleMetadata } from "@/lib/data/public";
import { searchVehicles } from "@/lib/search/typesense";
import { AdminVendorsTable } from "@/app/admin/vendors/vendors-table";
import { AdminSubscriptionsClient } from "@/app/admin/subscriptions/subscriptions-client";
import { CreateVendorBranchModal } from "@/app/admin/subscriptions/create-vendor-branch-modal";
import { AdminListingsTable } from "@/app/admin/listings/listings-table";

describe("Superadmin Panel — Branch Lifecycle, Dynamic Plan Assignment, Vehicle Moderation & Public Visibility", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockAuthState.isAdmin = true;
    mockAuthState.isOwner = true;
    mockDb.hardDeleteCalled = false;
    mockDb.rpcMode = "ok";
    mockDb.failBranchInsert = false;
    mockDb.plans.clear();
    mockDb.organizations.clear();
    mockDb.branches.clear();
    mockDb.vehicles.clear();
    mockDb.branch_subscriptions.clear();
    mockDb.subscriptions = [];
    mockDb.admin_action_logs = [];
    mockDb.search_index_jobs = [];

    mockDb.plans.set("starter", { code: "starter", name: "Starter", vehicle_limit: 10 });
    mockDb.plans.set("growth", { code: "growth", name: "Growth", vehicle_limit: 20 });
    mockDb.plans.set("pro", { code: "pro", name: "Pro", vehicle_limit: 50 });

    mockDb.branches.set(BRANCH_ACTIVE_ID, {
      id: BRANCH_ACTIVE_ID,
      organization_id: ORG_ID,
      name: "Sydney CBD Branch",
      city: "Sydney",
      state: "NSW",
      status: "approved",
    });

    mockDb.branches.set(BRANCH_EMPTY_ID, {
      id: BRANCH_EMPTY_ID,
      organization_id: "20000000-0000-4000-8000-000000000002",
      name: "Idle Branch",
      city: "Hobart",
      state: "TAS",
      status: "pending",
    });

    mockDb.subscriptions.push({
      id: "sub-1",
      organization_id: ORG_ID,
      plan_code: "starter",
      status: "active",
    });

    mockDb.vehicles.set(VEHICLE_ID, {
      id: VEHICLE_ID,
      slug: "2023-mercedes-c200-sydney",
      title: "2023 Mercedes-Benz C200 Sedan",
      make: "Mercedes-Benz",
      model: "C200",
      year: 2023,
      seats: 5,
      fuel: "Petrol",
      transmission: "Automatic",
      category: "Sedan",
      price_per_day_aud: 150,
      weekly_rate_aud: null,
      status: "approved",
      branch_id: BRANCH_ACTIVE_ID,
      organization_id: ORG_ID,
      suspended_at: null,
      organizations: { id: ORG_ID, name: "Sydney Prestige Cars", slug: "sydney-prestige", status: "approved", logo_url: null, verified_at: "2026-01-01" },
      branches: { id: BRANCH_ACTIVE_ID, name: "Sydney CBD Branch", city: "Sydney", state: "NSW", status: "approved" },
      vehicle_images: [],
      vehicle_features: [],
    });
  });

  describe("1. Security: Non-admin rejection across all Server Actions", () => {
    it("blocks non-admin users from triggering plan assignment, branch lifecycle, vehicle status, and soft delete", async () => {
      mockAuthState.isAdmin = false;

      const r1 = await assignBranchPlanAction(BRANCH_ACTIVE_ID, "pro");
      const r2 = await updateBranchStatusAction(BRANCH_ACTIVE_ID, "suspended");
      const r3 = await updateVehicleStatusAction(VEHICLE_ID, "suspended");
      const r4 = await softDeleteVehicleAction(VEHICLE_ID);

      for (const res of [r1, r2, r3, r4]) {
        expect(res.success).toBe(false);
        expect(res.message).toMatch(/unauthorized/i);
      }
      expect(mockDb.admin_action_logs).toHaveLength(0);
    });
  });

  describe("2. Input Validation & Edge Cases", () => {
    it("gracefully rejects invalid statuses, malformed UUIDs, and non-existent plans/IDs via Zod", async () => {
      const badStatus = await updateBranchStatusAction(
        BRANCH_ACTIVE_ID,
        "invalid_status" as never,
      );
      expect(badStatus.success).toBe(false);

      const badUuid = await updateVehicleStatusAction("not-a-uuid", "suspended");
      expect(badUuid.success).toBe(false);

      const missingPlan = await assignBranchPlanAction(BRANCH_ACTIVE_ID, "nonexistent_plan");
      expect(missingPlan.success).toBe(false);
      expect(missingPlan.message).toMatch(/does not exist/i);

      const missingBranch = await updateBranchStatusAction(
        "99999999-0000-4000-8000-000000000099",
        "approved",
      );
      expect(missingBranch.success).toBe(false);
      expect(missingBranch.message).toMatch(/not found/i);
    });
  });

  describe("3. Dynamic Plan Assignment & Idempotency", () => {
    it("assigns a database-validated plan to a branch, mirrors to subscriptions, logs to admin_action_logs, and handles idempotency", async () => {
      const first = await assignBranchPlanAction(BRANCH_ACTIVE_ID, "growth");
      expect(first.success).toBe(true);
      expect(first.data?.planCode).toBe("growth");
      expect(mockDb.branch_subscriptions.get(BRANCH_ACTIVE_ID)?.plan_code).toBe("growth");
      expect(mockDb.subscriptions.find((s) => s.organization_id === ORG_ID)).toMatchObject({
        plan_code: "growth",
        status: "active",
        payment_source: "manual_offline",
      });
      expect(mockDb.admin_action_logs).toHaveLength(2);
      expect(mockDb.admin_action_logs[0]).toMatchObject({
        admin_user_id: ADMIN_ID,
        target_type: "branch",
        target_id: BRANCH_ACTIVE_ID,
        action: "plan_assign",
      });
      expect(mockDb.admin_action_logs[1]).toMatchObject({
        admin_user_id: ADMIN_ID,
        target_type: "organization",
        target_id: ORG_ID,
        action: "plan_assign",
      });

      // Second identical call is idempotent (no duplicate log entry)
      const second = await assignBranchPlanAction(BRANCH_ACTIVE_ID, "growth");
      expect(second.success).toBe(true);
      expect(second.data?.idempotent).toBe(true);
      expect(mockDb.admin_action_logs).toHaveLength(2);
    });
  });

  describe("4. Branch Lifecycle & Active Vehicles/Subscriptions Delete Guard", () => {
    it("blocks deleting a branch with active vehicles/subscriptions and returns the exact warning", async () => {
      const res = await updateBranchStatusAction(BRANCH_ACTIVE_ID, "deleted");
      expect(res.success).toBe(false);
      expect(res.requiresConfirmation).toBe(true);
      expect(res.warning).toBe(
        "This branch has active vehicles/subscriptions. Please suspend or transfer them first.",
      );
      expect(mockDb.branches.get(BRANCH_ACTIVE_ID)?.status).toBe("approved");
      expect(mockDb.hardDeleteCalled).toBe(false);
      expect(mockDb.admin_action_logs).toHaveLength(0);
    });

    it("soft-deletes an idle branch without hard-deleting rows and logs to admin_action_logs", async () => {
      const res = await updateBranchStatusAction(BRANCH_EMPTY_ID, "deleted");
      expect(res.success).toBe(true);
      expect(mockDb.branches.get(BRANCH_EMPTY_ID)?.status).toBe("deleted");
      expect(mockDb.branches.get(BRANCH_EMPTY_ID)?.is_deleted).toBe(true);
      expect(mockDb.hardDeleteCalled).toBe(false);
      expect(mockDb.admin_action_logs).toHaveLength(1);
      expect(mockDb.admin_action_logs[0]).toMatchObject({
        target_type: "branch",
        target_id: BRANCH_EMPTY_ID,
        action: "delete",
      });
    });
  });

  describe("5. Vehicle Status Transitions, Soft Delete & Public Visibility Exclusion", () => {
    it("suspends and soft-deletes a vehicle, enqueues search delete jobs, preserves FK records, and excludes it from public search & SEO pages", async () => {
      // Suspend vehicle
      const suspendRes = await updateVehicleStatusAction(VEHICLE_ID, "suspended");
      expect(suspendRes.success).toBe(true);
      expect(mockDb.vehicles.get(VEHICLE_ID)?.status).toBe("suspended");
      expect(mockDb.search_index_jobs[0]).toMatchObject({
        vehicle_id: VEHICLE_ID,
        operation: "delete",
      });
      expect(mockDb.admin_action_logs[0]).toMatchObject({
        target_type: "vehicle",
        target_id: VEHICLE_ID,
        action: "status_change",
        previous_state: expect.objectContaining({ status: "approved" }),
        new_state: expect.objectContaining({ status: "suspended" }),
      });

      // Public search MUST exclude suspended vehicle
      const searchAfterSuspend = await searchVehicles("", {});
      expect(searchAfterSuspend.vehicles).toHaveLength(0);

      // Public SEO detail page MUST exclude suspended vehicle
      const detailAfterSuspend = await getCachedVehicleDetails("2023-mercedes-c200-sydney");
      expect(detailAfterSuspend).toBeNull();

      // Re-approve vehicle, then suspend its parent BRANCH -> SEO detail page & search MUST exclude it!
      await updateVehicleStatusAction(VEHICLE_ID, "approved");
      const veh = mockDb.vehicles.get(VEHICLE_ID)!;
      veh.branches = { ...(veh.branches as Record<string, unknown>), status: "suspended" };
      const detailWithSuspendedBranch = await getCachedVehicleDetails("2023-mercedes-c200-sydney");
      expect(detailWithSuspendedBranch).toBeNull();
      const searchWithSuspendedBranch = await searchVehicles("", {});
      expect(searchWithSuspendedBranch.vehicles).toHaveLength(0);

      // Soft delete vehicle -> never hard-deletes, marks status='deleted' & is_deleted=true
      const delRes = await softDeleteVehicleAction(VEHICLE_ID);
      expect(delRes.success).toBe(true);
      expect(mockDb.hardDeleteCalled).toBe(false);
      expect(mockDb.vehicles.get(VEHICLE_ID)?.status).toBe("deleted");
      expect(mockDb.vehicles.get(VEHICLE_ID)?.is_deleted).toBe(true);

      // Idempotent soft delete
      const delAgain = await softDeleteVehicleAction(VEHICLE_ID);
      expect(delAgain.success).toBe(true);
      expect(delAgain.data?.idempotent).toBe(true);
    });
  });

  describe("6. Admin Panel UI Components (Original Vendors Table, Subscriptions Plan UI & Vehicle Table)", () => {
    it("keeps AdminVendorsTable in its original pre-feature state with zero plan assignment UI", () => {
      const { getByPlaceholderText, queryByText } = render(
        <AdminVendorsTable
          statusFilter="all"
          moderateVendor={vi.fn(async () => ({}))}
          data={[
            {
              id: ORG_ID,
              name: "Sydney Prestige Cars",
              slug: "sydney-prestige",
              abn: "11223344551",
              billing_email: "vendor.sydney@hirecar.test",
              phone: "0412000001",
              owner: "Sydney Admin",
              branchCount: 1,
              status: "approved",
              created_at: "2026-11-01T00:00:00Z",
              suspended_at: null,
            },
            {
              id: "20000000-0000-4000-8000-000000000002",
              name: "Melbourne Drive Co",
              slug: "melbourne-drive",
              abn: "11223344552",
              billing_email: "vendor.melbourne@hirecar.test",
              phone: "0412000002",
              owner: "Melbourne Admin",
              branchCount: 0,
              status: "pending",
              created_at: "2026-11-02T00:00:00Z",
              suspended_at: null,
            },
          ]}
        />,
      );

      const searchInput = getByPlaceholderText(
        "Search vendors by name, ABN, email, or owner...",
      );
      fireEvent.change(searchInput, { target: { value: "vendor.sydney@hirecar.test" } });

      expect(queryByText("Sydney Prestige Cars")).not.toBeNull();
      expect(queryByText("Melbourne Drive Co")).toBeNull();
      expect(queryByText(/Assign Plan/i)).toBeNull();
      expect(queryByText(/Create New Vendor/i)).toBeNull();
      expect(queryByText(/Manual \/ Offline/i)).toBeNull();
    });

    it("filters vendors/branches on AdminSubscriptionsClient and displays branch status + clean current plan", () => {
      const { getByLabelText, queryByText, getByTestId, container } = render(
        <AdminSubscriptionsClient
          plans={[
            { code: "starter", name: "Starter", vehicleLimit: 10 },
            { code: "growth", name: "Growth", vehicleLimit: 20 },
            { code: "pro", name: "Pro", vehicleLimit: 50 },
          ]}
          vendors={[
            {
              id: ORG_ID,
              name: "Sydney Prestige Cars",
              abn: "11223344551",
              billing_email: "vendor.sydney@hirecar.test",
              status: "approved",
              branches: [
                {
                  id: BRANCH_ACTIVE_ID,
                  name: "Sydney CBD Branch",
                  city: "Sydney",
                  state: "NSW",
                  status: "approved",
                  planCode: "starter",
                },
              ],
            },
            {
              id: "20000000-0000-4000-8000-000000000002",
              name: "Melbourne Drive Co",
              abn: "11223344552",
              billing_email: "vendor.melbourne@hirecar.test",
              status: "pending",
              branches: [],
            },
          ]}
        />,
      );

      const searchInput = getByLabelText("Search vendors or branches");
      fireEvent.change(searchInput, { target: { value: "vendor.sydney@hirecar.test" } });

      expect(queryByText("Sydney Prestige Cars")).not.toBeNull();
      expect(queryByText("Melbourne Drive Co")).toBeNull();
      expect(getByTestId(`branch-status-badge-${BRANCH_ACTIVE_ID}`).textContent).toBe("approved");
      expect(getByTestId(`branch-current-plan-${BRANCH_ACTIVE_ID}`).textContent).toBe("Starter");
      expect(container.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);
    });

    it("renders vehicle image (object-contain), vendor/branch info, status badge, and actions trigger in AdminListingsTable", async () => {
      const { container, getByTestId, getByLabelText } = render(
        <AdminListingsTable
          statusFilter="all"
          data={[
            {
              id: VEHICLE_ID,
              slug: "2023-mercedes-c200-sydney",
              title: "2023 Mercedes-Benz C200 Sedan",
              category: "Sedan",
              fuel: "Petrol",
              transmission: "Automatic",
              seats: 5,
              price_per_day_aud: 150,
              status: "approved",
              image_url: "/vehicle-placeholder.jpg",
              vendor_name: "Sydney Prestige Cars",
              vendor_slug: "sydney-prestige",
              vendor_status: "approved",
              branch_name: "Sydney CBD Branch",
              branch_city: "Sydney",
              branch_state: "NSW",
              created_at: "2026-11-01T00:00:00Z",
              suspended_at: null,
            },
          ]}
        />,
      );

      const img = container.querySelector("img[alt='2023 Mercedes-Benz C200 Sedan']");
      expect(img?.getAttribute("class")).toContain("object-contain");
      expect(getByTestId(`vehicle-status-badge-${VEHICLE_ID}`).textContent).toBe("approved");
      expect(getByLabelText("Vehicle actions for 2023 Mercedes-Benz C200 Sedan")).toBeTruthy();

      // Search filter works cleanly
      fireEvent.change(getByLabelText("Search vehicle listings"), {
        target: { value: "nonexistent-model" },
      });
      await waitFor(() => {
        expect(container.textContent).toContain("No listings found");
      });
    });
  });

  describe("Superadmin Unified Vendor + Branch + Manual Plan Creation", () => {
    it("blocks non-admin users from calling createVendorAndBranchAction", async () => {
      mockAuthState.isAdmin = false;

      const res = await createVendorAndBranchAction(
        {
          name: "Unauthorized Motors",
          billingEmail: "hacker@example.com",
          abn: "51824753556",
        },
        {
          name: "Main Branch",
          city: "Sydney",
          state: "NSW",
          address: "100 George St, Sydney NSW 2000",
        },
        "growth",
      );

      expect(res.success).toBe(false);
      expect(res.message).toMatch(/unauthorized/i);
      expect(mockDb.organizations.size).toBe(0);
    });

    it("rejects invalid ABN, email, state, and unknown plan codes via Zod & DB validation", async () => {
      const badAbn = await createVendorAndBranchAction(
        { name: "Test Cars", billingEmail: "ops@test.com", abn: "12345" },
        { name: "CBD", city: "Sydney", state: "NSW", address: "100 George St" },
        "growth",
      );
      expect(badAbn.success).toBe(false);
      expect(badAbn.message).toMatch(/11 digits/i);

      const badPlan = await createVendorAndBranchAction(
        { name: "Test Cars", billingEmail: "ops@test.com", abn: "51 824 753 556" },
        { name: "CBD", city: "Sydney", state: "NSW", address: "100 George St" },
        "nonexistent_tier",
      );
      expect(badPlan.success).toBe(false);
      expect(badPlan.message).toMatch(/does not exist in public\.plans/i);
    });

    it("creates vendor, first branch, manual_offline plan, and audit log atomically via RPC", async () => {
      const res = await createVendorAndBranchAction(
        {
          name: "Pacific Coast Car Rentals",
          billingEmail: "ops@pacificrentals.com.au",
          abn: "51 824 753 556",
          phone: "+61 412 345 678",
          status: "approved",
        },
        {
          name: "Sydney Airport Branch",
          city: "Sydney",
          state: "NSW",
          address: "241 O'Riordan St, Mascot NSW 2020",
          status: "approved",
        },
        "growth",
      );

      expect(res.success).toBe(true);
      expect(res.data?.paymentSource).toBe("manual_offline");
      expect(res.data?.planCode).toBe("growth");
      expect(mockDb.organizations.size).toBe(1);
      expect(mockDb.branch_subscriptions.get(res.data!.branchId)?.payment_source).toBe(
        "manual_offline",
      );
      expect(mockDb.admin_action_logs).toHaveLength(1);
      expect(mockDb.admin_action_logs[0]).toMatchObject({
        target_type: "organization",
        action: "vendor_branch_create",
      });
    });

    it("rolls back created organization if branch creation fails on fallback path", async () => {
      mockDb.rpcMode = "missing";
      mockDb.failBranchInsert = true;

      const res = await createVendorAndBranchAction(
        {
          name: "Rollback Test Rentals",
          billingEmail: "rollback@example.com",
          abn: "51824753556",
        },
        {
          name: "Broken Branch",
          city: "Perth",
          state: "WA",
          address: "10 St Georges Tce, Perth WA 6000",
        },
        "starter",
      );

      expect(res.success).toBe(false);
      expect(mockDb.organizations.size).toBe(0);
    });

    it("evicts vehicle from Typesense immediately on suspend/delete and blocks SEO metadata leak", async () => {
      const res = await updateVehicleStatusAction(VEHICLE_ID, "suspended");
      expect(res.success).toBe(true);
      expect(mockDeleteVehicleDocument).toHaveBeenCalledWith(VEHICLE_ID);

      // Triple-Gate SEO metadata check: suspended vehicle returns null metadata (zero title leak)
      const meta = await getCachedVehicleMetadata("2023-mercedes-c200-sydney");
      expect(meta).toBeNull();

      // Re-approve vehicle, then soft-delete its branch — Triple-Gate must STILL hide metadata
      await updateVehicleStatusAction(VEHICLE_ID, "approved");
      const v = mockDb.vehicles.get(VEHICLE_ID)!;
      mockDb.vehicles.set(VEHICLE_ID, {
        ...v,
        status: "approved",
        branches: { id: BRANCH_ACTIVE_ID, name: "Sydney CBD Branch", city: "Sydney", state: "NSW", status: "deleted" },
      });
      const deletedBranchMeta = await getCachedVehicleMetadata("2023-mercedes-c200-sydney");
      expect(deletedBranchMeta).toBeNull();
    });

    it("renders CreateVendorBranchModal cleanly without Manual / Offline text and submits atomic creation", async () => {
      const { getByTestId, getByLabelText } = render(
        <CreateVendorBranchModal
          plans={[
            { code: "starter", name: "Starter", vehicleLimit: 10 },
            { code: "growth", name: "Growth", vehicleLimit: 20 },
            { code: "pro", name: "Pro", vehicleLimit: 50 },
          ]}
        />,
      );

      fireEvent.click(getByTestId("open-create-vendor-branch-modal"));

      await waitFor(() => {
        expect(getByTestId("submit-create-vendor-branch-btn")).toBeTruthy();
      });
      expect(document.body.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);

      fireEvent.change(getByLabelText("Vendor / Business Name *"), {
        target: { value: "Gold Coast Drive" },
      });
      fireEvent.change(getByLabelText("Billing Email *"), {
        target: { value: "admin@goldcoastdrive.com.au" },
      });
      fireEvent.change(getByLabelText("ABN (11 Digits, Optional)"), {
        target: { value: "51 824 753 556" },
      });
      fireEvent.change(getByLabelText("Branch Name *"), {
        target: { value: "Surfers Paradise Branch" },
      });
      fireEvent.change(getByLabelText("City / Location *"), {
        target: { value: "Gold Coast" },
      });
      fireEvent.change(getByLabelText("Physical Street Address *"), {
        target: { value: "50 Cavill Ave, Surfers Paradise QLD 4217" },
      });

      fireEvent.click(getByTestId("submit-create-vendor-branch-btn"));

      await waitFor(() => {
        expect(mockDb.organizations.size).toBe(1);
      });
    });
  });
});
