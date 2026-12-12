/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const {
  createVehicleMock,
  updateVehicleMock,
  routerRefreshMock,
  routerPushMock,
  revalidateTagMock,
  updateTagMock,
  revalidatePathMock,
  insertedVehicles,
  updatedVehicles,
  deletedVehicles,
  auditLogsState,
  storageCalls,
} = vi.hoisted(() => ({
  createVehicleMock: vi.fn(),
  updateVehicleMock: vi.fn(),
  routerRefreshMock: vi.fn(),
  routerPushMock: vi.fn(),
  revalidateTagMock: vi.fn(),
  updateTagMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  insertedVehicles: [] as Array<Record<string, unknown>>,
  updatedVehicles: [] as Array<Record<string, unknown>>,
  deletedVehicles: [] as Array<Record<string, unknown>>,
  auditLogsState: [] as Array<Record<string, unknown>>,
  storageCalls: [] as Array<{ op: string; bucket: string; path: string }>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: routerRefreshMock,
    push: routerPushMock,
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
  updateTag: updateTagMock,
  revalidatePath: revalidatePathMock,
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
  requireUser: vi.fn(async () => ({
    id: "user-easyway-1",
    email: "techtonikadigital@gmail.com",
  })),
}));

vi.mock("@/lib/data/vendor", () => ({
  ensureUserCanManageOrganization: vi.fn(async () => undefined),
  getVehicleLimitInfo: vi.fn(async () => ({
    currentCount: 1,
    limit: 50,
    hasLimit: true,
    canAddMore: true,
    planCode: "pro",
    hasActiveSubscription: true,
  })),
}));

vi.mock("@/lib/ai/vehicle-moderation", () => ({
  evaluateVehicleListing: vi.fn(async () => ({ isApproved: true })),
}));

vi.mock("@/lib/search/typesense", () => ({
  processSearchIndexJobs: vi.fn(async () => ({ processed: 1, errors: [] })),
  deleteVehicleDocument: vi.fn(async () => ({ deleted: true })),
}));

vi.mock("@/lib/supabase/admin", () => {
  const ORG_ID = "11111111-1111-4000-8000-000000000010";
  const BRANCH_ID = "22222222-2222-4000-8000-000000000020";

  return {
    createAdminClient: () => ({
      storage: {
        from: (bucket: string) => ({
          download: async (storagePath: string) => {
            storageCalls.push({ op: "download", bucket, path: storagePath });
            if (bucket === "pending-vehicle-images") {
              return {
                data: {
                  type: "image/jpeg",
                  arrayBuffer: async () => new ArrayBuffer(8),
                },
                error: null,
              };
            }
            return { data: null, error: { message: "not in bucket" } };
          },
          upload: async (storagePath: string) => {
            storageCalls.push({ op: "upload", bucket, path: storagePath });
            return { error: null };
          },
          remove: async (paths: string[]) => {
            for (const p of paths) {
              storageCalls.push({ op: "remove", bucket, path: p });
            }
            return { error: null };
          },
          createSignedUrl: async (storagePath: string) => ({
            data: { signedUrl: `https://example.supabase.co/storage/v1/object/sign/${bucket}/${storagePath}?token=abc` },
          }),
        }),
      },
      from: (table: string) => {
        if (table === "organizations") {
          return {
            select: () => {
              const chain: Record<string, unknown> = {
                eq: () => chain,
                single: async () => ({
                  data: { status: "approved", branches: [{ id: BRANCH_ID }] },
                  error: null,
                }),
              };
              return chain;
            },
          };
        }

        if (table === "audit_logs") {
          let matchedKey: string | undefined;
          const chain: Record<string, unknown> = {
            eq: () => chain,
            contains: (col: string, val: { idempotency_key?: string }) => {
              if (col === "metadata") matchedKey = val.idempotency_key;
              return chain;
            },
            order: () => chain,
            limit: () => chain,
            maybeSingle: async () => {
              const hit = auditLogsState.find(
                (row) => (row.metadata as { idempotency_key?: string })?.idempotency_key === matchedKey,
              );
              return { data: hit ? { resource_id: hit.resource_id } : null, error: null };
            },
          };
          return {
            select: () => chain,
            insert: (row: Record<string, unknown>) => {
              auditLogsState.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }

        if (table === "vehicles") {
          const filters: Record<string, unknown> = {};
          const chain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return chain;
            },
            gte: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: async () => {
              const hit = insertedVehicles.find(
                (v) =>
                  (!filters.organization_id || v.organization_id === filters.organization_id) &&
                  (!filters.branch_id || v.branch_id === filters.branch_id) &&
                  (!filters.title || v.title === filters.title),
              );
              return { data: hit ?? null, error: null };
            },
            single: async () => {
              const hit = insertedVehicles[0] ?? {
                id: "veh-created-1",
                slug: "hyundai-staria-2024-abc",
                organization_id: ORG_ID,
                branch_id: BRANCH_ID,
                status: "approved",
                vin: "KMH123",
                license_plate: "NSW123",
                color: "White",
                category: "People Mover",
                make: "Hyundai",
                branches: { city: "Sydney" },
              };
              return { data: hit, error: null };
            },
          };
          return {
            select: () => chain,
            insert: (row: Record<string, unknown>) => {
              const created = { id: `veh-created-${insertedVehicles.length + 1}`, ...row };
              insertedVehicles.push(created);
              return {
                select: () => ({
                  single: async () => ({ data: { id: created.id }, error: null }),
                }),
              };
            },
            update: (patch: Record<string, unknown>) => {
              updatedVehicles.push(patch);
              return {
                eq: async () => ({ error: null }),
              };
            },
            delete: () => {
              deletedVehicles.push({ hardDeleted: true });
              return {
                eq: async () => ({ error: null }),
              };
            },
          };
        }

        if (table === "vehicle_images") {
          return {
            select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) {
                return {
                  eq: async () => ({ count: 1, error: null }),
                };
              }
              return {
                eq: async () => ({
                  data: [
                    {
                      id: "img-1",
                      storage_path: `${ORG_ID}/temp_staria.jpg`,
                      approved: false,
                    },
                  ],
                  error: null,
                }),
              };
            },
            insert: async () => ({ error: null }),
            update: () => ({
              eq: async () => ({ error: null }),
            }),
          };
        }

        if (table === "search_index_jobs" || table === "vehicle_features" || table === "fraud_flags") {
          return {
            insert: () => Promise.resolve({ error: null }),
            delete: () => ({ eq: async () => ({ error: null }) }),
          };
        }

        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          insert: async () => ({ error: null }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      },
    }),
  };
});

