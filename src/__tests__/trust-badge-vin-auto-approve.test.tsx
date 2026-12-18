/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const ORG_ID = "11111111-1111-4000-8000-000000000010";
const BRANCH_ID = "22222222-2222-4000-8000-000000000020";
const SUSPENDED_VEH_ID = "33333333-3333-4000-8000-000000000030";
const APPROVED_VEH_ID = "44444444-4444-4000-8000-000000000040";
const ADMIN_USER_ID = "99999999-9999-4000-8000-000000000099";

const mockState = vi.hoisted(() => ({
  isOwner: true,
  isAdmin: true,
  aiModerationResult: { isApproved: true, confidence: 0.99, reason: "OK" } as {
    isApproved: boolean;
    confidence: number;
    reason: string;
    flagSeverity?: "low" | "medium" | "high" | "critical";
  },
  hasActiveSubscription: true,
  vehicles: new Map<string, Record<string, unknown>>(),
  vehicleFeatures: [] as Array<Record<string, unknown>>,
  searchIndexJobs: [] as Array<Record<string, unknown>>,
  fraudFlags: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  adminActionLogs: [] as Array<Record<string, unknown>>,
  processSearchIndexJobsMock: vi.fn(async () => ({ processed: 1, errors: [] })),
  deleteVehicleDocumentMock: vi.fn(async () => ({ deleted: true })),
  invalidatePseoMock: vi.fn(async () => undefined),
  routerRefreshMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  revalidateTagMock: vi.fn(),
  updateTagMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockState.routerRefreshMock,
    push: vi.fn(),
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockState.revalidatePathMock,
  revalidateTag: mockState.revalidateTagMock,
  updateTag: mockState.updateTagMock,
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { fill, priority, fetchPriority, unoptimized, sizes, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} />;
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => ({ id: "vendor-user-1", email: "vendor@example.com" })),
  requireAdminRole: vi.fn(async () => {
    if (!mockState.isAdmin) throw new Error("Forbidden");
    return { id: ADMIN_USER_ID, email: "admin@hirecar.com.au" };
  }),
  requireOwnerOrSuperAdmin: vi.fn(async () => {
    if (!mockState.isOwner) throw new Error("Owner/SuperAdmin required");
    return { id: ADMIN_USER_ID, email: "owner@hirecar.com.au" };
  }),
  userIsOwnerOrSuperAdmin: vi.fn(async () => mockState.isOwner),
}));

vi.mock("@/lib/data/vendor", () => ({
  ensureUserCanManageOrganization: vi.fn(async () => undefined),
  getVehicleLimitInfo: vi.fn(async () => ({
    currentCount: 1,
    limit: 50,
    hasLimit: true,
    canAddMore: true,
    planCode: "pro",
    hasActiveSubscription: mockState.hasActiveSubscription,
  })),
  invalidateVendorMetrics: vi.fn(),
}));

vi.mock("@/lib/ai/vehicle-moderation", () => ({
  evaluateVehicleListing: vi.fn(async () => mockState.aiModerationResult),
}));

vi.mock("@/lib/search/typesense", () => ({
  processSearchIndexJobs: mockState.processSearchIndexJobsMock,
  deleteVehicleDocument: mockState.deleteVehicleDocumentMock,
}));

vi.mock("@/lib/seo/vehicle-invalidation", () => ({
  invalidatePseoForVehicle: mockState.invalidatePseoMock,
}));

