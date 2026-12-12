/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { VehicleCard } from "@/components/vehicle-card";
import { VehicleDetailPricing } from "@/components/vehicle-detail-pricing";
import { ImageGallery } from "@/components/image-gallery";
import { AdminLeadsTable } from "@/app/admin/leads/leads-table";
import type { Vehicle } from "@/lib/types";

vi.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const rest = Object.fromEntries(
      Object.entries(props).filter(
        ([k]) => !["fill", "unoptimized", "priority", "loader"].includes(k),
      ),
    );
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />;
  },
}));

vi.mock("@/app/admin/leads/actions", () => ({
  fetchLeadSharingHistoryAction: vi.fn(async () => ({ success: true, records: [] })),
  shareLeadWithVendorsAction: vi.fn(async () => ({ success: true, shared: [] })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
});

const rootDir = path.resolve(__dirname, "../..");

const sampleVehicle: Vehicle = {
  id: "veh-1",
  slug: "2023-hyundai-i30-sydney",
  title: "2023 Hyundai i30 Active",
  make: "Hyundai",
  model: "i30",
  year: 2023,
  category: "Hatchback",
  city: "Sydney",
  state: "NSW",
  pricePerDayAud: 55,
  offerPriceAud: 44,
  weeklyRateAud: 280,
  seats: 5,
  transmission: "Automatic",
  fuel: "Petrol",
  vendorName: "Sydney City Rentals",
  vendorSlug: "sydney-city-rentals",
  branchName: "Sydney CBD",
  verified: true,
  instantBook: true,
  imageCount: 4,
  imageUrl: "https://example.com/cars/i30.jpg",
};

describe("UI, Typography, Detail Pricing, Admin Leads & Full-Fit Image QA", () => {
  describe("FIX 1 — Consistent reduced vehicle title typography", () => {
    it("uses smaller consistent title classes across VehicleCard default, list, and compact variants", () => {
      const variants: Array<"default" | "list" | "compact"> = ["default", "list", "compact"];
      for (const variant of variants) {
        const { unmount } = render(
          <VehicleCard vehicle={sampleVehicle} variant={variant} />,
        );
        try {
          const titleEl = screen.getByText(sampleVehicle.title);
          const cls = titleEl.getAttribute("class") || "";
          expect(cls).toMatch(/text-sm!?/);
          expect(cls).toMatch(/text-base!?/);
          expect(cls).not.toContain("!text-lg");
          expect(cls).not.toContain("text-3xl");
          expect(cls).not.toContain("text-4xl");
        } finally {
          unmount();
        }
      }
    });

    it("uses reduced heading scale on the car detail page H1 and vendor fleet rows", () => {
      const detailPageSource = fs.readFileSync(
        path.join(rootDir, "src/app/(public)/cars/[slug]/page.tsx"),
        "utf-8",
      );
      expect(detailPageSource).toContain(
        '<h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight leading-snug">',
      );
      expect(detailPageSource).not.toContain("text-3xl md:text-4xl font-black");

      const vendorPageSource = fs.readFileSync(
        path.join(rootDir, "src/app/vendor/vehicles/page.tsx"),
        "utf-8",
      );
      expect(vendorPageSource).toContain(
        '<h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">',
      );
      expect(vendorPageSource).not.toContain('<h3 className="text-lg font-bold');
    });
  });

  describe("FIX 2 — Detail-page Daily & Weekly pricing on a single horizontal row", () => {
    it("renders Daily on the left and Weekly on the right inside a single grid-cols-2 row", () => {
      const { container } = render(
        <VehicleDetailPricing
          pricePerDayAud={55}
          weeklyRateAud={280}
          instantBook={true}
        />,
      );

      const row = container.querySelector('[data-testid="detail-pricing-row"]');
      expect(row).not.toBeNull();
      expect(row?.className).toContain("grid-cols-2");

      const daily = screen.getByTestId("detail-daily-rate");
      const weekly = screen.getByTestId("detail-weekly-rate");
      expect(daily.textContent).toContain("Daily");
      expect(daily.textContent).toContain("$55");
      expect(daily.textContent).toContain("AUD /day");
      expect(weekly.textContent).toContain("$280");
      expect(weekly.textContent).toContain("AUD /wk");
      expect(row?.contains(daily)).toBe(true);
      expect(row?.contains(weekly)).toBe(true);
      expect(screen.getByText("Instant Book Available")).toBeTruthy();
    });

    it("renders inline 'Weekly — Not provided' in the right slot on the same row when weekly rate is null or 0", () => {
      const { container } = render(
        <VehicleDetailPricing pricePerDayAud={44} weeklyRateAud={null} />,
      );

      const row = container.querySelector('[data-testid="detail-pricing-row"]');
      const missingWeekly = screen.getByTestId("detail-weekly-rate-missing");
      expect(row?.contains(missingWeekly)).toBe(true);
      expect(missingWeekly.textContent).toContain("Weekly — Not provided");
      expect(row?.textContent).not.toContain("$308");
      expect(row?.textContent).not.toContain("$0");
    });

    it("preserves discounted offer display on the left while Weekly stays inline on the right", () => {
      render(
        <VehicleDetailPricing
          pricePerDayAud={55}
          offerPriceAud={44}
          offerLabel="Save $11/day"
          weeklyRateAud={280}
        />,
      );

      expect(screen.getByTestId("detail-daily-original").textContent).toBe("$55");
      expect(screen.getByTestId("detail-daily-offer").textContent).toBe("$44");
      expect(screen.getByText("Save $11/day")).toBeTruthy();
      expect(screen.getByTestId("detail-weekly-rate").textContent).toContain("$280");
    });
  });

  describe("FIX 3 — Admin Leads full lead details modal and query coverage", () => {
    it("displays pickup, return, start/end dates, message, verified phone, lead source, and assigned vendors in the detail dialog", () => {
      render(
        <AdminLeadsTable
          data={[
            {
              id: "lead-full-1",
              vendor_id: "org-1",
              vendor_name: "Sydney City Rentals",
              vehicle_title: "2023 Hyundai i30 Active",
              customer_name: "Alex Taylor",
              customer_email: "alex@example.com",
              customer_phone: "0412345678",
              phone_verified: true,
              pickup_city: "Sydney Airport",
              return_location: "Parramatta CBD",
              start_date: "2026-12-20",
              end_date: "2026-12-25",
              message: "Need baby seat and after-hours pickup instructions.",
              lead_type: "enquiry",
              lead_source: "Vehicle Enquiry",
              status: "delivered",
              snapshot_price_per_day_aud: 55,
              snapshot_offer_price_aud: 44,
              assigned_vendors: [
                {
                  organizationId: "org-1",
                  vendorName: "Sydney City Rentals",
                  assignmentSource: "primary",
                  status: "new",
                },
                {
                  organizationId: "org-2",
                  vendorName: "Harbour Fleet Hire",
                  assignmentSource: "admin_share",
                  status: "shared",
                },
              ],
              created_at: "2026-12-10T02:15:00.000Z",
            },
          ]}
        />,
      );

      expect(screen.getByText("Pickup & Dates")).toBeTruthy();
      expect(screen.getByText("Sydney Airport")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: /Details/i }));

      const dialog = screen.getByTestId("lead-detail-dialog");
      expect(dialog.textContent).toContain("Alex Taylor");
      expect(dialog.textContent).toContain("alex@example.com");
      expect(dialog.textContent).toContain("0412345678");
      expect(dialog.textContent).toContain("Verified");
      expect(dialog.textContent).toContain("2023 Hyundai i30 Active");
      expect(dialog.textContent).toContain("Sydney Airport");
      expect(dialog.textContent).toContain("Parramatta CBD");
      expect(dialog.textContent).toContain("20/12/2026");
      expect(dialog.textContent).toContain("25/12/2026");
      expect(dialog.textContent).toContain("5 days");
      expect(dialog.textContent).toContain("Need baby seat and after-hours pickup instructions.");
      expect(dialog.textContent).toContain("Vehicle Enquiry");
      expect(dialog.textContent).toContain("Harbour Fleet Hire");
      expect(dialog.textContent).toContain("$44");
    });

    it("verifies src/app/admin/leads/page.tsx queries all required lead columns and vendor assignments", () => {
      const adminLeadsPageSource = fs.readFileSync(
        path.join(rootDir, "src/app/admin/leads/page.tsx"),
        "utf-8",
      );
      expect(adminLeadsPageSource).toContain("pickup_city");
      expect(adminLeadsPageSource).toContain("start_date");
      expect(adminLeadsPageSource).toContain("end_date");
      expect(adminLeadsPageSource).toContain("message");
      expect(adminLeadsPageSource).toContain("phone_verified");
      expect(adminLeadsPageSource).toContain("snapshot_price_per_day_aud");
      expect(adminLeadsPageSource).toContain("lead_vendor_assignments");
    });
  });

  describe("FIX 4 — Full-fit object-contain image treatment across all vehicle renderers", () => {
    it("uses object-contain on ImageGallery main image and thumbnail buttons inside bg-white frames", () => {
      const { container } = render(
        <ImageGallery
          images={[
            { id: "1", url: "https://example.com/1.jpg", alt_text: "Front view" },
            { id: "2", url: "https://example.com/2.jpg", alt_text: "Rear view" },
          ]}
          vehicleId="veh-1"
        />,
      );

      const imgs = Array.from(container.querySelectorAll("img"));
      expect(imgs.length).toBeGreaterThanOrEqual(2);
      for (const img of imgs) {
        const cls = img.getAttribute("class") || "";
        expect(cls).toContain("object-contain");
        expect(cls).not.toContain("object-cover");
      }

      const thumbBtn = container.querySelector(".hidden.md\\:flex button");
      expect(thumbBtn?.className).toContain("bg-white");
      expect(thumbBtn?.className).not.toContain("bg-slate-100");
    });

    it("enforces clean-white object-contain image containers across admin listings and vendor vehicle pages", () => {
      const filesToCheck = [
        "src/app/admin/listings/listings-table.tsx",
        "src/app/vendor/vehicles/page.tsx",
        "src/app/vendor/vehicles/vehicle-form.tsx",
      ];

      for (const relPath of filesToCheck) {
        const source = fs.readFileSync(path.join(rootDir, relPath), "utf-8");
        expect(source).toContain("object-contain");
        expect(source).not.toContain("object-cover");
        expect(source).toContain("bg-white");
      }
    });
  });
});
