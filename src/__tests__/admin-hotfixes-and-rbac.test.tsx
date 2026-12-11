// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";

const ADMIN_ID = "99999999-9999-4999-8999-999999999999";
const USER_ID = "88888888-8888-4888-8888-888888888888";
const ORG_ID = "10000000-0000-4000-8000-000000000001";
const BRANCH_1_ID = "b0000000-0000-4000-8000-000000000001";
const BRANCH_2_ID = "b0000000-0000-4000-8000-000000000002";

const toastSuccess = vi.fn();
const toastError = vi.fn();

const mockState = {
  missingBranchSubscriptionsTable: false,
  upsertedAdminRoles: [] as Array<Record<string, unknown>>,
  upsertedBranchSubs: [] as Array<Record<string, unknown>>,
  updatedOrgSubs: [] as Array<Record<string, unknown>>,
};

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

vi.mock("@/lib/security/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/auth")>();
  return {
    ...actual,
    requireAdmin: vi.fn(async () => ({ id: ADMIN_ID, email: "admin@hirecar.test" })),
    requireAdminRole: vi.fn(async () => ({ id: ADMIN_ID, email: "finance@hirecar.test" })),
  };
});

vi.mock("@/lib/seo/vehicle-invalidation", () => ({
  invalidatePseoForVehicle: vi.fn(async () => {}),
}));

vi.mock("@/lib/search/typesense", () => ({
  deleteVehicleDocument: vi.fn(async () => ({ deleted: true })),
  processSearchIndexJobs: vi.fn(async () => ({ processed: 0, errors: [] })),
}));

