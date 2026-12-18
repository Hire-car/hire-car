/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

const ORG_ID = "11111111-1111-4000-8000-000000000101";
const BRANCH_ID = "22222222-2222-4000-8000-000000000202";
const ADMIN_SUSPENDED_VEH_ID = "33333333-3333-4000-8000-000000000303";

const mockState = vi.hoisted(() => ({
  hasActiveSubscription: true,
  aiModerationResult: {
    isApproved: false,
    confidence: 0.92,
    reason: "Advisory review triggered on short description",
    flagSeverity: "medium" as const,
  },
  vehicles: new Map<string, Record<string, unknown>>(),
  searchIndexJobs: [] as Array<Record<string, unknown>>,
  fraudFlags: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { fill, priority, fetchPriority, unoptimized, sizes, ...rest } = props;
    return (
      // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
      <img
        data-unoptimized={unoptimized ? "true" : "false"}
        data-sizes={typeof sizes === "string" ? sizes : ""}
        {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)}
      />
    );
  },
}));

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => ({ id: "vendor-user-1", email: "vendor@example.com" })),
  requireAdminRole: vi.fn(async () => ({ id: "admin-1", email: "admin@hirecar.com.au" })),
  requireOwnerOrSuperAdmin: vi.fn(async () => ({ id: "admin-1", email: "owner@hirecar.com.au" })),
  userIsOwnerOrSuperAdmin: vi.fn(async () => true),
}));

vi.mock("@/lib/admin/vendor-fleet", () => ({
  authorizeVehicleOrganizationAccess: vi.fn(async () => ({
    actorRole: "vendor" as const,
    organizationId: ORG_ID,
  })),
}));

vi.mock("@/lib/data/vendor", () => ({
  ensureUserCanManageOrganization: vi.fn(async () => undefined),
  getVehicleLimitInfo: vi.fn(async () => ({
    currentCount: 1,
    limit: 20,
    hasLimit: true,
    canAddMore: true,
    planCode: mockState.hasActiveSubscription ? "growth" : null,
    hasActiveSubscription: mockState.hasActiveSubscription,
  })),
  invalidateVendorMetrics: vi.fn(),
}));