vi.mock("@/lib/storage/vehicle-images", () => ({
  promoteVehicleImagesToPublicBucket: vi.fn(async () => undefined),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let pendingOp: "select" | "insert" | "update" | "delete" = "select";
      let payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;

      const applyFilters = (rows: Array<Record<string, unknown>>) =>
        rows.filter((r) => filters.every((fn) => fn(r)));

      const resolveTable = (): Array<Record<string, unknown>> => {
        if (table === "vehicles") return Array.from(mockState.vehicles.values());
        if (table === "organizations") {
          return [{ id: ORG_ID, status: "approved" }];
        }
        if (table === "branches") {
          return [{ id: BRANCH_ID, organization_id: ORG_ID, status: "approved" }];
        }
        return [];
      };

      const execute = async () => {
        if (pendingOp === "insert") {
          const rows = Array.isArray(payload) ? payload : [payload!];
          if (table === "vehicles") {
            const id = "55555555-5555-4000-8000-000000000050";
            const inserted = { id, is_deleted: false, ...rows[0] };
            mockState.vehicles.set(id, inserted);
            return { data: inserted, error: null };
          }
          if (table === "vehicle_features") {
            mockState.vehicleFeatures.push(...rows);
            return { data: rows, error: null };
          }
          if (table === "search_index_jobs") {
            mockState.searchIndexJobs.push(...rows);
            return { data: rows, error: null };
          }
          if (table === "fraud_flags") {
            mockState.fraudFlags.push(...rows);
            return { data: rows, error: null };
          }
          if (table === "audit_logs") {
            mockState.auditLogs.push(...rows);
            return { data: rows, error: null };
          }
          if (table === "admin_action_logs") {
            mockState.adminActionLogs.push(...rows);
            return { data: rows, error: null };
          }
          return { data: rows[0], error: null };
        }

        if (pendingOp === "update") {
          if (table === "vehicles") {
            const matched = applyFilters(Array.from(mockState.vehicles.values()));
            matched.forEach((row) => {
              Object.assign(row, payload);
            });
            return { data: matched[0] ?? null, error: null };
          }
          return { data: null, error: null };
        }

        if (pendingOp === "delete") {
          return { data: null, error: null };
        }

        const matched = applyFilters(resolveTable()).map((row) => {
          if (table === "vehicles") {
            return {
              ...row,
              organizations: { status: "approved" },
              branches: [{ id: BRANCH_ID, status: "approved" }],
            };
          }
          if (table === "organizations") {
            return {
              ...row,
              branches: [{ id: BRANCH_ID, status: "approved" }],
            };
          }
          return row;
        });

        return { data: matched, count: matched.length, error: null };
      };

      const builder: Record<string, unknown> = {
        select: () => builder,
        insert: (data: Record<string, unknown> | Array<Record<string, unknown>>) => {
          pendingOp = "insert";
          payload = data;
          return builder;
        },
        update: (data: Record<string, unknown>) => {
          pendingOp = "update";
          payload = data;
          return builder;
        },
        delete: () => {
          pendingOp = "delete";
          return builder;
        },
        eq: (col: string, val: unknown) => {
          if (col.includes(".")) {
            filters.push(() => true);
          } else {
            filters.push((r) => r[col] === val);
          }
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        gte: () => builder,
        contains: () => builder,
        order: () => builder,
        limit: () => builder,
        single: async () => {
          const res = await execute();
          const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
          return { data: row, error: res.error };
        },
        maybeSingle: async () => {
          const res = await execute();
          const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
          return { data: row, error: res.error };
        },
        then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
          execute().then(resolve, reject),
      };

      return builder;
    },
  }),
}));

import { VehicleCard } from "@/components/vehicle-card";
import { AdminListingsTable } from "@/app/admin/listings/listings-table";
import { createVehicle, updateVehicle } from "@/app/vendor/vehicles/actions";
import { approveSuspendedVehiclesAction } from "@/app/admin/lifecycle-actions";
import type { Vehicle } from "@/lib/types";

const rootDir = path.resolve(__dirname, "../..");

