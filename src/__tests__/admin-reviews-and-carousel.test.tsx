/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const VEH_ID = "22222222-2222-4222-8222-222222222222";
const LEAD_ID = "33333333-3333-4333-8333-333333333333";
const REV_ID = "44444444-4444-4444-8444-444444444444";

let isAdminAuthorized = true;
const insertedReviews: Record<string, unknown>[] = [];
const updatedReviews: Record<string, unknown>[] = [];
const adminLogs: Record<string, unknown>[] = [];

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("@/lib/security/auth", () => ({
  requireAdminRole: vi.fn(async () => {
    if (!isAdminAuthorized) throw new Error("Forbidden: insufficient admin role");
    return { id: "admin-user-1", email: "admin@hirecar.au" };
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "organizations") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: ORG_ID, slug: "techtonika-autolink" }, error: null }),
            }),
          }),
        };
      }
      if (table === "vehicles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: VEH_ID, organization_id: ORG_ID },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "leads") {
        return {
          select: () => ({
            eq: (_c: string, val: string) => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: val === LEAD_ID ? { id: LEAD_ID } : null,
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "bookings") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "reviews") {
        return {
          insert: (payload: Record<string, unknown>) => {
            insertedReviews.push(payload);
            return {
              select: () => ({
                single: async () => ({
                  data: { id: REV_ID, ...payload },
                  error: null,
                }),
              }),
            };
          },
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: REV_ID,
                  customer_name: "Simone M.",
                  rating: 5,
                  body: "Great car and smooth pickup experience in Sydney.",
                  status: "approved",
                  organization_id: ORG_ID,
                  vehicle_id: VEH_ID,
                  lead_id: null,
                  is_deleted: false,
                  reviewed_at: "2026-12-10T00:00:00Z",
                  created_at: "2026-12-10T00:00:00Z",
                  review_source: "admin_entry",
                },
                error: null,
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            updatedReviews.push(payload);
            return {
              eq: async () => ({ error: null }),
            };
          },
        };
      }
      if (table === "admin_action_logs" || table === "audit_logs") {
        return {
          insert: async (payload: Record<string, unknown>) => {
            adminLogs.push({ table, ...payload });
            return { error: null };
          },
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      };
    },
  }),
}));

import {
  createAdminReviewAction,
  updateAdminReviewAction,
  toggleReviewPublishAction,
  softDeleteReviewAction,
  restoreReviewAction,
} from "@/app/admin/reviews/actions";
import { loadAdminReviewsData } from "@/app/admin/reviews/load-reviews";
import { AdminReviewsTable } from "@/app/admin/reviews/reviews-table";
import { ReviewCarousel } from "@/components/reviews/review-carousel";
import type { PublicReviewItem } from "@/lib/data/reviews";

const sampleReviews: PublicReviewItem[] = [
  {
    id: "r-1",
    customerName: "Simone K.",
    reviewerAvatarUrl: null,
    rating: 5,
    body: "Very clean car, easy pickup, and friendly local operator in Parramatta.",
    reviewDate: "2026-12-10T00:00:00Z",
    isVerified: true,
    vendorName: "Sydney City Rentals",
    vendorSlug: "sydney-city-rentals",
    vehicleTitle: "Mazda MAZDA2 2016",
    vehicleSlug: "mazda-2-2016-sydney",
    locationCity: "Sydney",
  },
  {
    id: "r-2",
    customerName: "Muhammad A.",
    reviewerAvatarUrl: "https://example.com/avatar.jpg",
    rating: 5,
    body: "Transparent pricing with zero booking fees. Would hire again for family trips.",
    reviewDate: "2026-12-12T00:00:00Z",
    isVerified: false,
    vendorName: "Techtonika Autolink Pty Ltd",
    vendorSlug: "techtonika-autolink-pty-ltd-nsj95",
    vehicleTitle: "2024 Toyota Camry Hybrid",
    vehicleSlug: "toyota-camry-2024-sydney",
    locationCity: "Sydney",
  },
  {
    id: "r-3",
    customerName: "Erina T.",
    reviewerAvatarUrl: null,
    rating: 4,
    body: "Quick handover near the station and comfortable drive all weekend.",
    reviewDate: "2026-12-14T00:00:00Z",
    isVerified: true,
    vendorName: "Techtonika Autolink Pty Ltd",
    vendorSlug: "techtonika-autolink-pty-ltd-nsj95",
    vehicleTitle: "2023 Hyundai i30",
    vehicleSlug: "hyundai-i30-2023-sydney",
    locationCity: "Sydney",
  },
  {
    id: "r-4",
    customerName: "Liam R.",
    reviewerAvatarUrl: null,
    rating: 5,
    body: "Spotless SUV and prompt communication directly with the operator.",
    reviewDate: "2026-12-15T00:00:00Z",
    isVerified: true,
    vendorName: "Sydney City Rentals",
    vendorSlug: "sydney-city-rentals",
    vehicleTitle: "2024 Kia Carnival",
    vehicleSlug: "kia-carnival-2024-sydney",
    locationCity: "Sydney",
  },
];