vi.mock("@/lib/ai/vehicle-moderation", () => ({
  evaluateVehicleListing: vi.fn(async () => mockState.aiModerationResult),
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
          return [{ id: ORG_ID, status: "approved", branches: [{ id: BRANCH_ID, status: "approved" }] }];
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
            const id = `55555555-5555-4000-8000-${String(mockState.vehicles.size + 1).padStart(12, "0")}`;
            const inserted = { id, is_deleted: false, ...rows[0] };
            mockState.vehicles.set(id, inserted);
            return { data: inserted, error: null };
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
          return { data: rows[0], error: null };
        }

        if (pendingOp === "update") {
          if (table === "vehicles") {
            const matched = applyFilters(Array.from(mockState.vehicles.values()));
            matched.forEach((row) => Object.assign(row, payload));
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

import { BrandLogo } from "@/components/brand-logo";
import { VehicleCard, VehicleCardImageFrame } from "@/components/vehicle-card";
import { onboardingSchema, transferBranchSchema } from "@/lib/validation/schemas";
import { createVendorOrgSchema } from "@/lib/validation/admin-panel";
import { validateField } from "@/app/vendor/onboarding/_components/validation";
import { createVehicle, updateVehicle } from "@/app/vendor/vehicles/actions";
import type { Vehicle } from "@/lib/types";

const rootDir = path.resolve(__dirname, "../..");

const sampleVehicle: Vehicle = {
  id: "veh-polish-1",
  slug: "2024-kia-k4-gold-coast",
  title: "2024 Kia K4 Sedan",
  make: "Kia",
  model: "K4",
  year: 2024,
  seats: 5,
  fuel: "Petrol",
  transmission: "Automatic",
  category: "Sedan",
  pricePerDayAud: 79,
  weeklyRateAud: 490,
  city: "Gold Coast",
  state: "QLD",
  imageUrl: "https://example.supabase.co/storage/v1/object/public/vehicle-images/org/k4.jpg",
  vendorName: "Gold Coast Rentals",
  vendorSlug: "gold-coast-rentals",
  branchName: "Surfers Paradise",
  verified: true,
};

function makeMinimalVehicleFormData(overrides?: Record<string, string>) {
  const fd = new FormData();
  fd.set("organizationId", ORG_ID);
  fd.set("branchId", BRANCH_ID);
  fd.set("title", "2025 Toyota Corolla Ascent");
  fd.set("make", "Toyota");
  fd.set("model", "Corolla");
  fd.set("year", "2025");
  fd.set("seats", "5");
  fd.set("fuel", "Hybrid");
  fd.set("transmission", "Automatic");
  fd.set("category", "Hatchback");
  fd.set("pricePerDayAud", "68");
  if (overrides) {
    Object.entries(overrides).forEach(([k, v]) => fd.set(k, v));
  }
  return fd;
}

describe("Final Polish: Header Logo, Unified Card Image Frame & Listing Status Flow", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockState.hasActiveSubscription = true;
    mockState.aiModerationResult = {
      isApproved: false,
      confidence: 0.92,
      reason: "Advisory review triggered on short description",
      flagSeverity: "medium",
    };
    mockState.vehicles.clear();
    mockState.searchIndexJobs = [];
    mockState.fraudFlags = [];
    mockState.auditLogs = [];

    mockState.vehicles.set(ADMIN_SUSPENDED_VEH_ID, {
      id: ADMIN_SUSPENDED_VEH_ID,
      slug: "2023-audi-a4-admin-suspended",
      title: "2023 Audi A4",
      make: "Audi",
      model: "A4",
      year: 2023,
      category: "Sedan",
      price_per_day_aud: 120,
      status: "suspended",
      suspended_at: "2026-12-10T00:00:00Z",
      is_deleted: false,
      is_public: true,
      organization_id: ORG_ID,
      branch_id: BRANCH_ID,
    });
  });

  afterEach(() => {
    cleanup();
  });

  describe("Workstream 1 — Header Logo Size & Crisp Trimmed Asset", () => {
    it("renders BrandLogo with lossless-trimmed /LOGO-mark.png without md:h-[44px] override trap", () => {
      expect(fs.existsSync(path.join(rootDir, "public/LOGO.png"))).toBe(true);
      expect(fs.existsSync(path.join(rootDir, "public/LOGO-mark.png"))).toBe(true);

      const { container } = render(
        <BrandLogo
          priority
          className="h-[32px] w-[110px] sm:h-[37px] sm:w-[128px] lg:h-[40px] lg:w-[140px]"
          sizes="(max-width: 640px) 116px, (max-width: 1024px) 134px, 148px"
        />,
      );

      const wrapper = container.firstElementChild;
      expect(wrapper?.className).toContain("h-[32px]");
      expect(wrapper?.className).toContain("sm:h-[37px]");
      expect(wrapper?.className).toContain("lg:h-[40px]");
      expect(wrapper?.className).not.toContain("md:h-[44px]");

      const img = container.querySelector("img");
      expect(img?.getAttribute("src")).toBe("/LOGO-mark.png");
      expect(img?.getAttribute("data-unoptimized")).toBe("true");
      expect(img?.getAttribute("class")).toContain("object-contain");
    });

    it("keeps SiteHeader logo scaled cleanly and preserves DashboardShell admin badge & public link", () => {
      const headerSrc = fs.readFileSync(path.join(rootDir, "src/components/site-header.tsx"), "utf-8");
      expect(headerSrc).toContain("h-[32px] w-[110px]");
      expect(headerSrc).toContain("sm:h-[37px] sm:w-[128px]");
      expect(headerSrc).toContain("lg:h-[40px] lg:w-[140px]");

      const shellSrc = fs.readFileSync(path.join(rootDir, "src/components/dashboard-shell.tsx"), "utf-8");
      expect(shellSrc).toContain("Public marketplace");
      expect(shellSrc).toContain('{mode === "admin" ? "Admin" : "Vendor"}');
    });
  });

  describe("Workstream 2 — Unified VehicleCardImageFrame Across All Surfaces", () => {
    it("exports VehicleCardImageFrame and uses it uniformly with object-contain and bg-white across every variant", () => {
      expect(typeof VehicleCardImageFrame).toBe("function");

      for (const variant of ["default", "grid", "featured", "list", "compact"] as const) {
        const { container, unmount } = render(<VehicleCard vehicle={sampleVehicle} variant={variant} />);
        try {
          const frame = container.querySelector('[data-testid="vehicle-card-image-frame"]');
          expect(frame).not.toBeNull();
          expect(frame?.className).toContain("aspect-[7/5]");
          expect(frame?.className).toContain("bg-white");
          expect(frame?.className).not.toContain("bg-slate-100");
          expect(frame?.className).not.toMatch(/\bp-[0-9]/);

          const img = frame?.querySelector("img");
          expect(img).not.toBeNull();
          expect(img?.className).toContain("object-contain");
          expect(img?.className).toContain("object-center");
          expect(img?.className).not.toContain("object-cover");
          expect(img?.className).not.toContain("group-hover:scale");
        } finally {
          unmount();
        }
      }
    });

    it("verifies all public listing surfaces route through VehicleCard", () => {
      const publicSurfaces = [
        "src/app/page.tsx",
        "src/app/(public)/search/search-client.tsx",
        "src/components/locations/location-filter-results.tsx",
        "src/app/(public)/categories/[category]/page.tsx",
        "src/app/(public)/car-hire/[intent]/page.tsx",
        "src/app/(public)/vendors/[slug]/page.tsx",
        "src/components/similar-vehicles.tsx",
        "src/app/customer/saved/page.tsx",
      ];

      for (const relPath of publicSurfaces) {
        const src = fs.readFileSync(path.join(rootDir, relPath), "utf-8");
        expect(src).toContain("<VehicleCard");
      }
    });
  });

  describe("Workstream 3 — Live-by-Default Listing Flow, Optional ABN & Payment Visibility", () => {
    it("accepts blank/omitted ABN across onboarding, branch transfer, and admin vendor creation while rejecting malformed ABNs", () => {
      const onboardingWithoutAbn = onboardingSchema.safeParse({
        businessName: "Coastal Drive Rentals",
        abn: "",
        contactName: "Alex Taylor",
        phone: "0412345678",
        city: "Sydney",
        state: "NSW",
        address: "100 George Street",
        website: "",
        acceptedAgreement: true,
      });
      expect(onboardingWithoutAbn.success).toBe(true);
      expect(validateField("abn", "")).toBeUndefined();
      expect(validateField("abn", "12345")).toBeDefined();

      const transferWithoutAbn = transferBranchSchema.safeParse({
        branchId: BRANCH_ID,
        email: "owner@newagency.com.au",
        businessName: "Harbour Rentals",
        abn: "",
      });
      expect(transferWithoutAbn.success).toBe(true);

      const adminOrgWithoutAbn = createVendorOrgSchema.safeParse({
        name: "Bayside Fleet",
        billingEmail: "ops@baysidefleet.com.au",
        abn: "",
      });
      expect(adminOrgWithoutAbn.success).toBe(true);

      const adminOrgBadAbn = createVendorOrgSchema.safeParse({
        name: "Bayside Fleet",
        billingEmail: "ops@baysidefleet.com.au",
        abn: "12345",
      });
      expect(adminOrgBadAbn.success).toBe(false);
    });

    it("creates a vehicle with blank optional fields and 0 images as 'approved' even when AI moderation flags it", async () => {
      const res = await createVehicle(
        makeMinimalVehicleFormData({
          vin: "",
          licensePlate: "",
          color: "",
          notes: "",
        }),
      );

      expect(res.success).toBe(true);
      if (!res.success) return;

      const created = mockState.vehicles.get(res.vehicleId);
      expect(created?.status).toBe("approved");
      expect(created?.is_public).toBe(true);
      expect(created?.vin).toBeNull();
      expect(created?.license_plate).toBeNull();
      expect(created?.color).toBeNull();
      expect(created?.notes).toBeNull();
      // Advisory fraud flag logged for admin without auto-suspending
      expect(mockState.fraudFlags.length).toBe(1);
      expect(mockState.searchIndexJobs.some((j) => j.vehicle_id === res.vehicleId && j.operation === "upsert")).toBe(
        true,
      );
    });

    it("keeps manual admin suspensions intact when a vendor edits a suspended listing", async () => {
      const fd = new FormData();
      fd.set("vehicleId", ADMIN_SUSPENDED_VEH_ID);
      fd.set("organizationId", ORG_ID);
      fd.set("branchId", BRANCH_ID);
      fd.set("title", "2023 Audi A4 Updated");
      fd.set("pricePerDayAud", "125");

      const res = await updateVehicle(fd);
      expect(res.success).toBe(true);

      const row = mockState.vehicles.get(ADMIN_SUSPENDED_VEH_ID);
      expect(row?.status).toBe("suspended");
      expect(row?.suspended_at).toBe("2026-12-10T00:00:00Z");
    });

    it("preserves payment visibility enforcement in public search, featured, detail, and vendor storefront loaders", () => {
      const visibilityFiles = [
        "src/lib/search/typesense.ts",
        "src/lib/data/featured.ts",
        "src/lib/data/public.ts",
        "src/app/(public)/vendors/[slug]/page.tsx",
      ];

      for (const relPath of visibilityFiles) {
        const src = fs.readFileSync(path.join(rootDir, relPath), "utf-8");
        expect(src).toContain("is_public");
      }
    });
  });
});
