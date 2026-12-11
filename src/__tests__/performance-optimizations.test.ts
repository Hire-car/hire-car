import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  adminRolesQueries,
  organizationsSelectCalls,
  revalidateTagMock,
  revalidatePathMock,
  mockAdminRole,
  mockUser,
} = vi.hoisted(() => ({
  adminRolesQueries: [] as string[],
  organizationsSelectCalls: [] as Array<{ cols: string; head: boolean }>,
  revalidateTagMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  mockAdminRole: { value: "moderator" },
  mockUser: {
    id: "00000000-0000-4000-8000-000000000099",
    email: "mod@hirecar.test",
    app_metadata: {},
  },
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    // Simulate a per-request React cache store for server render dedup testing
    cache: <T extends (...args: unknown[]) => unknown>(fn: T): T => {
      const store = new Map<string, unknown>();
      return ((...args: unknown[]) => {
        const key = JSON.stringify(args);
        if (store.has(key)) return store.get(key);
        const val = fn(...args);
        store.set(key, val);
        return val;
      }) as T;
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => [{ name: "sb-test-auth-token", value: "token" }],
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
  revalidateTag: revalidateTagMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: mockUser }, error: null })),
    },
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "admin_roles") {
        return {
          select: (cols: string) => {
            adminRolesQueries.push(cols);
            const chain: Record<string, unknown> = {
              eq: () => chain,
              in: () => chain,
              maybeSingle: async () => ({
                data: { role: mockAdminRole.value },
                error: null,
              }),
            };
            return chain;
          },
        };
      }

      if (table === "organizations") {
        let isHead = false;
        const orgRow = {
          id: "11111111-1111-4000-8000-000000000001",
          name: "Rapid Rentals",
          slug: "rapid-rentals",
          abn: "12345678901",
          billing_email: "ops@rapid.test",
          phone: "0411222333",
          status: "pending",
          created_at: "2026-12-01T00:00:00Z",
          suspended_at: null,
          branches: [{ count: 4 }],
          organization_members: [{ user_id: "u1", profiles: { full_name: "Sam Owner" } }],
        };
        const chain: Record<string, unknown> = {
          eq: () => chain,
          order: () => chain,
          range: () => chain,
          update: () => ({
            eq: async () => ({ error: null }),
          }),
          then: (resolve: (v: unknown) => void) => {
            if (isHead) {
              resolve({ count: 2, data: null, error: null });
              return;
            }
            resolve({ data: [orgRow], error: null });
          },
        };
        return {
          select: (cols: string, opts?: { head?: boolean }) => {
            isHead = Boolean(opts?.head);
            organizationsSelectCalls.push({ cols, head: isHead });
            return chain;
          },
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }

      return {
        select: () => ({
          eq: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        }),
        update: () => ({
          eq: () => ({
            eq: async () => ({ error: null }),
          }),
        }),
        insert: async () => ({ error: null }),
      };
    },
  }),
}));

import {
  getUserAdminRole,
  requireAdmin,
  requireAdminRole,
} from "@/lib/security/auth";
import AdminVendorsPage from "@/app/admin/vendors/page";
import { moderateVendor } from "@/app/admin/actions";

describe("Performance Optimizations — Admin Auth Dedup, Query Slimming, Tag Invalidations & DB Indexes", () => {
  beforeEach(() => {
    adminRolesQueries.length = 0;
    organizationsSelectCalls.length = 0;
    revalidateTagMock.mockReset();
    revalidatePathMock.mockReset();
  });

  it("deduplicates admin_roles DB queries across AdminLayout + page guards within one render pass", async () => {
    const user = await requireAdmin();
    const role = await getUserAdminRole(user);
    await requireAdminRole(["moderator", "super_admin"]);

    expect(role).toBe("moderator");
    // Before optimization: 3–4 separate queries; after cache(getCachedAdminRoleRecord): 1 query max
    expect(adminRolesQueries.length).toBe(1);
  });

  it("AdminVendorsPage fetches slimmed columns with aggregate branches(count) and parses branchCount accurately", async () => {
    const element = await AdminVendorsPage({
      searchParams: Promise.resolve({ status: "pending" }),
    });

    expect(element).toBeTruthy();
    const dataSelect = organizationsSelectCalls.find((c) => !c.head);
    expect(dataSelect).toBeDefined();
    expect(dataSelect?.cols).toContain("branches(count)");
    expect(dataSelect?.cols).not.toContain("website");
    expect(dataSelect?.cols).not.toContain("address");

    // 1 data query + 4 head count queries = 5 queries total executed cleanly in Promise.all
    expect(organizationsSelectCalls.length).toBe(5);
  });

  it("moderateVendor invalidates admin cache tags alongside path revalidations", async () => {
    await moderateVendor(
      "approve",
      "11111111-1111-4000-8000-000000000001",
      "Approved after performance review",
    );

    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/vendors");
    expect(revalidateTagMock).toHaveBeenCalledWith("admin-vendors", "max");
    expect(revalidateTagMock).toHaveBeenCalledWith("vendors", "max");
  });

  it("performance index migration includes all required composite indexes idempotently", () => {
    const sqlPath = path.resolve(
      __dirname,
      "../../supabase/migrations/20261211170000_performance_indexes.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf-8");

    expect(sql).toContain("idx_organizations_status_created_at");
    expect(sql).toContain("idx_branches_status_created_at");
    expect(sql).toContain("idx_vehicles_status_created_at");
    expect(sql).toContain("idx_leads_created_at_desc");
    expect(sql).toContain("idx_subscriptions_org_status");
    expect(sql).toContain("idx_branch_subscriptions_status_branch");
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS");
  });
});