const baseCardVehicle: Vehicle = {
  id: "veh-card-1",
  slug: "2024-toyota-corolla-melbourne",
  title: "2024 Toyota Corolla Ascent",
  make: "Toyota",
  model: "Corolla",
  year: 2024,
  seats: 5,
  fuel: "Petrol",
  transmission: "Automatic",
  category: "Sedan",
  pricePerDayAud: 65,
  weeklyRateAud: 390,
  city: "Melbourne",
  suburb: "Tullamarine",
  state: "VIC",
  imageUrl: "https://example.supabase.co/storage/v1/object/public/vehicle-images/corolla.jpg",
  vendorName: "Melbourne Fleet",
  vendorSlug: "melbourne-fleet",
  branchName: "Melbourne Airport",
  verified: true,
};

function makeMinimalVehicleFormData(overrides?: Record<string, string>) {
  const fd = new FormData();
  fd.set("organizationId", ORG_ID);
  fd.set("branchId", BRANCH_ID);
  fd.set("title", "2024 Hyundai i30 Active");
  fd.set("make", "Hyundai");
  fd.set("model", "i30");
  fd.set("year", "2024");
  fd.set("seats", "5");
  fd.set("fuel", "Petrol");
  fd.set("transmission", "Automatic");
  fd.set("category", "Hatchback");
  fd.set("pricePerDayAud", "58");
  if (overrides) {
    Object.entries(overrides).forEach(([k, v]) => fd.set(k, v));
  }
  return fd;
}