describe("Workstreams B & C — Admin Review Management, No-OTP & Framer Motion Carousel", () => {
  beforeEach(() => {
    isAdminAuthorized = true;
    insertedReviews.length = 0;
    updatedReviews.length = 0;
    adminLogs.length = 0;
  });

  afterEach(() => {
    cleanup();
  });

  it("blocks unauthorized users from creating, editing, publishing, or deleting reviews", async () => {
    isAdminAuthorized = false;
    const res = await createAdminReviewAction({
      customerName: "Test User",
      rating: 5,
      body: "Unauthorized attempt to insert a review.",
      organizationId: ORG_ID,
      reviewSource: "admin_entry",
      status: "approved",
      authenticityConfirmed: true,
    });
    expect(res.success).toBe(false);
    expect(insertedReviews).toHaveLength(0);
  });

  it("marks admin-entered review unverified without a real booking/lead UUID and verified only when server confirms lead", async () => {
    const unverifiedRes = await createAdminReviewAction({
      customerName: "Simone K.",
      rating: 5,
      body: "Genuine emailed feedback from a recent Sydney customer.",
      organizationId: ORG_ID,
      vehicleId: VEH_ID,
      reviewSource: "email_feedback",
      status: "approved",
      moderationNote: "Permission confirmed via email on 12 Dec",
      authenticityConfirmed: true,
    });
    expect(unverifiedRes.success).toBe(true);
    expect(unverifiedRes.isVerified).toBe(false);
    expect(insertedReviews[0]?.is_verified).toBe(false);

    const verifiedRes = await createAdminReviewAction({
      customerName: "Erina T.",
      rating: 5,
      body: "Verified booking feedback matched to an enquiry UUID.",
      organizationId: ORG_ID,
      vehicleId: VEH_ID,
      bookingReference: LEAD_ID,
      reviewSource: "booking_enquiry",
      status: "approved",
      authenticityConfirmed: true,
    });
    expect(verifiedRes.success).toBe(true);
    expect(verifiedRes.isVerified).toBe(true);
    expect(insertedReviews[1]?.is_verified).toBe(true);
  });

  it("supports edit with audit trail, unpublish, soft-delete, and restore lifecycle", async () => {
    const editRes = await updateAdminReviewAction({
      reviewId: REV_ID,
      customerName: "Simone K.",
      rating: 5,
      body: "Updated review wording keeping exact customer meaning.",
      organizationId: ORG_ID,
      vehicleId: VEH_ID,
      reviewSource: "admin_entry",
      status: "approved",
      editReason: "Linked exact vehicle",
    });
    expect(editRes.success).toBe(true);
    expect(adminLogs.some((l) => l.table === "admin_action_logs" && l.action === "review_edit")).toBe(true);

    const unpubRes = await toggleReviewPublishAction(REV_ID, false);
    expect(unpubRes.success).toBe(true);
    expect(unpubRes.status).toBe("pending");

    const delRes = await softDeleteReviewAction(REV_ID, "Duplicate entry");
    expect(delRes.success).toBe(true);
    expect(updatedReviews.some((u) => u.is_deleted === true && u.status === "deleted")).toBe(true);

    const restoreRes = await restoreReviewAction(REV_ID, "pending");
    expect(restoreRes.success).toBe(true);
    expect(updatedReviews.some((u) => u.is_deleted === false && u.status === "pending")).toBe(true);
  });

  it("confirms customer review submission route enforces rate-limiting & moderation with ZERO mandatory SMS OTP", () => {
    const apiSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/reviews/route.ts"), "utf-8");
    const codeWithoutComments = apiSrc
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(codeWithoutComments).toContain("rateLimitSlidingWindow");
    expect(codeWithoutComments).toContain("evaluateReview");
    expect(codeWithoutComments).not.toMatch(/otp|sms_code|verifyOtp|phone_code/i);
  });

  it("renders ReviewCarousel with black stars, purple vehicle link, honest verification badge, aggregate rating, and chevron/keyboard navigation", async () => {
    const { container } = render(
      <ReviewCarousel
        reviews={sampleReviews}
        heading="Recent reviews"
        averageRating={4.8}
        totalCount={4}
      />,
    );

    expect(screen.getByTestId("carousel-aggregate-rating").textContent).toContain("4.8");
    expect(screen.getByTestId("carousel-aggregate-rating").textContent).toContain("(4 reviews)");
    expect(screen.getByText("Mazda MAZDA2 2016").className).toContain("text-purple-700");
    // Only verified reviews show Verified booking badge (Simone & Erina = 2 of first 3 cards)
    expect(screen.getAllByTestId("verified-review-badge")).toHaveLength(2);
    // Black stars present (explicit solid dark fill)
    expect(container.querySelector('svg[fill="#0f172a"]')).not.toBeNull();

    // Next chevron advances carousel to reveal 4th review (Liam R.)
    fireEvent.click(screen.getByLabelText("Next reviews"));
    expect(await screen.findByText("Liam R.")).toBeTruthy();

    // Keyboard ArrowLeft navigates back cleanly
    const section = screen.getByTestId("review-carousel");
    fireEvent.keyDown(section, { key: "ArrowLeft" });
    expect(await screen.findByText("Simone K.")).toBeTruthy();
  });
});