function makeMockSupabase() {
  return {
    from(table: string) {
      if (table === "organizations") {
        const filters: Record<string, unknown> = {};
        let isHead = false;
        const chain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          ilike: () => chain,
          order: () => chain,
          range: () => chain,
          then: (resolve: (v: unknown) => void) => {
            if (isHead) {
              const countByStatus: Record<string, number> = {
                approved: 1,
                pending: 0,
                suspended: 0,
                rejected: 0,
              };
              resolve({ count: countByStatus[String(filters.status)] ?? 0, error: null });
              return;
            }
            // Deliberately return 1:1 object for `subscriptions` (unique FK PostgREST shape!)
            resolve({
              data: [
                {
                  id: ORG_ID,
                  name: "Sydney Fleet Co",
                  slug: "sydney-fleet-co",
                  abn: "51824753556",
                  billing_email: "fleet@sydney.com.au",
                  phone: "+61400111222",
                  status: "approved",
                  created_at: "2026-12-01T00:00:00Z",
                  suspended_at: null,
                  branches: [
                    {
                      id: BRANCH_1_ID,
                      name: "Sydney CBD Branch",
                      city: "Sydney",
                      state: "NSW",
                      status: "approved",
                    },
                  ],
                  organization_members: [
                    {
                      user_id: USER_ID,
                      profiles: { full_name: "Alex Fleet", email: "alex@sydney.com.au" },
                    },
                  ],
                  // Single object (NOT array) — previously caused `orgSubs.find is not a function`!
                  subscriptions: { plan_code: "starter", status: "active" },
                },
              ],
              error: null,
            });
          },
        };
        return {
          select: (_cols?: string, opts?: { head?: boolean }) => {
            isHead = Boolean(opts?.head);
            return chain;
          },
        };
      }

      if (table === "plans") {
        const plans = [
          { code: "starter", name: "Starter", vehicle_limit: 10 },
          { code: "growth", name: "Growth", vehicle_limit: 20 },
          { code: "pro", name: "Pro", vehicle_limit: 50 },
        ];
        return {
          select: () => ({
            order: () => Promise.resolve({ data: plans, error: null }),
            eq: (_col: string, code: string) => ({
              maybeSingle: async () => ({
                data: plans.find((p) => p.code === code) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "branch_subscriptions") {
        if (mockState.missingBranchSubscriptionsTable) {
          const err = {
            code: "42P01",
            message: 'relation "public.branch_subscriptions" does not exist',
          };
          const chain: Record<string, unknown> = {
            eq: () => chain,
            maybeSingle: async () => ({ data: null, error: err }),
            then: (resolve: (v: unknown) => void) => resolve({ data: null, error: err }),
          };
          return {
            select: () => chain,
            upsert: async () => ({ error: err }),
          };
        }
        const chain: Record<string, unknown> = {
          eq: () => chain,
          maybeSingle: async () => ({ data: null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
        };
        return {
          select: () => chain,
          upsert: async (row: Record<string, unknown>) => {
            mockState.upsertedBranchSubs.push(row);
            return { error: null };
          },
        };
      }

      if (table === "subscriptions") {
        const chain: Record<string, unknown> = {
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({
            data: { id: "sub-org-1", plan_code: "starter", status: "active" },
            error: null,
          }),
        };
        return {
          select: () => chain,
          update: (patch: Record<string, unknown>) => ({
            eq: async () => {
              mockState.updatedOrgSubs.push(patch);
              return { error: null };
            },
          }),
        };
      }

      if (table === "branches") {
        const allBranches = [
          {
            id: BRANCH_1_ID,
            organization_id: ORG_ID,
            name: "Sydney CBD Branch",
            city: "Sydney",
            state: "NSW",
            phone: "0400111222",
            status: "approved",
            created_at: "2026-12-01T00:00:00Z",
            organizations: { id: ORG_ID, name: "Sydney Fleet Co" },
          },
          {
            id: BRANCH_2_ID,
            organization_id: ORG_ID,
            name: "Brisbane Airport Branch",
            city: "Brisbane",
            state: "QLD",
            phone: "0400333444",
            status: "pending",
            created_at: "2026-12-02T00:00:00Z",
            organizations: { id: ORG_ID, name: "Sydney Fleet Co" },
          },
        ];
        const filters: Array<(b: (typeof allBranches)[number]) => boolean> = [];
        let isHead = false;
        const chain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            filters.push((b) => (b as Record<string, unknown>)[col] === val);
            return chain;
          },
          in: (col: string, vals: unknown[]) => {
            filters.push((b) => vals.includes((b as Record<string, unknown>)[col]));
            return chain;
          },
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => {
            const rows = allBranches.filter((b) => filters.every((f) => f(b)));
            return { data: rows[0] ?? null, error: null };
          },
          then: (resolve: (v: unknown) => void) => {
            const rows = allBranches.filter((b) => filters.every((f) => f(b)));
            if (isHead) {
              resolve({ count: rows.length, data: null, error: null });
            } else {
              resolve({ data: rows, error: null });
            }
          },
        };
        return {
          select: (_cols?: string, opts?: { head?: boolean }) => {
            isHead = Boolean(opts?.head);
            return chain;
          },
        };
      }

      if (table === "vehicles") {
        const chain: Record<string, unknown> = {
          in: () => chain,
          then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
        };
        return { select: () => chain };
      }

      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: USER_ID, email: "finance@hirecar.test", full_name: "Finance Lead" },
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "admin_roles") {
        return {
          upsert: async (row: Record<string, unknown>) => {
            mockState.upsertedAdminRoles.push(row);
            return { error: null };
          },
        };
      }

      if (table === "admin_action_logs" || table === "audit_logs") {
        return {
          insert: async () => ({ error: null }),
        };
      }

      return {
        select: () => Promise.resolve({ data: [], error: null }),
        insert: () => Promise.resolve({ error: null }),
      };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => makeMockSupabase(),
}));

import AdminVendorsPage from "@/app/admin/vendors/page";
import AdminBranchesPage from "@/app/admin/branches/page";
import { AdminVendorsTable } from "@/app/admin/vendors/vendors-table";
import { assignAdminRole } from "@/app/admin/roles/actions";
import { assignBranchPlanAction } from "@/app/admin/lifecycle-actions";
import { userHasPlatformRole } from "@/lib/security/auth";

describe("Production Hotfixes: /admin/vendors Crash, Finance RBAC, /admin/branches Filters & Manual Plan Assignment", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockState.missingBranchSubscriptionsTable = false;
    mockState.upsertedAdminRoles = [];
    mockState.upsertedBranchSubs = [];
    mockState.updatedOrgSubs = [];
  });

  it("renders /admin/vendors without crashing when PostgREST returns 1:1 subscriptions object AND branch_subscriptions table is missing", async () => {
    mockState.missingBranchSubscriptionsTable = true;

    const element = await AdminVendorsPage({
      searchParams: Promise.resolve({ status: "all" }),
    });
    const { container } = render(element);

    expect(container.textContent).toContain("Sydney Fleet Co");
    expect(container.textContent).toContain("Sydney CBD Branch");
    expect(container.textContent).toContain("Create New Vendor");
  });

  it("accepts the 'finance' role in assignAdminRole and userHasPlatformRole without RBAC error", async () => {
    expect(
      userHasPlatformRole({
        id: USER_ID,
        email: "finance@hirecar.test",
        app_metadata: { platform_role: "finance" },
      }),
    ).toBe(true);

    const formData = new FormData();
    formData.set("email", "finance@hirecar.test");
    formData.set("role", "finance");
    formData.set("mfaRequired", "true");

    const res = await assignAdminRole({ status: "idle", message: "" }, formData);
    expect(res.status).toBe("success");
    expect(res.message).toContain('Role "finance" assigned');
    expect(mockState.upsertedAdminRoles[0]).toMatchObject({
      user_id: USER_ID,
      role: "finance",
      active: true,
    });
  });

  it("renders clickable Total, Approved, Pending, Suspended, Rejected count badges on /admin/branches and filters rows", async () => {
    const element = await AdminBranchesPage({
      searchParams: Promise.resolve({ status: "pending" }),
    });
    const { getByTestId, container } = render(element);

    expect(getByTestId("branch-filter-badge-all").textContent).toContain("2");
    expect(getByTestId("branch-filter-badge-approved").textContent).toContain("Approved: 1");
    expect(getByTestId("branch-filter-badge-pending").textContent).toContain("Pending: 1");
    expect(getByTestId("branch-filter-badge-suspended").textContent).toContain("Suspended: 0");
    expect(getByTestId("branch-filter-badge-rejected").textContent).toContain("Rejected: 0");

    // Filtered to pending only
    expect(container.textContent).toContain("Brisbane Airport Branch");
    expect(container.textContent).not.toContain("Sydney CBD Branch");
  });

  it("assigns plan manually with payment_source='manual_offline' (no Stripe) and degrades gracefully if branch_subscriptions is missing", async () => {
    // 1. Standard path with branch_subscriptions table present
    const { getByRole, container } = render(
      <AdminVendorsTable
        statusFilter="all"
        plans={[
          { code: "starter", name: "Starter", vehicleLimit: 10 },
          { code: "growth", name: "Growth", vehicleLimit: 20 },
          { code: "pro", name: "Pro", vehicleLimit: 50 },
        ]}
        moderateVendor={vi.fn(async () => ({ status: "success" }))}
        data={[
          {
            id: ORG_ID,
            name: "Sydney Fleet Co",
            slug: "sydney-fleet-co",
            abn: "51824753556",
            billing_email: "fleet@sydney.com.au",
            phone: "+61400111222",
            owner: "Alex Fleet",
            branchCount: 1,
            status: "approved",
            created_at: "2026-12-01T00:00:00Z",
            suspended_at: null,
            branches: [
              {
                id: BRANCH_1_ID,
                name: "Sydney CBD Branch",
                city: "Sydney",
                state: "NSW",
                status: "approved",
                planCode: "growth",
                paymentSource: null,
                activeVehicleCount: 2,
              },
            ],
          },
        ]}
      />,
    );

    fireEvent.click(getByRole("button", { name: /Assign Plan/i }));

    await waitFor(() => {
      expect(mockState.upsertedBranchSubs).toHaveLength(1);
    });
    expect(mockState.upsertedBranchSubs[0]).toMatchObject({
      branch_id: BRANCH_1_ID,
      plan_code: "growth",
      status: "active",
      payment_source: "manual_offline",
    });
    expect(toastSuccess).toHaveBeenCalled();
    expect(container.textContent).toContain("Manual / Offline");

    // 2. Fallback path when branch_subscriptions table does NOT exist yet on live DB
    mockState.missingBranchSubscriptionsTable = true;
    const fallbackRes = await assignBranchPlanAction(BRANCH_1_ID, "pro");
    expect(fallbackRes.success).toBe(true);
    expect(mockState.updatedOrgSubs[0]).toMatchObject({
      plan_code: "pro",
      status: "active",
    });
  });
});
