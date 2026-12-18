// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";

const USER_ID = "88888888-8888-4888-8888-888888888888";
const ORG_ID = "10000000-0000-4000-8000-000000000001";
const BRANCH_1_ID = "b0000000-0000-4000-8000-000000000001";
const BRANCH_2_ID = "b0000000-0000-4000-8000-000000000002";

const toastSuccess = vi.fn();
const toastError = vi.fn();
const redirectCalls: string[] = [];

const mockState = {
  currentUser: { id: USER_ID, email: "staff@hirecar.test" },
  currentAdminRole: "owner" as
    | "owner"
    | "super_admin"
    | "admin"
    | "moderator"
    | "support"
    | "finance",
  currentRoleActive: true,
  missingBranchSubscriptionsTable: false,
  rpcCalled: false,
  createdOrgs: [] as Array<Record<string, unknown>>,
  upsertedAdminRoles: [] as Array<Record<string, unknown>>,
  upsertedBranchSubs: [] as Array<Record<string, unknown>>,
  updatedOrgSubs: [] as Array<Record<string, unknown>>,
  actionLogs: [] as Array<Record<string, unknown>>,
  queriedTablesByVendorsPage: [] as string[],
};

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin",
  redirect: vi.fn((path: string) => {
    redirectCalls.push(path);
    throw new Error(`NEXT_REDIRECT:${path}`);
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

vi.mock("@/lib/security/admin-allowlist", () => ({
  isAllowlistedAdminEmail: () => false,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: mockState.currentUser },
        error: null,
      }),
    },
  }),
}));

vi.mock("@/lib/seo/vehicle-invalidation", () => ({
  invalidatePseoForVehicle: vi.fn(async () => {}),
}));

vi.mock("@/lib/search/typesense", () => ({
  deleteVehicleDocument: vi.fn(async () => ({ deleted: true })),
  processSearchIndexJobs: vi.fn(async () => ({ processed: 0, errors: [] })),
}));

vi.mock("@/components/brand-logo", () => ({
  BrandLogo: () => <span>HireCar</span>,
}));

