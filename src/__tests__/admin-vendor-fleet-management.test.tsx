/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminVendorsTable } from "@/app/admin/vendors/vendors-table";
import { AdminBranchesTable } from "@/app/admin/branches/branches-table";
import { AdminVendorFleetManager } from "@/components/admin/vendor-fleet-manager";
import type { AdminVendorFleetData } from "@/lib/admin/vendor-fleet";

const ORG_A = "11111111-1111-4000-8000-000000000001";
const ORG_B = "11111111-1111-4000-8000-000000000002";
const BRANCH_A1 = "22222222-2222-4000-8000-000000000001";
const BRANCH_A2 = "22222222-2222-4000-8000-000000000002";
const BRANCH_B1 = "22222222-2222-4000-8000-000000000003";
const VEH_A1 = "33333333-3333-4000-8000-000000000001";
const VEH_A2 = "33333333-3333-4000-8000-000000000002";
const VEH_B1 = "33333333-3333-4000-8000-000000000003";
const SUPER_ADMIN_ID = "99999999-9999-4000-8000-000000000001";
const MODERATOR_ID = "99999999-9999-4000-8000-000000000002";

const pushMock = vi.fn();
const replaceMock = vi.fn();
const refreshMock = vi.fn();

let currentUser: { id: string; email: string } = {
  id: SUPER_ADMIN_ID,
  email: "owner@hirecarmarketplace.com.au",
};
let isSuperAdminMock = true;
let isOrgMemberMock = false;
let limitInfoMock = {
  currentCount: 2,
  limit: 20 as number | null,
  hasLimit: true,
  canAddMore: true,
  planCode: "growth" as string | null,
  hasActiveSubscription: true,
};

type DbRow = Record<string, unknown>;
let dbState: {
  organizations: DbRow[];
  branches: DbRow[];
  vehicles: DbRow[];
  vehicle_images: DbRow[];
  vehicle_features: DbRow[];
  audit_logs: DbRow[];
  fraud_flags: DbRow[];
  search_index_jobs: DbRow[];
};

const { updateVehicleStatusMock, softDeleteVehicleMock, revalidatePathMock } = vi.hoisted(() => ({
  updateVehicleStatusMock: vi.fn(async () => ({
    success: true,
    message: "Vehicle status updated.",
  })),
  softDeleteVehicleMock: vi.fn(async () => ({
    success: true,
    message: "Vehicle deleted.",
  })),
  revalidatePathMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: refreshMock,
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => currentUser),
  requireOwnerOrSuperAdmin: vi.fn(async () => {
    if (!isSuperAdminMock) {
      throw new Error("REDIRECT:/admin?error=super_admin_only");
    }
    return currentUser;
  }),
  userIsOwnerOrSuperAdmin: vi.fn(async () => isSuperAdminMock),
}));

vi.mock("@/lib/data/vendor", () => ({
  ensureUserCanManageOrganization: vi.fn(async () => {
    if (!isOrgMemberMock) {
      throw new Error("You do not have permission to manage this organization.");
    }
  }),
  getVehicleLimitInfo: vi.fn(async () => limitInfoMock),
  invalidateVendorMetrics: vi.fn(),
  invalidateVendorContext: vi.fn(),
}));

vi.mock("@/lib/plan-features", () => ({
  organizationHasFeature: vi.fn(async () => false),
}));

vi.mock("@/lib/ai/vehicle-moderation", () => ({
  evaluateVehicleListing: vi.fn(async () => ({ isApproved: true })),
}));

vi.mock("@/lib/search/typesense", () => ({
  processSearchIndexJobs: vi.fn(async () => ({ processed: 1, errors: [] })),
  deleteVehicleDocument: vi.fn(async () => ({ deleted: true })),
}));

vi.mock("@/lib/seo/vehicle-invalidation", () => ({
  invalidatePseoForVehicle: vi.fn(async () => undefined),
}));

vi.mock("@/lib/storage/vehicle-images", () => ({
  promoteVehicleImagesToPublicBucket: vi.fn(async () => undefined),
}));

vi.mock("@/app/admin/lifecycle-actions", () => ({
  updateVehicleStatusAction: updateVehicleStatusMock,
  softDeleteVehicleAction: softDeleteVehicleMock,
}));

vi.mock("@/app/admin/actions", () => ({
  moderateVendor: vi.fn(async () => ({ success: true })),
  moderateBranch: vi.fn(async () => ({ success: true })),
}));

vi.mock("@/app/admin/branches/transfer-branch-dialog", () => ({
  TransferBranchDialog: () => <span data-testid="mock-transfer-branch" />,
}));