describe("Trust Copy, Data-Driven No Hidden Fees Badge, Optional VIN & Auto-Approve QA", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockState.isOwner = true;
    mockState.isAdmin = true;
    mockState.hasActiveSubscription = true;
    mockState.aiModerationResult = { isApproved: true, confidence: 0.99, reason: "OK" };
    mockState.vehicles.clear();
    mockState.vehicleFeatures = [];
    mockState.searchIndexJobs = [];
    mockState.fraudFlags = [];
    mockState.auditLogs = [];
    mockState.adminActionLogs = [];

    mockState.vehicles.set(SUSPENDED_VEH_ID, {
      id: SUSPENDED_VEH_ID,
      slug: "2023-kia-cerato-suspended",
      title: "2023 Kia Cerato",
      make: "Kia",
      model: "Cerato",
      year: 2023,
      category: "Sedan",
      price_per_day_aud: 60,
      status: "suspended",
      is_deleted: false,
      organization_id: ORG_ID,
      branch_id: BRANCH_ID,
      vin: null,
      license_plate: null,
      color: null,
    });

    mockState.vehicles.set(APPROVED_VEH_ID, {
      id: APPROVED_VEH_ID,
      slug: "2024-mazda-cx5-approved",
      title: "2024 Mazda CX-5",
      make: "Mazda",
      model: "CX-5",
      year: 2024,
      category: "SUV",
      price_per_day_aud: 85,
      status: "approved",
      is_deleted: false,
      organization_id: ORG_ID,
      branch_id: BRANCH_ID,
      vin: "VIN-OLD-123",
      license_plate: "VIC-999",
      color: "Silver",
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("Change 1: updates 'Why Hire Car' trust copy on /cars/[slug] cleanly while preserving the other three lines", () => {
    const detailPageSrc = fs.readFileSync(
      path.join(rootDir, "src/app/(public)/cars/[slug]/page.tsx"),
      "utf-8",
    );

    expect(detailPageSrc).toContain("Verified vendor listings");
    expect(detailPageSrc).toContain("No booking fees — vendor extras shown upfront");
    expect(detailPageSrc).toContain("Direct contact with operator");
    expect(detailPageSrc).toContain("Australia-wide coverage");
    expect(detailPageSrc).not.toContain("No booking fees or hidden charges");
  });

  it("Change 2: renders 'No hidden fees' badge on VehicleCard ONLY when noHiddenFees === true", () => {
    for (const variant of ["grid", "list"] as const) {
      const enabled = render(
        <VehicleCard vehicle={{ ...baseCardVehicle, noHiddenFees: true }} variant={variant} />,
      );
      expect(enabled.getByTestId("no-hidden-fees-badge").textContent).toContain("No hidden fees");
      enabled.unmount();

      const disabled = render(
        <VehicleCard vehicle={{ ...baseCardVehicle, noHiddenFees: false }} variant={variant} />,
      );
      expect(disabled.queryByTestId("no-hidden-fees-badge")).toBeNull();
      expect(disabled.container.textContent).not.toContain("No hidden fees");
      disabled.unmount();

      const omitted = render(
        <VehicleCard vehicle={baseCardVehicle} variant={variant} />,
      );
      expect(omitted.queryByTestId("no-hidden-fees-badge")).toBeNull();
      expect(omitted.container.textContent).not.toContain("No hidden fees");
      omitted.unmount();
    }
  });

  it("Change 2 (Mappers): wires no_hidden_fees across featured, public similar/detail, vendor profile, saved, and Typesense", () => {
    const featuredSrc = fs.readFileSync(path.join(rootDir, "src/lib/data/featured.ts"), "utf-8");
    expect(featuredSrc).toContain("no_hidden_fees");
    expect(featuredSrc).toContain("noHiddenFees: row.no_hidden_fees === true");
    expect(featuredSrc).not.toContain("noHiddenFees: false");

    const publicSrc = fs.readFileSync(path.join(rootDir, "src/lib/data/public.ts"), "utf-8");
    expect(publicSrc).toContain("no_hidden_fees");
    expect(publicSrc).toContain("noHiddenFees:");

    const detailSrc = fs.readFileSync(path.join(rootDir, "src/app/(public)/cars/[slug]/page.tsx"), "utf-8");
    expect(detailSrc).toContain("no_hidden_fees?: boolean | null");
    expect(detailSrc).toContain('data-testid="detail-no-hidden-fees-badge"');

    const vendorStorefrontSrc = fs.readFileSync(
      path.join(rootDir, "src/app/(public)/vendors/[slug]/page.tsx"),
      "utf-8",
    );
    expect(vendorStorefrontSrc).toContain("no_hidden_fees");
    expect(vendorStorefrontSrc).toContain("noHiddenFees:");

    const savedSrc = fs.readFileSync(path.join(rootDir, "src/app/customer/saved/page.tsx"), "utf-8");
    expect(savedSrc).toContain("no_hidden_fees");
    expect(savedSrc).toContain("noHiddenFees:");
  });

  it("Change 3 & 4: creates minimally-valid vehicle WITHOUT VIN/plate/color as 'approved' and indexes into Typesense", async () => {
    const fd = makeMinimalVehicleFormData();
    const res = await createVehicle(fd);

    expect(res.success).toBe(true);
    if (!res.success) return;

    const created = mockState.vehicles.get(res.vehicleId);
    expect(created).toBeDefined();
    expect(created?.status).toBe("approved");
    expect(created?.vin).toBeNull();
    expect(created?.license_plate).toBeNull();
    expect(created?.color).toBeNull();

    expect(
      mockState.searchIndexJobs.some(
        (j) => j.vehicle_id === res.vehicleId && j.operation === "upsert",
      ),
    ).toBe(true);
    expect(mockState.processSearchIndexJobsMock).toHaveBeenCalled();
    expect(mockState.invalidatePseoMock).toHaveBeenCalledWith(expect.anything(), res.vehicleId);
  });

  it("Change 3 & 4: re-saving an incomplete approved vehicle keeps status 'approved' even after clearing VIN/plate/color", async () => {
    const fd = new FormData();
    fd.set("vehicleId", APPROVED_VEH_ID);
    fd.set("organizationId", ORG_ID);
    fd.set("branchId", BRANCH_ID);
    fd.set("title", "2024 Mazda CX-5 Updated");
    fd.set("vin", "");
    fd.set("licensePlate", "");
    fd.set("color", "");

    const res = await updateVehicle(fd);
    expect(res.success).toBe(true);

    const updated = mockState.vehicles.get(APPROVED_VEH_ID);
    expect(updated?.status).toBe("approved");
    expect(updated?.vin).toBeNull();
    expect(updated?.license_plate).toBeNull();
    expect(updated?.color).toBeNull();
  });

  it("Change 4: keeps AI moderation advisory (logs fraud_flags without auto-suspending newly created vehicles)", async () => {
    mockState.aiModerationResult = {
      isApproved: false,
      confidence: 0.95,
      reason: "Suspicious pricing mismatch",
      flagSeverity: "high",
    };

    const res = await createVehicle(
      makeMinimalVehicleFormData({ title: "Spam Luxury Deal $20" }),
    );
    expect(res.success).toBe(true);
    if (!res.success) return;

    expect(mockState.vehicles.get(res.vehicleId)?.status).toBe("approved");
    expect(mockState.fraudFlags.length).toBeGreaterThanOrEqual(1);
  });

  it("Change 3 (Form & Fleet UI): does not mark VIN/plate/color as required to activate", () => {
    const formSrc = fs.readFileSync(
      path.join(rootDir, "src/app/vendor/vehicles/vehicle-form.tsx"),
      "utf-8",
    );
    expect(formSrc).not.toContain("VIN, License Plate & Color are required to activate listing");
    expect(formSrc).toContain("Optional internal details");

    const fleetPageSrc = fs.readFileSync(
      path.join(rootDir, "src/app/vendor/vehicles/page.tsx"),
      "utf-8",
    );
    expect(fleetPageSrc).not.toContain("VIN or License Plate");
  });

  it("Change 5: approveSuspendedVehiclesAction enforces owner/super_admin gate, activates suspended rows, skips non-suspended, and triggers batch UI", async () => {
    mockState.isOwner = false;
    const denied = await approveSuspendedVehiclesAction([SUSPENDED_VEH_ID]);
    expect(denied.success).toBe(false);
    expect(mockState.vehicles.get(SUSPENDED_VEH_ID)?.status).toBe("suspended");

    mockState.isOwner = true;
    const res = await approveSuspendedVehiclesAction([SUSPENDED_VEH_ID, APPROVED_VEH_ID]);
    expect(res.success).toBe(true);
    expect(res.data?.approvedIds).toEqual([SUSPENDED_VEH_ID]);
    expect(res.data?.skippedIds).toEqual([APPROVED_VEH_ID]);
    expect(mockState.vehicles.get(SUSPENDED_VEH_ID)?.status).toBe("approved");
    expect(mockState.adminActionLogs.length).toBe(1);

    // Reset suspended row to test batch button inside AdminListingsTable
    mockState.vehicles.get(SUSPENDED_VEH_ID)!.status = "suspended";

    render(
      <AdminListingsTable
        statusFilter="suspended"
        data={[
          {
            id: SUSPENDED_VEH_ID,
            slug: "2023-kia-cerato-suspended",
            title: "2023 Kia Cerato",
            category: "Sedan",
            fuel: "Petrol",
            transmission: "Automatic",
            seats: 5,
            price_per_day_aud: 60,
            status: "suspended",
            image_url: "/vehicle-placeholder.jpg",
            vendor_name: "Melbourne Fleet",
            vendor_slug: "melbourne-fleet",
            vendor_status: "approved",
            branch_name: "Melbourne Airport",
            branch_city: "Melbourne",
            branch_state: "VIC",
            created_at: "2026-12-01T00:00:00Z",
            suspended_at: "2026-12-02T00:00:00Z",
          },
        ]}
      />,
    );

    const batchTrigger = screen.getByRole("button", {
      name: /Approve Filtered Suspended \(1\)/i,
    });
    fireEvent.click(batchTrigger);

    const confirmBtn = screen.getByRole("button", { name: /Confirm Approve \(1\)/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockState.vehicles.get(SUSPENDED_VEH_ID)?.status).toBe("approved");
    });
  });
});