function makeMockSupabase() {
  const plans = [
    { code: "starter", name: "Starter", vehicle_limit: 10 },
    { code: "growth", name: "Growth", vehicle_limit: 20 },
    { code: "pro", name: "Pro", vehicle_limit: 50 },
  ];

  const orgs = [
    {
      id: ORG_ID,
      name: "Sydney Fleet Co",
      slug: "sydney-fleet-co",
      abn: "51824753556",
      billing_email: "fleet@sydney.com.au",
      website: null,
      phone: "+61400111222",
      address: "100 George St, Sydney",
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
          profiles: { full_name: "Alex Fleet" },
        },
      ],
      subscriptions: { plan_code: "starter", status: "active" },
    },
  ];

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

  return {
    async rpc(fnName: string, params: Record<string, unknown>) {
      if (fnName === "admin_create_vendor_and_branch") {
        mockState.rpcCalled = true;
        const orgId = "30000000-0000-4000-8000-000000000077";
        const branchId = "b0000000-0000-4000-8000-000000000077";
        const subId = "s0000000-0000-4000-8000-000000000077";
        mockState.createdOrgs.push({ id: orgId, name: params.p_org_name, status: params.p_org_status });
        mockState.upsertedBranchSubs.push({
          branch_id: branchId,
          plan_code: params.p_plan_code,
          payment_source: "manual_offline",
          status: "active",
        });
        mockState.actionLogs.push({
          target_type: "organization",
          action: "vendor_branch_create",
          admin_user_id: params.p_admin_user_id,
        });
        return {
          data: {
            organization_id: orgId,
            organization_slug: params.p_org_slug,
            branch_id: branchId,
            branch_subscription_id: subId,
            plan_code: params.p_plan_code,
            plan_name:
              plans.find((p) => p.code === params.p_plan_code)?.name ??
              String(params.p_plan_code),
            payment_source: "manual_offline",
          },
          error: null,
        };
      }
      return { data: null, error: { code: "PGRST202", message: "Unknown RPC" } };
    },
    from(table: string) {
      mockState.queriedTablesByVendorsPage.push(table);

      if (table === "admin_roles") {
        const filters: { roles?: string[]; active?: boolean; userId?: string } = {};
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            if (col === "user_id") filters.userId = String(val);
            if (col === "active") filters.active = Boolean(val);
            return chain;
          },
          in: (_col: string, vals: string[]) => {
            filters.roles = vals;
            return chain;
          },
          maybeSingle: async () => {
            const activeMatches = filters.active === undefined || filters.active === mockState.currentRoleActive;
            const roleMatches =
              !filters.roles || filters.roles.includes(mockState.currentAdminRole);
            if (activeMatches && roleMatches) {
              return { data: { role: mockState.currentAdminRole }, error: null };
            }
            return { data: null, error: null };
          },
        };
        return {
          ...chain,
          upsert: async (row: Record<string, unknown>) => {
            mockState.upsertedAdminRoles.push(row);
            return { error: null };
          },
        };
      }

      if (table === "organizations") {
        const filters: Record<string, unknown> = {};
        let isHead = false;
        const chain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          order: () => chain,
          range: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({ data: null, error: null }),
          then: (resolve: (v: unknown) => void) => {
            if (isHead) {
              const matched = orgs.filter((o) =>
                filters.status ? o.status === filters.status : true,
              );
              resolve({ count: matched.length, data: null, error: null });
              return;
            }
            const matched = orgs.filter((o) =>
              filters.status ? o.status === filters.status : true,
            );
            resolve({ data: matched, error: null });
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
            data: { id: "sub-org-1", plan_code: "starter", status: "active", payment_source: "manual_offline", stripe_subscription_id: null },
            error: null,
          }),
        };
        return {
          select: () => chain,
          upsert: async (row: Record<string, unknown>) => {
            mockState.updatedOrgSubs.push(row);
            return { error: null };
          },
          update: (patch: Record<string, unknown>) => ({
            eq: async () => {
              mockState.updatedOrgSubs.push(patch);
              return { error: null };
            },
          }),
          insert: async (row: Record<string, unknown>) => {
            mockState.updatedOrgSubs.push(row);
            return { error: null };
          },
        };
      }

      if (table === "branches") {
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

      if (table === "admin_action_logs" || table === "audit_logs") {
        return {
          insert: async (row: Record<string, unknown>) => {
            mockState.actionLogs.push(row);
            return { error: null };
          },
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
import AdminSubscriptionsPage from "@/app/admin/subscriptions/page";
import { AdminSubscriptionsClient } from "@/app/admin/subscriptions/subscriptions-client";
import { CreateVendorBranchModal } from "@/app/admin/subscriptions/create-vendor-branch-modal";
import { DashboardShell } from "@/components/dashboard-shell";
import { assignAdminRole } from "@/app/admin/roles/actions";
import {
  assignBranchPlanAction,
  createVendorAndBranchAction,
} from "@/app/admin/lifecycle-actions";
import { userHasPlatformRole } from "@/lib/security/auth";

describe("Owner-Only /admin/subscriptions, Reverted /admin/vendors, Finance RBAC & Branches Filters", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    redirectCalls.length = 0;
    mockState.currentAdminRole = "owner";
    mockState.currentRoleActive = true;
    mockState.missingBranchSubscriptionsTable = false;
    mockState.rpcCalled = false;
    mockState.createdOrgs = [];
    mockState.upsertedAdminRoles = [];
    mockState.upsertedBranchSubs = [];
    mockState.updatedOrgSubs = [];
    mockState.actionLogs = [];
    mockState.queriedTablesByVendorsPage = [];
  });

  it("keeps /admin/vendors in its original pre-feature state with zero branch_subscriptions dependency", async () => {
    mockState.currentAdminRole = "moderator";
    mockState.missingBranchSubscriptionsTable = true;

    const element = await AdminVendorsPage({
      searchParams: Promise.resolve({ status: "approved" }),
    });
    const { container } = render(element);

    expect(container.textContent).toContain("Vendor Moderation");
    expect(container.textContent).toContain("Sydney Fleet Co");
    expect(mockState.queriedTablesByVendorsPage).not.toContain("branch_subscriptions");
    expect(container.textContent).not.toContain("Create New Vendor");
    expect(container.textContent).not.toContain("Assign Plan");
    expect(container.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);
  });

  it("(i) allows owner and super_admin to access /admin/subscriptions and renders no Manual / Offline text", async () => {
    for (const allowedRole of ["owner", "super_admin"] as const) {
      cleanup();
      mockState.currentAdminRole = allowedRole;

      const element = await AdminSubscriptionsPage();
      const { container } = render(element);

      expect(container.textContent).toContain("Subscriptions");
      expect(container.textContent).toContain("Create Vendor & Branch");
      expect(container.textContent).toContain("Sydney CBD Branch");
      expect(container.textContent).toContain("Starter");
      expect(container.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);
    }
  });

  it("(ii) blocks finance, moderator, support (and inactive owners) from nav item, /admin/subscriptions route, and plan Server Actions", async () => {
    // 1. Sidebar nav visibility check
    for (const visibleRole of ["owner", "super_admin"] as const) {
      cleanup();
      const { container } = render(
        <DashboardShell mode="admin" adminRole={visibleRole} userEmail="owner@hirecar.test">
          <div>content</div>
        </DashboardShell>,
      );
      expect(container.textContent).toContain("Subscriptions");
    }

    for (const hiddenRole of ["finance", "moderator", "support", "admin"] as const) {
      cleanup();
      const { container } = render(
        <DashboardShell mode="admin" adminRole={hiddenRole} userEmail="staff@hirecar.test">
          <div>content</div>
        </DashboardShell>,
      );
      expect(container.textContent).not.toContain("Subscriptions");
    }

    // 2. Direct page access + Server Action blocks for finance, moderator, support
    for (const blockedRole of ["finance", "moderator", "support"] as const) {
      mockState.currentAdminRole = blockedRole;

      await expect(AdminSubscriptionsPage()).rejects.toThrow("NEXT_REDIRECT:/admin?error=owner_only");

      const assignRes = await assignBranchPlanAction(BRANCH_1_ID, "growth");
      expect(assignRes.success).toBe(false);
      expect(assignRes.message).toMatch(/owner or super admin/i);

      const createRes = await createVendorAndBranchAction(
        { name: "Blocked Co", billingEmail: "x@test.com", abn: "51824753556" },
        { name: "CBD", city: "Sydney", state: "NSW", address: "1 Main St, Sydney" },
        "growth",
      );
      expect(createRes.success).toBe(false);
      expect(createRes.message).toMatch(/owner or super admin/i);
    }

    // 3. Inactive owner must also be blocked
    mockState.currentAdminRole = "owner";
    mockState.currentRoleActive = false;
    await expect(AdminSubscriptionsPage()).rejects.toThrow("NEXT_REDIRECT:/admin?error=owner_only");
  });

  it("(iii) atomic create RPC creates approved org + branch + manual_offline plan and renders zero Manual / Offline badge", async () => {
    mockState.currentAdminRole = "owner";

    const { getByTestId, getByLabelText, container } = render(
      <CreateVendorBranchModal
        plans={[
          { code: "starter", name: "Starter", vehicleLimit: 10 },
          { code: "growth", name: "Growth", vehicleLimit: 20 },
        ]}
      />,
    );

    fireEvent.click(getByTestId("open-create-vendor-branch-modal"));
    await waitFor(() => {
      expect(getByTestId("submit-create-vendor-branch-btn")).toBeTruthy();
    });

    fireEvent.change(getByLabelText("Vendor / Business Name *"), {
      target: { value: "Pacific Coast Car Rentals" },
    });
    fireEvent.change(getByLabelText("Billing Email *"), {
      target: { value: "ops@pacificrentals.com.au" },
    });
    fireEvent.change(getByLabelText("ABN (11 Digits, Optional)"), {
      target: { value: "51 824 753 556" },
    });
    fireEvent.change(getByLabelText("Branch Name *"), {
      target: { value: "Sydney Airport Branch" },
    });
    fireEvent.change(getByLabelText("City / Location *"), {
      target: { value: "Sydney" },
    });
    fireEvent.change(getByLabelText("Physical Street Address *"), {
      target: { value: "241 O'Riordan St, Mascot NSW 2020" },
    });

    fireEvent.click(getByTestId("submit-create-vendor-branch-btn"));

    await waitFor(() => {
      expect(mockState.rpcCalled).toBe(true);
    });
    expect(mockState.createdOrgs[0]).toMatchObject({
      name: "Pacific Coast Car Rentals",
      status: "approved",
    });
    expect(mockState.upsertedBranchSubs[0]).toMatchObject({
      payment_source: "manual_offline",
      status: "active",
    });
    expect(mockState.actionLogs[0]).toMatchObject({
      target_type: "organization",
      action: "vendor_branch_create",
    });
    expect(container.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);
    expect(document.body.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);
  });

  it("(iv & v) assigns plan on /admin/subscriptions without Stripe, shows clean plan name, and renders NO Manual / Offline text", async () => {
    mockState.currentAdminRole = "super_admin";

    const { getByTestId, container } = render(
      <AdminSubscriptionsClient
        plans={[
          { code: "starter", name: "Starter", vehicleLimit: 10 },
          { code: "growth", name: "Growth", vehicleLimit: 20 },
          { code: "pro", name: "Pro", vehicleLimit: 50 },
        ]}
        vendors={[
          {
            id: ORG_ID,
            name: "Sydney Fleet Co",
            abn: "51824753556",
            billing_email: "fleet@sydney.com.au",
            status: "approved",
            branches: [
              {
                id: BRANCH_1_ID,
                name: "Sydney CBD Branch",
                city: "Sydney",
                state: "NSW",
                status: "approved",
                planCode: "growth",
              },
            ],
          },
        ]}
      />,
    );

    fireEvent.click(getByTestId(`assign-plan-btn-${BRANCH_1_ID}`));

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
    expect(getByTestId(`branch-current-plan-${BRANCH_1_ID}`).textContent).toBe("Growth");
    expect(container.textContent).not.toMatch(/Manual\s*\/\s*Offline/i);
  });

  it("retains finance role support and /admin/branches clickable status filter badges", async () => {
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

    const roleRes = await assignAdminRole({ status: "idle", message: "" }, formData);
    expect(roleRes.status).toBe("success");

    mockState.currentAdminRole = "moderator";
    const branchesEl = await AdminBranchesPage({
      searchParams: Promise.resolve({ status: "pending" }),
    });
    const { getByTestId, container } = render(branchesEl);

    expect(getByTestId("branch-filter-badge-all").textContent).toContain("2");
    expect(getByTestId("branch-filter-badge-approved").textContent).toContain("Approved: 1");
    expect(getByTestId("branch-filter-badge-pending").textContent).toContain("Pending: 1");
    expect(getByTestId("branch-filter-badge-suspended").textContent).toContain("Suspended: 0");
    expect(getByTestId("branch-filter-badge-rejected").textContent).toContain("Rejected: 0");
    expect(container.textContent).toContain("Brisbane Airport Branch");
    expect(container.textContent).not.toContain("Sydney CBD Branch");
  });
});