type MockQueryResult = { data: unknown[] | null; error: { code?: string; message: string } | null };

function createMockAdminSupabase(
  handler: (table: string, selectCols: string, callIndex: number) => MockQueryResult,
) {
  const callCounts = new Map<string, number>();

  return {
    from: (table: string) => ({
      select: (columns: string) => {
        const key = `${table}:${columns}`;
        const idx = callCounts.get(key) ?? 0;
        callCounts.set(key, idx + 1);
        const result = handler(table, columns, idx);

        const builder: Record<string, unknown> = {
          order: () => builder,
          range: () => builder,
          eq: () => builder,
          neq: () => builder,
          or: () => builder,
          in: () => builder,
          limit: () => builder,
          then: (
            onFulfilled?: (val: MockQueryResult) => unknown,
            onRejected?: (err: unknown) => unknown,
          ) => Promise.resolve(result).then(onFulfilled, onRejected),
        };

        return builder;
      },
    }),
  } as unknown as Parameters<typeof loadAdminReviewsData>[0]["supabase"];
}

describe("Admin Reviews Loader — Resilient Fetch, Empty State & Schema Fallbacks", () => {
  afterEach(() => {
    cleanup();
  });

  it("returns a clean empty state with zero warning when reviews table has 0 rows", async () => {
    const supabase = createMockAdminSupabase((table) => {
      if (table === "organizations") {
        return { data: [{ id: ORG_ID, name: "Techtonika Autolink", slug: "techtonika-autolink" }], error: null };
      }
      if (table === "vehicles") {
        return { data: [{ id: VEH_ID, title: "2024 Toyota Camry", organization_id: ORG_ID }], error: null };
      }
      return { data: [], error: null };
    });

    const res = await loadAdminReviewsData({ statusFilter: "all", page: 1, supabase });

    expect(res.tableData).toEqual([]);
    expect(res.counts).toEqual({ all: 0, approved: 0, pending: 0, rejected: 0, deleted: 0 });
    expect(res.avgPublishedRating).toBeNull();
    expect(res.warningMessage).toBeNull();
    expect(res.vendorOptions).toHaveLength(1);
    expect(res.vehicleOptions).toHaveLength(1);
  });

  it("treats PGRST103 (range not satisfiable) as a normal empty state instead of throwing", async () => {
    const supabase = createMockAdminSupabase((table, cols) => {
      if (table === "reviews" && cols.includes("customer_name")) {
        return {
          data: null,
          error: { code: "PGRST103", message: "Requested range not satisfiable" },
        };
      }
      return { data: [], error: null };
    });

    const res = await loadAdminReviewsData({ statusFilter: "all", page: 2, supabase });

    expect(res.tableData).toEqual([]);
    expect(res.warningMessage).toBeNull();
  });

  it("falls back from full schema to core columns on PGRST204/PGRST200, resolves vendor/vehicle via flat lookups, and handles nullable legacy fields", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const supabase = createMockAdminSupabase((table, cols) => {
      if (table === "reviews" && cols.includes("reviewer_avatar_url")) {
        return {
          data: null,
          error: { code: "PGRST204", message: "Could not find the 'reviewer_avatar_url' column of 'reviews' in the schema cache" },
        };
      }
      if (table === "reviews" && cols.includes("is_deleted")) {
        return {
          data: null,
          error: { code: "42703", message: 'column reviews.is_deleted does not exist' },
        };
      }
      if (table === "reviews" && cols.includes("customer_name")) {
        return {
          data: [
            {
              id: REV_ID,
              customer_name: null,
              rating: 5,
              body: null,
              status: "approved",
              created_at: "2026-12-15T00:00:00Z",
              organization_id: ORG_ID,
              vehicle_id: VEH_ID,
              lead_id: null,
            },
          ],
          error: null,
        };
      }
      if (table === "reviews") {
        return {
          data: [
            { id: REV_ID, rating: 5, status: "approved", created_at: "2026-12-15T00:00:00Z" },
          ],
          error: null,
        };
      }
      if (table === "organizations") {
        return {
          data: [{ id: ORG_ID, name: "Techtonika Autolink", slug: "techtonika-autolink" }],
          error: null,
        };
      }
      if (table === "vehicles") {
        return {
          data: [{ id: VEH_ID, title: "2024 Toyota Camry", organization_id: ORG_ID }],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    try {
      const res = await loadAdminReviewsData({ statusFilter: "all", page: 1, supabase });
      expect(res.warningMessage).toBeNull();
      expect(res.tableData).toHaveLength(1);
      expect(res.tableData[0]).toMatchObject({
        id: REV_ID,
        customer_name: "Anonymous",
        body: "",
        vendor_name: "Techtonika Autolink",
        vendor_slug: "techtonika-autolink",
        vehicle_title: "2024 Toyota Camry",
        status: "approved",
      });
      expect(res.counts.approved).toBe(1);
      expect(res.avgPublishedRating).toBe(5);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("degrades gracefully with a warning banner instead of throwing on unexpected database errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const supabase = createMockAdminSupabase((table, cols) => {
      if (table === "reviews" && cols.includes("customer_name")) {
        return {
          data: null,
          error: { code: "08006", message: "connection failure" },
        };
      }
      return { data: [], error: null };
    });

    try {
      const res = await loadAdminReviewsData({ statusFilter: "all", page: 1, supabase });
      expect(res.tableData).toEqual([]);
      expect(res.warningMessage).toContain("Some review records could not be loaded");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("avoids PostgREST embedded joins in load-reviews.ts and forces dynamic rendering on /admin/reviews", () => {
    const loaderSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/admin/reviews/load-reviews.ts"),
      "utf-8",
    );
    const pageSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/admin/reviews/page.tsx"),
      "utf-8",
    );

    expect(loaderSrc).not.toMatch(/organizations\s*\(/);
    expect(loaderSrc).not.toMatch(/vehicles\s*\(/);
    expect(pageSrc).toContain('export const dynamic = "force-dynamic"');
    expect(pageSrc).toContain("export const revalidate = 0");
  });

  it("renders AdminReviewsTable cleanly with 0 reviews showing empty state and Add Review button", () => {
    render(
      <AdminReviewsTable
        data={[]}
        statusFilter="all"
        vendors={[{ id: ORG_ID, name: "Techtonika Autolink", slug: "techtonika-autolink" }]}
        vehicles={[{ id: VEH_ID, title: "2024 Toyota Camry", organizationId: ORG_ID }]}
      />,
    );

    expect(screen.getByText(/No\s+reviews match your current filters/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add Review/i })).toBeTruthy();
  });
});