import VehicleForm from "@/app/vendor/vehicles/vehicle-form";
import * as vehicleActions from "@/app/vendor/vehicles/actions";
import { safeInvalidateTag } from "@/lib/cache/safe-cache";
import {
  formatBranchDisplayLocation,
  formatBranchCityState,
  getBranchBreadcrumbLocality,
} from "@/lib/locations/format";
import { buildStorageUrl, getVehicleImages } from "@/lib/image-utils";
import { ImageGallery } from "@/components/image-gallery";
import { promoteVehicleImagesToPublicBucket } from "@/lib/storage/vehicle-images";
import { createAdminClient } from "@/lib/supabase/admin";

describe("Bug Fixes A-E — Vehicle Create Idempotency, Branch Location, Public Images, Cache Invalidation", () => {
  beforeEach(() => {
    insertedVehicles.length = 0;
    updatedVehicles.length = 0;
    deletedVehicles.length = 0;
    auditLogsState.length = 0;
    storageCalls.length = 0;
    createVehicleMock.mockReset();
    updateVehicleMock.mockReset();
    routerRefreshMock.mockReset();
    routerPushMock.mockReset();
    revalidateTagMock.mockReset();
    updateTagMock.mockReset();
    revalidatePathMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  describe("Fix A — Duplicate Vehicle Creation Prevention", () => {
    it("server createVehicle deduplicates concurrent or repeated calls sharing an idempotencyKey or recent identical signature", async () => {
      const makeForm = (key: string) => {
        const fd = new FormData();
        fd.append("organizationId", "11111111-1111-4000-8000-000000000010");
        fd.append("branchId", "22222222-2222-4000-8000-000000000020");
        fd.append("idempotencyKey", key);
        fd.append("title", "2024 Hyundai Staria");
        fd.append("make", "Hyundai");
        fd.append("model", "Staria");
        fd.append("year", "2024");
        fd.append("seats", "8");
        fd.append("fuel", "Diesel");
        fd.append("transmission", "Automatic");
        fd.append("category", "People mover");
        fd.append("pricePerDayAud", "135");
        fd.append("vin", "KMH123");
        fd.append("color", "White");
        return fd;
      };

      const [first, second] = await Promise.all([
        vehicleActions.createVehicle(makeForm("idem-key-001")),
        vehicleActions.createVehicle(makeForm("idem-key-001")),
      ]);

      expect(first.success).toBe(true);
      expect(second.success).toBe(true);
      if (first.success && second.success) {
        expect(first.vehicleId).toBe(second.vehicleId);
      }
      expect(insertedVehicles.length).toBe(1);

      // Even a fresh retry with a new key within 60s for the exact same branch/model returns existing row
      const third = await vehicleActions.createVehicle(makeForm("idem-key-002"));
      expect(third.success).toBe(true);
      expect(insertedVehicles.length).toBe(1);
    });

    it("client VehicleForm blocks double-submit synchronously via submitInFlightRef and invokes router.refresh()", async () => {
      let resolveSubmit!: (val: vehicleActions.VehicleActionResult) => void;
      const pendingPromise = new Promise<vehicleActions.VehicleActionResult>((res) => {
        resolveSubmit = res;
      });
      const spy = vi.spyOn(vehicleActions, "createVehicle").mockImplementation(() => pendingPromise);

      const { container } = render(
        <VehicleForm
          organizationId="11111111-1111-4000-8000-000000000010"
          branches={[
            {
              id: "22222222-2222-4000-8000-000000000020",
              name: "Liverpool",
              city: "Sydney",
              suburb: "Liverpool",
            },
          ]}
          isAtLimit={false}
          editVehicle={null}
          editImages={[]}
        />,
      );

      const form = container.querySelector("#vehicle-form") as HTMLFormElement;
      expect(form).not.toBeNull();
      const titleInput = container.querySelector('input[name="title"]') as HTMLInputElement;
      const makeInput = container.querySelector('input[name="make"]') as HTMLInputElement;
      const modelInput = container.querySelector('input[name="model"]') as HTMLInputElement;
      const priceInput = container.querySelector('input[name="pricePerDayAud"]') as HTMLInputElement;
      const branchSelect = container.querySelector('select[name="branchId"]') as HTMLSelectElement;

      fireEvent.change(titleInput, { target: { value: "2024 Kia Carnival" } });
      fireEvent.change(makeInput, { target: { value: "Kia" } });
      fireEvent.change(modelInput, { target: { value: "Carnival" } });
      fireEvent.change(priceInput, { target: { value: "145" } });
      fireEvent.change(branchSelect, { target: { value: "22222222-2222-4000-8000-000000000020" } });

      // Fire submit twice in rapid succession before promise resolves
      fireEvent.submit(form);
      fireEvent.submit(form);

      expect(spy).toHaveBeenCalledTimes(1);
      const submitBtn = screen.getByRole("button", { name: /Saving/i }) as HTMLButtonElement;
      expect(submitBtn.disabled).toBe(true);

      resolveSubmit({ success: true, vehicleId: "veh-123" });

      await waitFor(() => {
        expect(routerRefreshMock).toHaveBeenCalled();
      });
      spy.mockRestore();
    });
  });

  describe("Fix B — Branch Location Consistency (Liverpool (Sydney))", () => {
    it("formats branch location consistently between Fleet and Public Detail with suburb priority", () => {
      const liverpoolBranch = {
        name: "Liverpool",
        suburb: "Liverpool",
        city: "Sydney",
        state: "NSW",
      };

      expect(formatBranchDisplayLocation(liverpoolBranch)).toBe("Liverpool (Sydney)");
      expect(formatBranchCityState(liverpoolBranch)).toBe("Liverpool (Sydney), NSW");
      expect(getBranchBreadcrumbLocality(liverpoolBranch)).toEqual({
        label: "Liverpool",
        path: "/locations/sydney/suburbs/liverpool",
        citySlug: "sydney",
        suburbSlug: "liverpool",
      });

      // Avoid double city when branch name already includes city
      expect(
        formatBranchDisplayLocation({ name: "Sydney CBD", suburb: null, city: "Sydney" }),
      ).toBe("Sydney CBD");

      // Legacy branch without distinct suburb falls back cleanly to city
      expect(
        formatBranchDisplayLocation({ name: "Sydney", suburb: "Sydney", city: "Sydney" }),
      ).toBe("Sydney");
    });
  });

  describe("Fix C — Public (Anon) Vehicle Image Resolution & Bucket Promotion", () => {
    it("resolves approved storage images to public bucket URLs and renders inside ImageGallery", () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co/";
      const url = buildStorageUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, {
        storage_path: "/org-1/temp_car.jpg",
        approved: true,
        sort_order: 0,
      });
      expect(url).toBe("https://demo.supabase.co/storage/v1/object/public/vehicle-images/org-1/temp_car.jpg");

      const images = getVehicleImages({
        title: "2024 Hyundai Staria",
        category: "People Mover",
        vehicle_images: [
          {
            id: "img-1",
            storage_path: "org-1/temp_car.jpg",
            approved: true,
            sort_order: 0,
            alt_text: "Hyundai Staria Front",
          },
        ],
      });

      expect(images[0]?.url).toBe(
        "https://demo.supabase.co/storage/v1/object/public/vehicle-images/org-1/temp_car.jpg",
      );

      const { container } = render(<ImageGallery images={images} vehicleId="veh-1" />);
      const renderedImg = container.querySelector("img");
      expect(renderedImg?.getAttribute("src")).toBe(
        "https://demo.supabase.co/storage/v1/object/public/vehicle-images/org-1/temp_car.jpg",
      );
      expect(renderedImg?.getAttribute("class")).toContain("object-contain");
    });

    it("promotes pending-vehicle-images files into public vehicle-images bucket on approval", async () => {
      const supabase = createAdminClient();
      await promoteVehicleImagesToPublicBucket(supabase, "veh-1");

      expect(storageCalls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ op: "download", bucket: "pending-vehicle-images" }),
          expect.objectContaining({ op: "upload", bucket: "vehicle-images" }),
          expect.objectContaining({ op: "remove", bucket: "pending-vehicle-images" }),
        ]),
      );
    });

    it("includes public vehicle_images RLS and public storage bucket SQL migration", () => {
      const sqlPath = path.resolve(
        __dirname,
        "../../supabase/migrations/20261212100000_vehicle_images_public_rls.sql",
      );
      const sql = fs.readFileSync(sqlPath, "utf-8");
      expect(sql).toContain('CREATE POLICY "public reads approved vehicle images"');
      expect(sql).toContain('CREATE POLICY "vehicle images follow vehicle access"');
      expect(sql).toContain("vehicle_images.approved = true");
    });
  });

  describe("Fix D & E — Next 16 Cache Invalidation & Soft Delete Preservation", () => {
    it("safeInvalidateTag calls updateTag + 2-arg revalidateTag(tag, 'max') and never single-arg revalidateTag", () => {
      safeInvalidateTag("vehicles");
      expect(updateTagMock).toHaveBeenCalledWith("vehicles");
      expect(revalidateTagMock).toHaveBeenCalledWith("vehicles", "max");
      expect(revalidateTagMock.mock.calls.every((call) => call.length === 2)).toBe(true);
    });

    it("deleteVehicle soft-deletes without calling .delete() so customer leads remain intact", async () => {
      const fd = new FormData();
      fd.append("vehicleId", "veh-created-1");
      fd.append("organizationId", "11111111-1111-4000-8000-000000000010");
      const res = await vehicleActions.deleteVehicle(fd);

      expect(res.success).toBe(true);
      expect(deletedVehicles.length).toBe(0);
      expect(updatedVehicles[0]).toEqual(
        expect.objectContaining({
          status: "deleted",
          is_deleted: true,
        }),
      );
      expect(revalidateTagMock).toHaveBeenCalledWith("vehicles", "max");
      expect(revalidateTagMock).toHaveBeenCalledWith("public", "max");
    });

    it("static guard: zero deprecated single-argument revalidateTag calls remain in src/", () => {
      const srcRoot = path.resolve(__dirname, "..");
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === "__tests__") continue;
            walk(full);
          } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
            files.push(full);
          }
        }
      };
      walk(srcRoot);

      const singleArgPattern = /(?:nextRevalidateTag|revalidateTag)\(\s*[^,)]+\s*\)/;
      const offenders: string[] = [];
      for (const file of files) {
        if (file.endsWith(path.join("lib", "cache", "safe-cache.ts"))) continue;
        const lines = fs.readFileSync(file, "utf-8").split("\n");
        lines.forEach((line, idx) => {
          const trimmed = line.trim();
          if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
          if (singleArgPattern.test(trimmed) && !trimmed.includes("safeRevalidateTag(")) {
            offenders.push(`${path.relative(srcRoot, file)}:${idx + 1}: ${trimmed}`);
          }
        });
      }

      expect(offenders).toEqual([]);
    });
  });
});
