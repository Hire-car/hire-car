import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG_ID = "11111111-1111-4000-8000-000000000010";
const USER_ID = "user-vendor-1";

type Row = Record<string, unknown>;

let mockAdminClientFactory: () => unknown;

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => ({ id: USER_ID, email: "vendor@example.com" })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => mockAdminClientFactory(),
}));

describe("Vendor dashboard & vehicles read hotfix regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getVehicleLimitInfo never sends 'archived' enum literal and excludes deleted/is_deleted rows", async () => {
    const vehicleRows: Row[] = [
      { id: "v-1", organization_id: ORG_ID, status: "approved", is_deleted: false },
      { id: "v-2", organization_id: ORG_ID, status: "pending", is_deleted: null },
      { id: "v-del", organization_id: ORG_ID, status: "deleted", is_deleted: true },
      { id: "v-soft", organization_id: ORG_ID, status: "approved", is_deleted: true },
      { id: "v-arch", organization_id: ORG_ID, status: "archived", is_deleted: false },
    ];

    const observedFilters: Array<{ op: string; args: unknown[] }> = [];

    mockAdminClientFactory = () => ({
      from: (table: string) => {
        if (table === "vehicles") {
          let filtered = [...vehicleRows];
          let invalidEnumError = false;

          const builder = {
            select: () => builder,
            eq: (col: string, val: unknown) => {
              filtered = filtered.filter((r) => r[col] === val);
              return builder;
            },
            in: (col: string, vals: readonly unknown[]) => {
              observedFilters.push({ op: "in", args: [col, vals] });
              filtered = filtered.filter((r) => vals.includes(r[col]));
              return builder;
            },
            neq: (col: string, val: unknown) => {
              observedFilters.push({ op: "neq", args: [col, val] });
              if (col === "status" && val === "archived") {
                // Replicate Postgres HEAD error on missing enum label
                invalidEnumError = true;
              }
              filtered = filtered.filter((r) => r[col] !== val);
              return builder;
            },
            or: (expr: string) => {
              observedFilters.push({ op: "or", args: [expr] });
              if (expr.includes("is_deleted")) {
                filtered = filtered.filter(
                  (r) => r.is_deleted === null || r.is_deleted === false,
                );
              }
              return builder;
            },
            then: (
              onFulfilled: (val: { count: number | null; error: { message: string; code: string } | null }) => unknown,
            ) =>
              Promise.resolve(
                invalidEnumError
                  ? { count: null, error: { message: "", code: "22P02" } }
                  : { count: filtered.length, error: null },
              ).then(onFulfilled),
          };
          return builder;
        }

        if (table === "subscriptions") {
          const q = {
            select: () => q,
            eq: () => q,
            in: () => q,
            maybeSingle: async () => ({
              data: { plan_code: "growth", status: "active", current_period_end: null },
              error: null,
            }),
          };
          return q;
        }

        if (table === "plans") {
          const q = {
            select: () => q,
            eq: () => q,
            maybeSingle: async () => ({
              data: { code: "growth", name: "Growth", vehicle_limit: 20 },
              error: null,
            }),
          };
          return q;
        }

        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        };
      },
    });

    const { getVehicleLimitInfo } = await import("@/lib/data/vendor");
    const limitInfo = await getVehicleLimitInfo(ORG_ID);

    expect(observedFilters.some((f) => f.op === "neq" && f.args[1] === "archived")).toBe(
      false,
    );
    expect(limitInfo.currentCount).toBe(2);
    expect(limitInfo.limit).toBe(20);
    expect(limitInfo.hasActiveSubscription).toBe(true);
    expect(limitInfo.canAddMore).toBe(true);
  });

  it("getVehicleLimitInfo falls back cleanly when is_deleted column does not exist", async () => {
    let queryAttempt = 0;

    mockAdminClientFactory = () => ({
      from: (table: string) => {
        if (table === "vehicles") {
          let hasIsDeletedOr = false;
          const builder = {
            select: () => builder,
            eq: () => builder,
            in: () => builder,
            or: (expr: string) => {
              if (expr.includes("is_deleted")) hasIsDeletedOr = true;
              return builder;
            },
            then: (
              onFulfilled: (val: { count: number | null; error: { message: string; code: string } | null }) => unknown,
            ) => {
              queryAttempt += 1;
              if (hasIsDeletedOr) {
                return Promise.resolve({
                  count: null,
                  error: { message: "column vehicles.is_deleted does not exist", code: "42703" },
                }).then(onFulfilled);
              }
              return Promise.resolve({ count: 4, error: null }).then(onFulfilled);
            },
          };
          return builder;
        }

        if (table === "subscriptions") {
          const q = {
            select: () => q,
            eq: () => q,
            in: () => q,
            maybeSingle: async () => ({
              data: { plan_code: "starter", status: "active", current_period_end: null },
              error: null,
            }),
          };
          return q;
        }

        if (table === "plans") {
          const q = {
            select: () => q,
            eq: () => q,
            maybeSingle: async () => ({
              data: { code: "starter", name: "Starter", vehicle_limit: 5 },
              error: null,
            }),
          };
          return q;
        }

        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        };
      },
    });

    const { getVehicleLimitInfo } = await import("@/lib/data/vendor");
    const limitInfo = await getVehicleLimitInfo(ORG_ID);

    expect(queryAttempt).toBe(2);
    expect(limitInfo.currentCount).toBe(4);
    expect(limitInfo.canAddMore).toBe(true);
  });

  it("getOrganizationVehicles returns a valid shape when branch suburb is null and vehicle_images is empty", async () => {
    const mockVehicles = [
      {
        id: "veh-1",
        slug: "2024-kia-carnival",
        title: "2024 Kia Carnival",
        make: "Kia",
        model: "Carnival",
        year: 2024,
        category: "People mover",
        seats: 8,
        transmission: "Automatic",
        fuel: "Diesel",
        price_per_day_aud: 120,
        status: "approved",
        branches: { name: "Liverpool", city: "Sydney", state: "NSW", suburb: null },
        vehicle_images: [],
      },
      {
        id: "veh-2",
        slug: "2023-toyota-camry",
        title: "2023 Toyota Camry",
        make: "Toyota",
        model: "Camry",
        year: 2023,
        category: "Sedan",
        seats: 5,
        transmission: "Automatic",
        fuel: "Hybrid",
        price_per_day_aud: 75,
        status: "pending",
        branches: { name: "Parramatta", city: "Sydney", state: "NSW", suburb: "Parramatta" },
        vehicle_images: null,
      },
    ];

    const observedNeqArgs: unknown[] = [];

    mockAdminClientFactory = () => ({
      from: (table: string) => {
        if (table === "organization_members") {
          const q = {
            select: () => q,
            eq: () => q,
            in: () => q,
            maybeSingle: async () => ({ data: { role: "owner" }, error: null }),
            single: async () => ({ data: { role: "owner" }, error: null }),
          };
          return q;
        }

        if (table === "vehicles") {
          const builder = {
            select: () => builder,
            eq: () => builder,
            in: () => builder,
            neq: (_col: string, val: unknown) => {
              observedNeqArgs.push(val);
              return builder;
            },
            or: () => builder,
            order: () => builder,
            range: async () => ({
              data: mockVehicles,
              error: null,
              count: mockVehicles.length,
            }),
          };
          return builder;
        }

        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        };
      },
    });

    const { getOrganizationVehicles } = await import("@/app/vendor/vehicles/actions");
    const { formatBranchDisplayLocation } = await import("@/lib/locations/format");
    const { resolveVehicleImage } = await import("@/lib/image-utils");

    const res = await getOrganizationVehicles(ORG_ID, 1, 50);

    expect(observedNeqArgs).not.toContain("archived");
    expect(res.totalCount).toBe(2);
    expect(res.vehicles).toHaveLength(2);
    expect(res.vehicles[0].vehicle_images).toEqual([]);
    expect(res.vehicles[1].vehicle_images).toEqual([]);
    expect(formatBranchDisplayLocation(res.vehicles[0].branches)).toBe("Liverpool (Sydney)");
    expect(resolveVehicleImage("", res.vehicles[0].vehicle_images, res.vehicles[0].category)).toBeTruthy();
  });
});
