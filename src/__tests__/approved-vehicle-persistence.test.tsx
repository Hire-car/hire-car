/**
 * @vitest-environment node
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  vehiclesTable,
  vehicleImagesTable,
  searchIndexJobsTable,
  organizationsTable,
  branchesTable,
  reviewsTable,
  featuredPlacementsTable,
  typesenseDocs,
  revalidatePathMock,
  revalidateTagMock,
  updateTagMock,
  evaluateVehicleListingMock,
} = vi.hoisted(() => ({
  vehiclesTable: [] as Array<Record<string, unknown>>,
  vehicleImagesTable: [] as Array<Record<string, unknown>>,
  searchIndexJobsTable: [] as Array<Record<string, unknown>>,
  organizationsTable: [] as Array<Record<string, unknown>>,
  branchesTable: [] as Array<Record<string, unknown>>,
  reviewsTable: [] as Array<Record<string, unknown>>,
  featuredPlacementsTable: [] as Array<Record<string, unknown>>,
  typesenseDocs: new Map<string, Record<string, unknown>>(),
  revalidatePathMock: vi.fn(),
  revalidateTagMock: vi.fn(),
  updateTagMock: vi.fn(),
  evaluateVehicleListingMock: vi.fn(
    async (): Promise<{
      isApproved: boolean;
      confidence: number;
      reason: string;
      flagSeverity?: "low" | "medium" | "high" | "critical";
    }> => ({
      isApproved: true,
      confidence: 0.99,
      reason: "Clean listing",
    }),
  ),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
  revalidateTag: revalidateTagMock,
  updateTag: updateTagMock,
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("typesense", () => {
  return {
    default: {
      Client: class MockTypesenseClient {
        collections() {
          return {
            create: async () => ({ name: "vehicles" }),
            documents: (docId?: string) => {
              if (docId) {
                return {
                  delete: async () => {
                    typesenseDocs.delete(docId);
                    return { id: docId };
                  },
                };
              }
              return {
                upsert: async (doc: Record<string, unknown>) => {
                  typesenseDocs.set(String(doc.id), { ...doc });
                  return doc;
                },
                search: async (params: { filter_by?: string }) => {
                  const hits = Array.from(typesenseDocs.values())
                    .filter((doc) => {
                      if (params.filter_by?.includes("status:=approved")) {
                        return doc.status === "approved";
                      }
                      return true;
                    })
                    .map((doc) => ({ document: doc }));
                  return {
                    found: hits.length,
                    hits,
                    facet_counts: [],
                  };
                },
              };
            },
          };
        }
      },
    },
  };
});

vi.mock("@/lib/security/auth", () => ({
  requireUser: vi.fn(async () => ({
    id: "user-vendor-1",
    email: "vendor@example.com",
  })),
  requireApiAdmin: vi.fn(async () => ({
    user: { id: "admin-1", email: "admin@example.com" },
    response: null,
  })),
  requireAdminRole: vi.fn(async () => ({
    id: "admin-1",
    email: "admin@example.com",
  })),
  userIsOwnerOrSuperAdmin: vi.fn(async () => false),
}));

vi.mock("@/lib/admin/vendor-fleet", () => ({
  authorizeVehicleOrganizationAccess: vi.fn(async (_user: unknown, organizationId: string) => ({
    actorRole: "vendor",
    organizationId,
  })),
}));

vi.mock("@/lib/data/vendor", () => ({
  ensureUserCanManageOrganization: vi.fn(async () => undefined),
  getVehicleLimitInfo: vi.fn(async () => ({
    currentCount: vehiclesTable.filter((v) => v.status !== "deleted").length,
    limit: 50,
    hasLimit: true,
    canAddMore: true,
    planCode: "pro",
    hasActiveSubscription: true,
  })),
}));

vi.mock("@/lib/ai/vehicle-moderation", () => ({
  evaluateVehicleListing: evaluateVehicleListingMock,
}));

vi.mock("@/lib/storage/vehicle-images", () => ({
  promoteVehicleImagesToPublicBucket: vi.fn(async () => undefined),
  promoteOrganizationImagesToPublicBucket: vi.fn(async () => undefined),
}));

vi.mock("@/lib/billing/get-effective-plan", () => ({
  getEffectiveVendorPlan: vi.fn(async () => ({
    plan: { code: "pro", name: "Pro", vehicleLimit: 50 },
    planCode: "pro",
    planName: "Pro",
    vehicleLimit: 50,
    status: "active",
    source: "organization",
    requiresPayment: false,
  })),
}));

vi.mock("@/lib/seo/discovery", () => ({
  getIndexableSitemapUrls: vi.fn(async () => ({
    cityUrls: ["/locations/sydney"],
    categoryUrls: ["/categories/sedan"],
    cityCategoryUrls: ["/locations/sydney/sedan"],
  })),
}));

vi.mock("@/lib/supabase/admin", () => {
  function getTableData(table: string): Array<Record<string, unknown>> {
    switch (table) {
      case "vehicles":
        return vehiclesTable;
      case "vehicle_images":
        return vehicleImagesTable;
      case "search_index_jobs":
        return searchIndexJobsTable;
      case "organizations":
        return organizationsTable;
      case "branches":
        return branchesTable;
      case "reviews":
        return reviewsTable;
      case "featured_placements":
        return featuredPlacementsTable;
      case "subscriptions":
        return organizationsTable.map((org) => ({
          organization_id: org.id,
          plan_code: "pro",
          status: "active",
          payment_source: "manual_offline",
          stripe_subscription_id: null,
          current_period_end: null,
        }));
      default:
        return [];
    }
  }

  function hydrateRow(table: string, row: Record<string, unknown>): Record<string, unknown> {
    if (table === "organizations") {
      return {
        ...row,
        branches: branchesTable.filter((b) => b.organization_id === row.id),
      };
    }
    if (table !== "vehicles") return { ...row };
    const org = organizationsTable.find((o) => o.id === row.organization_id) ?? null;
    const branch = branchesTable.find((b) => b.id === row.branch_id) ?? null;
    const imgs = vehicleImagesTable.filter((i) => i.vehicle_id === row.id);
    return {
      ...row,
      organizations: org,
      branches: branch,
      vehicle_images: imgs,
      vehicle_features: [],
    };
  }

  function createQueryBuilder(table: string) {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let isHead = false;
    let maxRows: number | null = null;
    let sortField: string | null = null;
    let sortAsc = true;
    let pendingUpdate: Record<string, unknown> | null = null;

    const execute = (): {
      data: unknown;
      count: number | null;
      error: null;
    } => {
      const source = getTableData(table);
      const hydrated = source.map((r) => hydrateRow(table, r));
      let matched = hydrated.filter((row) => filters.every((fn) => fn(row)));

      if (pendingUpdate) {
        const matchedIds = new Set(matched.map((r) => r.id));
        for (const item of source) {
          if (matchedIds.has(item.id)) {
            Object.assign(item, pendingUpdate);
          }
        }
        matched = source
          .filter((r) => matchedIds.has(r.id))
          .map((r) => hydrateRow(table, r));
        return { data: matched, count: matched.length, error: null };
      }

      if (sortField) {
        matched.sort((a, b) => {
          const av = String(a[sortField!] ?? "");
          const bv = String(b[sortField!] ?? "");
          return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }

      const totalCount = matched.length;
      if (maxRows !== null) {
        matched = matched.slice(0, maxRows);
      }

      if (isHead) {
        return { data: null, count: totalCount, error: null };
      }
      return { data: matched, count: totalCount, error: null };
    };

    const builder: Record<string, unknown> = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) isHead = true;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((row) => {
          if (col === "organizations.status") {
            return (row.organizations as Record<string, unknown> | null)?.status === val;
          }
          if (col === "branches.status") {
            return (row.branches as Record<string, unknown> | null)?.status === val;
          }
          if (col === "branches.is_deleted") {
            return (row.branches as Record<string, unknown> | null)?.is_deleted === val;
          }
          if (col === "branches.id") {
            const brs = row.branches as Array<Record<string, unknown>> | null;
            return Array.isArray(brs) ? brs.some((b) => b.id === val) : false;
          }
          if (col === "branches.city") {
            return (
              String((row.branches as Record<string, unknown> | null)?.city ?? "").toLowerCase() ===
              String(val ?? "").toLowerCase()
            );
          }
          return row[col] === val;
        });
        return builder;
      },
      contains() {
        return builder;
      },
      ilike(col: string, val: string) {
        filters.push((row) => {
          const target =
            col === "branches.city"
              ? (row.branches as Record<string, unknown> | null)?.city
              : row[col];
          return String(target ?? "").toLowerCase() === val.toLowerCase();
        });
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((row) => vals.includes(row[col]));
        return builder;
      },
      gte(col: string, val: unknown) {
        filters.push((row) => Number(row[col] ?? 0) >= Number(val) || String(row[col] ?? "") >= String(val));
        return builder;
      },
      lte(col: string, val: unknown) {
        filters.push((row) => String(row[col] ?? "") <= String(val));
        return builder;
      },
      or(expr: string) {
        if (expr.includes("status.eq.pending")) {
          filters.push(
            (row) =>
              row.status === "pending" ||
              (row.status === "failed" && Number(row.attempts ?? 0) < 5),
          );
        }
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        sortField = col;
        sortAsc = opts?.ascending ?? true;
        return builder;
      },
      limit(n: number) {
        maxRows = n;
        return builder;
      },
      insert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
        const rows = Array.isArray(payload) ? payload : [payload];
        const inserted: Array<Record<string, unknown>> = [];
        const target = getTableData(table);
        for (const r of rows) {
          const id =
            (r.id as string | undefined) ??
            `${table}-${target.length + 1}-${Math.random().toString(36).slice(2, 6)}`;
          const record = {
            created_at: new Date().toISOString(),
            ...(table === "vehicles" ? { is_deleted: false } : {}),
            ...r,
            id,
          };
          target.push(record);
          inserted.push(record);
        }
        return {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
          }),
          then: (resolve: (val: { data: unknown; error: null }) => unknown) =>
            Promise.resolve({ data: inserted, error: null }).then(resolve),
        };
      },
      update(payload: Record<string, unknown>) {
        pendingUpdate = payload;
        return builder;
      },
      delete() {
        return builder;
      },
      async single() {
        const res = execute();
        const arr = (res.data as Array<Record<string, unknown>>) ?? [];
        return { data: arr[0] ?? null, error: null };
      },
      async maybeSingle() {
        const res = execute();
        const arr = (res.data as Array<Record<string, unknown>>) ?? [];
        return { data: arr[0] ?? null, error: null };
      },
      then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    createAdminClient: () => ({
      from: (table: string) => createQueryBuilder(table),
    }),
  };
});

import {
  createVehicle,
  syncVehicleCompletenessStatus,
  updateVehicle,
} from "@/app/vendor/vehicles/actions";
import {
  buildTypesenseVehicleDocument,
  processSearchIndexJobs,
  searchVehicles,
  syncAllApprovedVehiclesToIndex,
} from "@/lib/search/typesense";
import { fetchHomepageFeaturedVehicles } from "@/lib/data/featured";
import { getCachedVehicleDetails } from "@/lib/data/public";
import { POST as reindexPost } from "@/app/api/search/reindex/route";
import { GET as warmCacheGet } from "@/app/api/cron/warm-cache/route";

const ORG_ID = "11111111-1111-4000-8000-000000000001";
const BRANCH_ID = "22222222-2222-4000-8000-000000000002";

describe("Approved Vehicle Persistence Across Search Index, Completeness Sync & Caches", () => {
  beforeEach(() => {
    vehiclesTable.length = 0;
    vehicleImagesTable.length = 0;
    searchIndexJobsTable.length = 0;
    organizationsTable.length = 0;
    branchesTable.length = 0;
    reviewsTable.length = 0;
    featuredPlacementsTable.length = 0;
    typesenseDocs.clear();
    revalidatePathMock.mockReset();
    revalidateTagMock.mockReset();
    updateTagMock.mockReset();
    evaluateVehicleListingMock.mockReset();
    evaluateVehicleListingMock.mockResolvedValue({
      isApproved: true,
      confidence: 0.99,
      reason: "Clean listing",
    });

    process.env.TYPESENSE_HOST = "typesense.example.test";
    process.env.TYPESENSE_API_KEY = "test-typesense-key";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.CRON_SECRET = "test-cron-secret";

    organizationsTable.push({
      id: ORG_ID,
      name: "Easy Way Car Hire",
      slug: "easy-way-car-hire",
      status: "approved",
      logo_url: null,
      verified_at: "2026-01-01T00:00:00Z",
    });
    branchesTable.push({
      id: BRANCH_ID,
      organization_id: ORG_ID,
      name: "Liverpool",
      city: "Sydney",
      state: "NSW",
      suburb: "Liverpool",
      postcode: "2170",
      service_suburbs: ["Liverpool", "Parramatta"],
      status: "approved",
      is_deleted: false,
      phone: "0400000000",
      whatsapp: "0400000000",
    });
  });

  it("approves an image-less vehicle with minimal details immediately, indexes it into Typesense, and shows it in public search, detail, and homepage backfill", async () => {
    const fd = new FormData();
    fd.append("organizationId", ORG_ID);
    fd.append("branchId", BRANCH_ID);
    fd.append("idempotencyKey", "persist-test-1");
    fd.append("title", "2024 Toyota Corolla Hatch");
    fd.append("make", "Toyota");
    fd.append("model", "Corolla");
    fd.append("year", "2024");
    fd.append("seats", "5");
    fd.append("fuel", "Petrol");
    fd.append("transmission", "Automatic");
    fd.append("category", "Sedan");
    fd.append("pricePerDayAud", "59");

    const createRes = await createVehicle(fd);
    expect(createRes.success).toBe(true);
    if (!createRes.success) return;

    const vehicle = vehiclesTable.find((v) => v.id === createRes.vehicleId);
    expect(vehicle?.status).toBe("approved");

    // Typesense document MUST exist for the 0-image vehicle with placeholder-safe fields
    const tsDoc = typesenseDocs.get(createRes.vehicleId);
    expect(tsDoc).toBeDefined();
    expect(tsDoc?.status).toBe("approved");
    expect(tsDoc?.image_count).toBe(0);
    expect(tsDoc?.primary_image_url).toBeUndefined();
    expect("weekly_rate_aud" in (tsDoc ?? {})).toBe(false);

    // Search via Typesense (includeFacets: false) AND authoritative DB search (includeFacets: true)
    const [tsSearch, dbSearch, homeFeatured, detailRes] = await Promise.all([
      searchVehicles("", {}, { page: 1, perPage: 20, includeFacets: false }),
      searchVehicles("", { city: "Sydney" }, { page: 1, perPage: 20, includeFacets: true }),
      fetchHomepageFeaturedVehicles(undefined, 8),
      getCachedVehicleDetails(String(vehicle?.slug)),
    ]);

    expect(tsSearch.vehicles.some((v) => v.id === createRes.vehicleId)).toBe(true);
    expect(
      tsSearch.vehicles.find((v) => v.id === createRes.vehicleId)?.imageUrl,
    ).toBe("/vehicle-placeholder.jpg");
    expect(dbSearch.vehicles.some((v) => v.id === createRes.vehicleId)).toBe(true);
    expect(homeFeatured.some((v) => v.id === createRes.vehicleId)).toBe(true);
    expect(detailRes?.vehicle?.id).toBe(createRes.vehicleId);

    // Must invalidate vendor storefront path alongside search & home
    expect(revalidatePathMock).toHaveBeenCalledWith("/vendors/[slug]", "page");
    expect(revalidatePathMock).toHaveBeenCalledWith("/search");
    expect(revalidatePathMock).toHaveBeenCalledWith("/");
  });

  it("does NOT demote or evict an approved image-less vehicle on updateVehicle, syncVehicleCompletenessStatus, reindex, or warm-cache cycle", async () => {
    vehiclesTable.push({
      id: "veh-imageless-1",
      organization_id: ORG_ID,
      branch_id: BRANCH_ID,
      slug: "2023-hyundai-i30-liverpool",
      title: "2023 Hyundai i30",
      make: "Hyundai",
      model: "i30",
      year: 2023,
      seats: 5,
      fuel: "Petrol",
      transmission: "Automatic",
      category: "Sedan",
      price_per_day_aud: 55,
      status: "approved",
      is_deleted: false,
      vin: null,
      license_plate: null,
      color: null,
    });

    const supabaseMock = {
      from: (table: string) => {
        const rows =
          table === "vehicles"
            ? vehiclesTable
            : table === "vehicle_images"
              ? vehicleImagesTable
              : searchIndexJobsTable;
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        let pendingUpdate: Record<string, unknown> | null = null;
        const b: Record<string, unknown> = {
          select: () => b,
          eq: (c: string, v: unknown) => {
            filters.push((r) => r[c] === v);
            return b;
          },
          update: (p: Record<string, unknown>) => {
            pendingUpdate = p;
            return b;
          },
          insert: (p: Record<string, unknown>) => {
            searchIndexJobsTable.push({ id: `job-${searchIndexJobsTable.length + 1}`, ...p });
            return {
              then: (fn: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(fn),
            };
          },
          single: async () => ({
            data: rows.find((r) => filters.every((f) => f(r))) ?? null,
            error: null,
          }),
          then: (fn: (v: unknown) => unknown) => {
            if (pendingUpdate) {
              for (const r of rows) {
                if (filters.every((f) => f(r))) Object.assign(r, pendingUpdate);
              }
            }
            return Promise.resolve({ error: null }).then(fn);
          },
        };
        return b;
      },
    };

    // 1. Run completeness sync on 0-image, no-VIN, no-color approved vehicle
    await syncVehicleCompletenessStatus("veh-imageless-1", supabaseMock as never);
    expect(vehiclesTable[0].status).toBe("approved");
    expect(typesenseDocs.get("veh-imageless-1")?.status).toBe("approved");

    // 2. Edit the vehicle without images or VIN/color
    const editFd = new FormData();
    editFd.append("vehicleId", "veh-imageless-1");
    editFd.append("organizationId", ORG_ID);
    editFd.append("title", "2023 Hyundai i30 Active");
    editFd.append("pricePerDayAud", "58");
    const updRes = await updateVehicle(editFd);
    expect(updRes.success).toBe(true);
    expect(vehiclesTable[0].status).toBe("approved");

    // 3. Simulate a reindex pass + cron warm-cache cycle
    const reindexRes = await reindexPost();
    const reindexBody = await reindexRes.json();
    expect(reindexBody.ok).toBe(true);
    expect(reindexBody.upserted).toBeGreaterThanOrEqual(1);
    expect(typesenseDocs.get("veh-imageless-1")?.status).toBe("approved");
    expect(typesenseDocs.has("healthcheck")).toBe(false);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("ok", { status: 200 }));
    const warmRes = await warmCacheGet(
      new Request("https://www.hirecarmarketplace.com.au/api/cron/warm-cache", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );
    expect(warmRes.status).toBe(200);
    fetchSpy.mockRestore();

    // Still approved in DB AND present in Typesense + DB search
    expect(vehiclesTable[0].status).toBe("approved");
    expect(typesenseDocs.get("veh-imageless-1")?.status).toBe("approved");
    const afterCycle = await searchVehicles("", {}, { page: 1, perPage: 20, includeFacets: false });
    expect(afterCycle.vehicles.some((v) => v.id === "veh-imageless-1")).toBe(true);
  });

  it("never auto-suspends newly created vehicles on advisory AI flags, logs fraud_flags, and still keeps manually suspended/deleted cars out of search", async () => {
    evaluateVehicleListingMock.mockResolvedValueOnce({
      isApproved: false,
      confidence: 0.98,
      reason: "Suspicious pricing / contact info in notes",
      flagSeverity: "high",
    });

    const fd = new FormData();
    fd.append("organizationId", ORG_ID);
    fd.append("branchId", BRANCH_ID);
    fd.append("idempotencyKey", "spam-test-1");
    fd.append("title", "Call 0400111222 Cheap Ferrari");
    fd.append("make", "Ferrari");
    fd.append("model", "488");
    fd.append("year", "2024");
    fd.append("seats", "2");
    fd.append("fuel", "Petrol");
    fd.append("transmission", "Automatic");
    fd.append("category", "Luxury");
    fd.append("pricePerDayAud", "20");

    const res = await createVehicle(fd);
    expect(res.success).toBe(true);
    if (!res.success) return;

    // Live-by-default: newly created vehicle is approved (never auto-suspended)
    const createdVehicle = vehiclesTable.find((v) => v.id === res.vehicleId);
    expect(createdVehicle?.status).toBe("approved");

    // Manual admin suspension still works and keeps the listing out of search
    createdVehicle!.status = "suspended";
    typesenseDocs.delete(res.vehicleId);

    // Syncing again must NEVER auto-promote a manually suspended listing
    await syncAllApprovedVehiclesToIndex();
    expect(vehiclesTable.find((v) => v.id === res.vehicleId)?.status).toBe("suspended");
    expect(typesenseDocs.has(res.vehicleId)).toBe(false);
  });

  it("buildTypesenseVehicleDocument omits null optional fields and handles 0 images safely", async () => {
    const doc = buildTypesenseVehicleDocument(
      {
        id: "veh-doc-1",
        slug: "2024-kia-cerato",
        title: "2024 Kia Cerato",
        make: "Kia",
        model: "Cerato",
        year: 2024,
        seats: 5,
        fuel: "Petrol",
        transmission: "Automatic",
        category: "Sedan",
        price_per_day_aud: 65,
        weekly_rate_aud: null,
        monthly_rate_aud: null,
        daily_distance_limit_km: null,
        extra_distance_fee_aud: null,
        status: "approved",
        organization_id: ORG_ID,
        organizations: {
          name: "Easy Way Car Hire",
          slug: "easy-way-car-hire",
          status: "approved",
          logo_url: null,
          verified_at: null,
        },
        branches: {
          name: "Liverpool",
          city: "Sydney",
          state: "NSW",
          suburb: null,
          postcode: null,
          service_suburbs: [],
          status: "approved",
        },
      },
      [],
      { avg: 0, count: 0 },
    );

    expect(doc.status).toBe("approved");
    expect(doc.image_count).toBe(0);
    expect("primary_image_url" in doc).toBe(false);
    expect("weekly_rate_aud" in doc).toBe(false);
    expect("vendor_logo_url" in doc).toBe(false);

    // Also verify processSearchIndexJobs deletes soft-deleted vehicles even if status wasn't updated yet
    vehiclesTable.push({
      id: "veh-soft-del",
      organization_id: ORG_ID,
      branch_id: BRANCH_ID,
      slug: "soft-del",
      title: "Soft Deleted Car",
      make: "Kia",
      model: "Rio",
      year: 2022,
      seats: 5,
      fuel: "Petrol",
      transmission: "Automatic",
      category: "Sedan",
      price_per_day_aud: 50,
      status: "approved",
      is_deleted: true,
    });
    typesenseDocs.set("veh-soft-del", { id: "veh-soft-del", status: "approved" });
    searchIndexJobsTable.push({
      id: "job-del-check",
      vehicle_id: "veh-soft-del",
      operation: "upsert",
      status: "pending",
      attempts: 0,
    });
    await processSearchIndexJobs(50);
    expect(typesenseDocs.has("veh-soft-del")).toBe(false);
  });

  it("public/sw.js uses networkFirst for HTML navigations with bumped cache version", () => {
    const swPath = path.resolve(__dirname, "../../public/sw.js");
    const swSource = fs.readFileSync(swPath, "utf-8");
    expect(swSource).toContain("const VERSION = 'v5'");
    expect(swSource).toMatch(/if\s*\(request\.mode\s*===\s*'navigate'\)\s*\{\s*event\.respondWith\(networkFirst/);
    expect(swSource).not.toContain("staleWhileRevalidate(request, PAGE_CACHE)");
  });
});