function buildMockSupabaseClient() {
  const from = (table: string) => {
    const filters: Array<(r: DbRow) => boolean> = [];
    let updatePayload: DbRow | null = null;
    let isDeleteOp = false;
    let isHead = false;
    let wantCount = false;

    const getSourceRows = (): DbRow[] => {
      if (table === "organizations") return dbState.organizations;
      if (table === "branches") return dbState.branches;
      if (table === "vehicles") return dbState.vehicles;
      if (table === "vehicle_images") return dbState.vehicle_images;
      if (table === "vehicle_features") return dbState.vehicle_features;
      if (table === "audit_logs") return dbState.audit_logs;
      if (table === "fraud_flags") return dbState.fraud_flags;
      if (table === "search_index_jobs") return dbState.search_index_jobs;
      return [];
    };

    const hydrateRow = (row: DbRow): DbRow => {
      if (table === "organizations") {
        const orgBranches = dbState.branches.filter(
          (b) => b.organization_id === row.id,
        );
        return { ...row, branches: orgBranches };
      }
      if (table === "vehicles") {
        const branch =
          dbState.branches.find((b) => b.id === row.branch_id) ?? null;
        const images = dbState.vehicle_images.filter(
          (img) => img.vehicle_id === row.id,
        );
        const features = dbState.vehicle_features.filter(
          (f) => f.vehicle_id === row.id,
        );
        const org =
          dbState.organizations.find((o) => o.id === row.organization_id) ?? null;
        return {
          ...row,
          branches: branch,
          vehicle_images: images,
          vehicle_features: features,
          organizations: org,
        };
      }
      return { ...row };
    };

    const runSelect = () => {
      const matched = getSourceRows().map(hydrateRow).filter((r) => filters.every((f) => f(r)));
      return {
        data: isHead ? null : matched,
        count: wantCount ? matched.length : null,
        error: null,
      };
    };

    const applyUpdate = () => {
      const source = getSourceRows();
      const updated: DbRow[] = [];
      for (let i = 0; i < source.length; i++) {
        if (filters.every((f) => f(source[i]))) {
          source[i] = { ...source[i], ...updatePayload };
          updated.push(source[i]);
        }
      }
      return { data: updated, error: null };
    };

    const applyDelete = () => {
      const source = getSourceRows();
      const remaining = source.filter((r) => !filters.every((f) => f(r)));
      if (table === "vehicle_features") dbState.vehicle_features = remaining;
      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.count === "exact") wantCount = true;
        if (opts?.head) isHead = true;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        if (col === "branches.id") {
          filters.push((r) => {
            const brs = (r.branches as DbRow[] | undefined) ?? [];
            return brs.some((b) => b.id === val);
          });
        } else {
          filters.push((r) => r[col] === val);
        }
        return builder;
      },
      in: (col: string, vals: readonly unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      neq: (col: string, val: unknown) => {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      or: (expr: string) => {
        if (expr.includes("is_deleted")) {
          filters.push((r) => r.is_deleted === null || r.is_deleted === undefined || r.is_deleted === false);
        }
        return builder;
      },
      gte: () => builder,
      contains: (col: string, obj: Record<string, unknown>) => {
        filters.push((r) => {
          const v = (r[col] as Record<string, unknown> | undefined) ?? {};
          return Object.entries(obj).every(([k, expected]) => v[k] === expected);
        });
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      range: (fromIdx: number, toIdx: number) => {
        const res = runSelect();
        return Promise.resolve({
          ...res,
          data: res.data ? res.data.slice(fromIdx, toIdx + 1) : null,
        });
      },
      insert: (payload: DbRow | DbRow[]) => {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: DbRow[] = items.map((item, idx) => ({
          id:
            (item.id as string | undefined) ||
            `${table}-new-${Date.now()}-${idx}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...item,
        }));
        if (table === "vehicles") dbState.vehicles.push(...inserted);
        if (table === "vehicle_images") dbState.vehicle_images.push(...inserted);
        if (table === "vehicle_features") dbState.vehicle_features.push(...inserted);
        if (table === "audit_logs") dbState.audit_logs.push(...inserted);
        if (table === "fraud_flags") dbState.fraud_flags.push(...inserted);
        if (table === "search_index_jobs") dbState.search_index_jobs.push(...inserted);

        const chain = {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
          }),
          then: (onFulfilled: (val: { data: DbRow[]; error: null }) => unknown) =>
            Promise.resolve({ data: inserted, error: null }).then(onFulfilled),
        };
        return chain;
      },
      update: (payload: DbRow) => {
        updatePayload = payload;
        return builder;
      },
      delete: () => {
        isDeleteOp = true;
        return builder;
      },
      single: async () => {
        if (updatePayload) {
          const res = applyUpdate();
          return { data: res.data[0] ?? null, error: null };
        }
        const res = runSelect();
        const first = res.data?.[0] ?? null;
        return {
          data: first,
          error: first ? null : { message: "Not found", code: "PGRST116" },
        };
      },
      maybeSingle: async () => {
        const res = runSelect();
        return { data: res.data?.[0] ?? null, error: null };
      },
      then: (
        onFulfilled: (val: {
          data: DbRow[] | null;
          count: number | null;
          error: null;
        }) => unknown,
      ) => {
        if (isDeleteOp) {
          return Promise.resolve({ ...applyDelete(), count: null }).then(onFulfilled);
        }
        if (updatePayload) {
          const res = applyUpdate();
          return Promise.resolve({ data: res.data, count: null, error: null }).then(
            onFulfilled,
          );
        }
        return Promise.resolve(runSelect()).then(onFulfilled);
      },
    };
    return builder;
  };

  return {
    from,
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string) => ({ data: { path }, error: null }),
        getPublicUrl: (path: string) => ({
          data: {
            publicUrl: `https://example.supabase.co/storage/v1/object/public/${bucket}/${path}`,
          },
        }),
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://example.supabase.co/signed/${bucket}/${path}` },
          error: null,
        }),
      }),
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => buildMockSupabaseClient(),
}));

