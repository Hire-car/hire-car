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