describe("Super Admin Vendor-Based Vehicle Listing Management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentUser = {
      id: SUPER_ADMIN_ID,
      email: "owner@hirecarmarketplace.com.au",
    };
    isSuperAdminMock = true;
    isOrgMemberMock = false;
    limitInfoMock = {
      currentCount: 2,
      limit: 20,
      hasLimit: true,
      canAddMore: true,
      planCode: "growth",
      hasActiveSubscription: true,
    };

    dbState = {
      organizations: [
        {
          id: ORG_A,
          name: "ABC Car Rentals",
          slug: "abc-car-rentals",
          status: "approved",
          abn: "51824753556",
          billing_email: "private-vendor-a@example.com",
          created_at: "2026-10-01T00:00:00Z",
        },
        {
          id: ORG_B,
          name: "Other Fleet Co",
          slug: "other-fleet-co",
          status: "approved",
          abn: "53004085616",
          billing_email: "private-vendor-b@example.com",
          created_at: "2026-10-02T00:00:00Z",
        },
      ],
      branches: [
        {
          id: BRANCH_A1,
          organization_id: ORG_A,
          name: "Liverpool",
          city: "Sydney",
          state: "NSW",
          suburb: "Liverpool",
          address: "12 Hume Hwy",
          status: "approved",
          phone: "0290001111",
        },
        {
          id: BRANCH_A2,
          organization_id: ORG_A,
          name: "Parramatta",
          city: "Sydney",
          state: "NSW",
          suburb: "Parramatta",
          address: "88 Church St",
          status: "approved",
          phone: "0290002222",
        },
        {
          id: BRANCH_B1,
          organization_id: ORG_B,
          name: "Brisbane Airport",
          city: "Brisbane",
          state: "QLD",
          suburb: "Eagle Farm",
          address: "1 Airport Dr",
          status: "approved",
          phone: "0730003333",
        },
      ],
      vehicles: [
        {
          id: VEH_A1,
          organization_id: ORG_A,
          branch_id: BRANCH_A1,
          slug: "2024-kia-carnival-abc",
          title: "2024 Kia Carnival",
          make: "Kia",
          model: "Carnival",
          year: 2024,
          seats: 8,
          fuel: "Diesel",
          transmission: "Automatic",
          category: "People mover",
          price_per_day_aud: 120,
          vin: "VIN111",
          license_plate: "NSW111",
          color: "White",
          status: "approved",
          created_at: "2026-11-01T00:00:00Z",
          updated_at: "2026-11-02T00:00:00Z",
        },
        {
          id: VEH_A2,
          organization_id: ORG_A,
          branch_id: BRANCH_A2,
          slug: "2023-toyota-camry-abc",
          title: "2023 Toyota Camry",
          make: "Toyota",
          model: "Camry",
          year: 2023,
          seats: 5,
          fuel: "Hybrid",
          transmission: "Automatic",
          category: "Sedan",
          price_per_day_aud: 79,
          vin: null,
          license_plate: null,
          color: null,
          status: "pending",
          created_at: "2026-11-03T00:00:00Z",
          updated_at: "2026-11-03T00:00:00Z",
        },
        {
          id: VEH_B1,
          organization_id: ORG_B,
          branch_id: BRANCH_B1,
          slug: "2024-ford-ranger-other",
          title: "2024 Ford Ranger",
          make: "Ford",
          model: "Ranger",
          year: 2024,
          seats: 5,
          fuel: "Diesel",
          transmission: "Automatic",
          category: "Ute",
          price_per_day_aud: 110,
          status: "approved",
          created_at: "2026-11-04T00:00:00Z",
          updated_at: "2026-11-04T00:00:00Z",
        },
      ],
      vehicle_images: [
        {
          id: "img-a1",
          vehicle_id: VEH_A1,
          storage_path: `${ORG_A}/carnival.jpg`,
          alt_text: "Carnival front",
          sort_order: 0,
          approved: true,
        },
      ],
      vehicle_features: [{ vehicle_id: VEH_A1, feature: "Apple CarPlay" }],
      audit_logs: [],
      fraud_flags: [],
      search_index_jobs: [],
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("Test A & E (UI Entry Points): renders Manage Listings and Manage Vehicles only for authorized Super Admins", () => {
    const vendorRow = {
      id: ORG_A,
      name: "ABC Car Rentals",
      slug: "abc-car-rentals",
      abn: "51824753556",
      billing_email: "hidden@example.com",
      phone: "0290001111",
      owner: "Vendor Owner",
      branchCount: 2,
      status: "approved",
      created_at: "2026-10-01T00:00:00Z",
      suspended_at: null,
    };

    const { rerender } = render(
      <AdminVendorsTable
        data={[vendorRow]}
        statusFilter="approved"
        moderateVendor={vi.fn()}
        canManageListings={true}
      />,
    );

    const manageListingsLink = screen
      .getByRole("button", { name: "Manage Listings" })
      .closest("a");
    expect(manageListingsLink?.getAttribute("href")).toBe(
      `/admin/vendors/${ORG_A}/listings`,
    );

    rerender(
      <AdminVendorsTable
        data={[vendorRow]}
        statusFilter="approved"
        moderateVendor={vi.fn()}
        canManageListings={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "Manage Listings" })).toBeNull();

    const branchRow = {
      id: BRANCH_A1,
      name: "Liverpool",
      city: "Sydney",
      state: "NSW",
      phone: "0290001111",
      status: "approved",
      vendor_name: "ABC Car Rentals",
      created_at: "2026-10-01T00:00:00Z",
    };

    const branchView = render(
      <AdminBranchesTable data={[branchRow]} canManageVehicles={true} />,
    );
    const manageVehiclesLink = screen
      .getByRole("button", { name: "Manage Vehicles" })
      .closest("a");
    expect(manageVehiclesLink?.getAttribute("href")).toBe(
      `/admin/branches/${BRANCH_A1}/vehicles`,
    );

    branchView.rerender(
      <AdminBranchesTable data={[branchRow]} canManageVehicles={false} />,
    );
    expect(screen.queryByRole("button", { name: "Manage Vehicles" })).toBeNull();
  });

  it("Test B & E (Data Loader): isolates vendor branches, filters by branch, supports branch shortcut, and omits vendor email", async () => {
    const { getAdminVendorFleetData } = await import("@/lib/admin/vendor-fleet");

    const allData = await getAdminVendorFleetData({ vendorId: ORG_A });
    expect(allData).not.toBeNull();
    expect(allData!.vendor.name).toBe("ABC Car Rentals");
    expect("billing_email" in allData!.vendor).toBe(false);
    expect(allData!.branches.map((b) => b.id)).toEqual([BRANCH_A1, BRANCH_A2]);
    expect(allData!.branches.some((b) => b.id === BRANCH_B1)).toBe(false);
    expect(allData!.vehicles.map((v) => v.id)).toEqual([VEH_A1, VEH_A2]);

    // Filtering by another vendor's branch ID must be ignored (never leak Branch B1)
    const crossBranchAttempt = await getAdminVendorFleetData({
      vendorId: ORG_A,
      filterBranchId: BRANCH_B1,
    });
    expect(crossBranchAttempt!.selectedBranchId).toBeNull();

    // Filtering by Branch A1 returns only VEH_A1
    const filteredData = await getAdminVendorFleetData({
      vendorId: ORG_A,
      filterBranchId: BRANCH_A1,
    });
    expect(filteredData!.selectedBranchId).toBe(BRANCH_A1);
    expect(filteredData!.vehicles.map((v) => v.id)).toEqual([VEH_A1]);

    // Branch shortcut resolves owning vendor and locks to Branch A1
    const branchShortcut = await getAdminVendorFleetData({ branchId: BRANCH_A1 });
    expect(branchShortcut!.entryMode).toBe("branch");
    expect(branchShortcut!.vendor.id).toBe(ORG_A);
    expect(branchShortcut!.lockedBranch?.id).toBe(BRANCH_A1);
    expect(branchShortcut!.vehicles.map((v) => v.id)).toEqual([VEH_A1]);

    // Cross-vendor editVehicleId must NOT load Vendor B's vehicle under Vendor A
    const crossEdit = await getAdminVendorFleetData({
      vendorId: ORG_A,
      editVehicleId: VEH_B1,
    });
    expect(crossEdit!.editVehicle).toBeNull();

    // Invalid UUID returns null cleanly
    expect(await getAdminVendorFleetData({ vendorId: "not-a-uuid" })).toBeNull();
  });

  it("Test C & F (Create & Security): Super Admin creates vehicle on behalf of vendor, respects branch ownership and subscription limits, and logs actor_role", async () => {
    const { createVehicle } = await import("@/app/vendor/vehicles/actions");

    const buildFormData = (orgId: string, branchId: string, idempotencyKey: string) => {
      const fd = new FormData();
      fd.set("organizationId", orgId);
      fd.set("branchId", branchId);
      fd.set("title", "2024 Hyundai Tucson");
      fd.set("make", "Hyundai");
      fd.set("model", "Tucson");
      fd.set("year", "2024");
      fd.set("seats", "5");
      fd.set("fuel", "Hybrid");
      fd.set("transmission", "Automatic");
      fd.set("category", "SUV");
      fd.set("pricePerDayAud", "95");
      fd.set("vin", "VINNEW12345");
      fd.set("color", "Silver");
      fd.set("idempotencyKey", idempotencyKey);
      return fd;
    };

    // 1. Valid Super Admin create under ORG_A -> BRANCH_A1
    const okRes = await createVehicle(buildFormData(ORG_A, BRANCH_A1, "sa-key-1"));
    expect(okRes.success).toBe(true);
    if (okRes.success) {
      const created = dbState.vehicles.find((v) => v.id === okRes.vehicleId);
      expect(created?.organization_id).toBe(ORG_A);
      expect(created?.branch_id).toBe(BRANCH_A1);
      const log = dbState.audit_logs.find((l) => l.resource_id === okRes.vehicleId);
      expect(log?.actor_user_id).toBe(SUPER_ADMIN_ID);
      expect((log?.metadata as Record<string, unknown>)?.actor_role).toBe(
        "super_admin",
      );
      expect(
        (log?.metadata as Record<string, unknown>)?.managed_on_behalf_of_vendor,
      ).toBe(true);
      expect(revalidatePathMock).toHaveBeenCalledWith(
        `/admin/vendors/${ORG_A}/listings`,
      );
      expect(revalidatePathMock).toHaveBeenCalledWith(
        `/admin/branches/${BRANCH_A1}/vehicles`,
      );
    }

    // 2. Reject selecting another vendor's branch
    const crossBranchRes = await createVehicle(buildFormData(ORG_A, BRANCH_B1, "sa-key-2"));
    expect(crossBranchRes.success).toBe(false);
    if (!crossBranchRes.success) {
      expect(crossBranchRes.error).toContain("Invalid branch");
    }

    // 3. Enforce subscription limits (no Super Admin bypass)
    limitInfoMock = {
      ...limitInfoMock,
      currentCount: 20,
      limit: 20,
      canAddMore: false,
    };
    const overLimitRes = await createVehicle(buildFormData(ORG_A, BRANCH_A2, "sa-key-3"));
    expect(overLimitRes.success).toBe(false);
    if (!overLimitRes.success) {
      expect(overLimitRes.error).toContain("Vehicle limit reached");
    }

    // 4. Reject non-Super Admin / unauthorized user
    isSuperAdminMock = false;
    isOrgMemberMock = false;
    currentUser = { id: MODERATOR_ID, email: "mod@hirecarmarketplace.com.au" };
    const unauthRes = await createVehicle(buildFormData(ORG_A, BRANCH_A1, "sa-key-4"));
    expect(unauthRes.success).toBe(false);
    if (!unauthRes.success) {
      expect(unauthRes.error).toContain("permission");
    }
  });

  it("Test D & F (Edit & Security): Super Admin edits existing vehicle without altering slug/ownership, and rejects cross-vendor edits", async () => {
    const { updateVehicle } = await import("@/app/vendor/vehicles/actions");

    const fd = new FormData();
    fd.set("vehicleId", VEH_A1);
    fd.set("organizationId", ORG_A);
    fd.set("branchId", BRANCH_A2);
    fd.set("pricePerDayAud", "135");

    const res = await updateVehicle(fd);
    expect(res.success).toBe(true);

    const updated = dbState.vehicles.find((v) => v.id === VEH_A1);
    expect(updated?.slug).toBe("2024-kia-carnival-abc");
    expect(updated?.organization_id).toBe(ORG_A);
    expect(updated?.branch_id).toBe(BRANCH_A2);
    expect(updated?.price_per_day_aud).toBe(135);
    expect(dbState.vehicle_images.some((img) => img.vehicle_id === VEH_A1)).toBe(true);

    const audit = dbState.audit_logs.find(
      (l) => l.action === "vehicle_updated" && l.resource_id === VEH_A1,
    );
    expect((audit?.metadata as Record<string, unknown>)?.actor_role).toBe("super_admin");
    expect((audit?.metadata as Record<string, unknown>)?.previous_branch_id).toBe(
      BRANCH_A1,
    );
    expect(revalidatePathMock).toHaveBeenCalledWith(`/admin/vendors/${ORG_A}/listings`);
    expect(revalidatePathMock).toHaveBeenCalledWith(`/admin/branches/${BRANCH_A1}/vehicles`);
    expect(revalidatePathMock).toHaveBeenCalledWith(`/admin/branches/${BRANCH_A2}/vehicles`);

    // Cross-vendor edit attempt (VEH_B1 under ORG_A) rejected
    const crossFd = new FormData();
    crossFd.set("vehicleId", VEH_B1);
    crossFd.set("organizationId", ORG_A);
    crossFd.set("pricePerDayAud", "99");
    const crossRes = await updateVehicle(crossFd);
    expect(crossRes.success).toBe(false);
  });

  it("Test A–E (Fleet UI): renders fleet stats, details modal with photos, reused form on branch shortcut, and status controls", async () => {
    const { getAdminVendorFleetData } = await import("@/lib/admin/vendor-fleet");

    const fleetData = (await getAdminVendorFleetData({
      vendorId: ORG_A,
    })) as AdminVendorFleetData;

    render(
      <AdminVendorFleetManager
        data={fleetData}
        basePath={`/admin/vendors/${ORG_A}/listings`}
        createMode={false}
      />,
    );

    expect(screen.getByText(/ABC Car Rentals — Fleet Management/)).toBeTruthy();
    expect(screen.queryByText("private-vendor-a@example.com")).toBeNull();
    expect(screen.getByText("2024 Kia Carnival")).toBeTruthy();
    expect(screen.getByText("2023 Toyota Camry")).toBeTruthy();

    // Open Vehicle Details dialog
    fireEvent.click(screen.getAllByRole("button", { name: /View/i })[0]);
    expect(screen.getByText("Photographs (1)")).toBeTruthy();
    expect(screen.getByText("VIN111")).toBeTruthy();
    expect(screen.getByText("Apple CarPlay")).toBeTruthy();

    cleanup();

    // Branch shortcut locked mode
    const branchData = (await getAdminVendorFleetData({
      branchId: BRANCH_A1,
    })) as AdminVendorFleetData;
    render(
      <AdminVendorFleetManager
        data={branchData}
        basePath={`/admin/branches/${BRANCH_A1}/vehicles`}
        createMode={true}
      />,
    );

    expect(screen.getByText(/Managing on behalf of vendor:/)).toBeTruthy();
    expect(screen.getByText("Add New Vehicle")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("e.g., 2023 Toyota Camry Hybrid"), {
      target: { value: "2025 Kia Sportage" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g., Toyota"), {
      target: { value: "Kia" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g., Camry"), {
      target: { value: "Sportage" },
    });
    const yearInput = screen.getByLabelText("Year") as HTMLInputElement;
    fireEvent.change(yearInput, { target: { value: "2025" } });
    const priceInput = screen.getByPlaceholderText("75") as HTMLInputElement;
    fireEvent.change(priceInput, { target: { value: "105" } });

    const formEl = document.getElementById("vehicle-form") as HTMLFormElement;
    fireEvent.submit(formEl);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        `/admin/branches/${BRANCH_A1}/vehicles`,
        { scroll: false },
      );
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("Test Hardening 1 & 3 (Deleted branch guard + View Details secondary pricing & timestamps)", async () => {
    const BRANCH_DELETED = "22222222-2222-4000-8000-000000000099";
    dbState.branches.push({
      id: BRANCH_DELETED,
      organization_id: ORG_A,
      name: "Closed Branch",
      city: "Sydney",
      state: "NSW",
      suburb: "Penrith",
      address: "99 High St",
      status: "deleted",
      is_deleted: true,
      phone: "0290009999",
    });

    const vehA1 = dbState.vehicles.find((v) => v.id === VEH_A1)!;
    vehA1.hourly_rate_aud = 25;
    vehA1.weekend_rate_aud = 145;
    vehA1.monthly_rate_aud = 2400;
    vehA1.extra_distance_fee_aud = 0.5;
    vehA1.free_delivery = true;
    vehA1.free_cancellation = false;
    vehA1.no_hidden_fees = true;

    const { getAdminVendorFleetData } = await import("@/lib/admin/vendor-fleet");
    const { updateVehicle } = await import("@/app/vendor/vehicles/actions");

    // 1. Deleted branch URL shortcut must return null so page triggers notFound()
    const deletedBranchData = await getAdminVendorFleetData({
      branchId: BRANCH_DELETED,
    });
    expect(deletedBranchData).toBeNull();

    // 2. updateVehicle rejects reassigning vehicle to a soft-deleted branch
    const reassignFd = new FormData();
    reassignFd.set("vehicleId", VEH_A1);
    reassignFd.set("organizationId", ORG_A);
    reassignFd.set("branchId", BRANCH_DELETED);
    const reassignRes = await updateVehicle(reassignFd);
    expect(reassignRes.success).toBe(false);
    if (!reassignRes.success) {
      expect(reassignRes.error).toContain("deleted branch");
    }
    expect(dbState.vehicles.find((v) => v.id === VEH_A1)?.branch_id).toBe(BRANCH_A1);

    // 3. View Details modal renders secondary pricing, policy flags, and formatted timestamps
    const fleetData = (await getAdminVendorFleetData({
      vendorId: ORG_A,
    })) as AdminVendorFleetData;
    render(
      <AdminVendorFleetManager
        data={fleetData}
        basePath={`/admin/vendors/${ORG_A}/listings`}
        createMode={false}
      />,
    );

    fireEvent.click(screen.getAllByRole("button", { name: /View/i })[0]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("$25 AUD")).toBeTruthy();
    expect(within(dialog).getByText("$145 AUD")).toBeTruthy();
    expect(within(dialog).getByText("$2400 AUD")).toBeTruthy();
    expect(within(dialog).getByText("$0.5 AUD/km")).toBeTruthy();
    expect(within(dialog).getByText("Free Delivery: Yes")).toBeTruthy();
    expect(within(dialog).getByText("Free Cancellation: No")).toBeTruthy();
    expect(within(dialog).getByText("No Hidden Fees: Yes")).toBeTruthy();
    expect(within(dialog).getByText("Created At")).toBeTruthy();
    expect(within(dialog).getByText("Updated At")).toBeTruthy();
    expect(within(dialog).getByText("01/11/2026")).toBeTruthy();
    expect(within(dialog).getByText("02/11/2026")).toBeTruthy();
  });

  it("Test Hardening 4a (Page Component Auth): blocks unauthorized users on AdminVendorListingsPage and AdminBranchVehiclesPage", async () => {
    const { default: AdminVendorListingsPage } = await import(
      "@/app/admin/vendors/[vendorId]/listings/page"
    );
    const { default: AdminBranchVehiclesPage } = await import(
      "@/app/admin/branches/[branchId]/vehicles/page"
    );

    isSuperAdminMock = false;
    currentUser = {
      id: MODERATOR_ID,
      email: "mod@hirecarmarketplace.com.au",
    };

    await expect(
      AdminVendorListingsPage({
        params: Promise.resolve({ vendorId: ORG_A }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("super_admin_only");

    await expect(
      AdminBranchVehiclesPage({
        params: Promise.resolve({ branchId: BRANCH_A1 }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("super_admin_only");
  });

  it("Test Hardening 4b (Server Action Auth): rejects unauthorized updateVehicle, deleteVehicle, and uploadTempVehicleImage without mutating data", async () => {
    const { updateVehicle, deleteVehicle } = await import(
      "@/app/vendor/vehicles/actions"
    );
    const { uploadTempVehicleImage } = await import(
      "@/app/vendor/vehicles/image-actions"
    );

    isSuperAdminMock = false;
    isOrgMemberMock = false;
    currentUser = {
      id: MODERATOR_ID,
      email: "mod@hirecarmarketplace.com.au",
    };

    const updFd = new FormData();
    updFd.set("vehicleId", VEH_A1);
    updFd.set("organizationId", ORG_A);
    updFd.set("pricePerDayAud", "999");

    const updRes = await updateVehicle(updFd);
    expect(updRes.success).toBe(false);
    if (!updRes.success) {
      expect(updRes.error).toContain("permission");
    }
    expect(dbState.vehicles.find((v) => v.id === VEH_A1)?.price_per_day_aud).toBe(120);

    const delFd = new FormData();
    delFd.set("vehicleId", VEH_A1);
    delFd.set("organizationId", ORG_A);
    await expect(deleteVehicle(delFd)).rejects.toThrow(/permission/i);
    expect(dbState.vehicles.find((v) => v.id === VEH_A1)?.status).toBe("approved");

    const uploadFd = new FormData();
    uploadFd.set("organizationId", ORG_A);
    uploadFd.set("file", new File(["bytes"], "photo.png", { type: "image/png" }));
    await expect(uploadTempVehicleImage(uploadFd)).rejects.toThrow(/permission/i);
    expect(dbState.vehicle_images).toHaveLength(1);
  });

  it("Test Existing Fleet Visibility: surfaces draft, pending, approved, and suspended vendor vehicles in both vendor and branch views while excluding soft-deleted rows", async () => {
    const VEH_DRAFT = "33333333-3333-4000-8000-000000000004";
    const VEH_DELETED = "33333333-3333-4000-8000-000000000005";

    dbState.vehicles.push(
      {
        id: VEH_DRAFT,
        organization_id: ORG_A,
        branch_id: BRANCH_A1,
        slug: "2024-mazda-cx5-draft",
        title: "2024 Mazda CX-5 Draft",
        make: "Mazda",
        model: "CX-5",
        year: 2024,
        seats: 5,
        fuel: "Petrol",
        transmission: "Automatic",
        category: "SUV",
        price_per_day_aud: 98,
        status: "draft",
        is_deleted: false,
        created_at: "2026-11-05T00:00:00Z",
        updated_at: "2026-11-05T00:00:00Z",
      },
      {
        id: VEH_DELETED,
        organization_id: ORG_A,
        branch_id: BRANCH_A1,
        slug: "2022-honda-civic-deleted",
        title: "2022 Honda Civic Deleted",
        make: "Honda",
        model: "Civic",
        year: 2022,
        seats: 5,
        fuel: "Petrol",
        transmission: "Automatic",
        category: "Sedan",
        price_per_day_aud: 65,
        status: "deleted",
        is_deleted: true,
        created_at: "2026-11-06T00:00:00Z",
        updated_at: "2026-11-06T00:00:00Z",
      },
    );

    const { getAdminVendorFleetData } = await import("@/lib/admin/vendor-fleet");

    const vendorFleet = (await getAdminVendorFleetData({
      vendorId: ORG_A,
    })) as AdminVendorFleetData;
    expect(vendorFleet.vehicles.map((v) => v.id)).toContain(VEH_A1);
    expect(vendorFleet.vehicles.map((v) => v.id)).toContain(VEH_A2);
    expect(vendorFleet.vehicles.map((v) => v.id)).toContain(VEH_DRAFT);
    expect(vendorFleet.vehicles.map((v) => v.id)).not.toContain(VEH_DELETED);
    expect(vendorFleet.counts.total).toBe(3);

    const branchFleet = (await getAdminVendorFleetData({
      branchId: BRANCH_A1,
    })) as AdminVendorFleetData;
    expect(branchFleet.vehicles.map((v) => v.id)).toContain(VEH_A1);
    expect(branchFleet.vehicles.map((v) => v.id)).toContain(VEH_DRAFT);
    expect(branchFleet.vehicles.map((v) => v.id)).not.toContain(VEH_A2);
    expect(branchFleet.vehicles.map((v) => v.id)).not.toContain(VEH_DELETED);

    render(
      <AdminVendorFleetManager
        data={branchFleet}
        basePath={`/admin/branches/${BRANCH_A1}/vehicles`}
        createMode={false}
      />,
    );
    expect(screen.getByText("2024 Kia Carnival")).toBeTruthy();
    expect(screen.getByText("2024 Mazda CX-5 Draft")).toBeTruthy();
    expect(screen.queryByText("2022 Honda Civic Deleted")).toBeNull();

    // Manual Refresh fallback button triggers router.refresh()
    fireEvent.click(screen.getByRole("button", { name: /^Refresh$/i }));
    expect(refreshMock).toHaveBeenCalled();
  });

  it("Test Auto-Refresh Sequencing: revalidates concrete and dynamic routes, closes createMode via router.replace, and triggers post-navigation router.refresh()", async () => {
    const { getAdminVendorFleetData } = await import("@/lib/admin/vendor-fleet");

    const initialData = (await getAdminVendorFleetData({
      vendorId: ORG_A,
    })) as AdminVendorFleetData;

    const { rerender } = render(
      <AdminVendorFleetManager
        data={initialData}
        basePath={`/admin/vendors/${ORG_A}/listings`}
        createMode={true}
      />,
    );

    fireEvent.change(screen.getByLabelText("Branch Location"), {
      target: { value: BRANCH_A1 },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g., 2023 Toyota Camry Hybrid"), {
      target: { value: "2025 Honda Accord Auto" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g., Toyota"), {
      target: { value: "Honda" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g., Camry"), {
      target: { value: "Accord" },
    });
    fireEvent.change(screen.getByLabelText("Year"), { target: { value: "2025" } });
    fireEvent.change(screen.getByPlaceholderText("75"), { target: { value: "115" } });

    const formEl = document.getElementById("vehicle-form") as HTMLFormElement;
    fireEvent.submit(formEl);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(`/admin/vendors/${ORG_A}/listings`, {
        scroll: false,
      });
      expect(revalidatePathMock).toHaveBeenCalledWith(
        `/admin/vendors/${ORG_A}/listings`,
      );
      expect(revalidatePathMock).toHaveBeenCalledWith(
        "/admin/vendors/[vendorId]/listings",
        "page",
      );
      expect(revalidatePathMock).toHaveBeenCalledWith(
        "/admin/branches/[branchId]/vehicles",
        "page",
      );
    });

    const refreshedData = (await getAdminVendorFleetData({
      vendorId: ORG_A,
    })) as AdminVendorFleetData;
    rerender(
      <AdminVendorFleetManager
        data={refreshedData}
        basePath={`/admin/vendors/${ORG_A}/listings`}
        createMode={false}
      />,
    );

    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalled();
      expect(screen.getByText("2025 Honda Accord Auto")).toBeTruthy();
    });
  });
});
