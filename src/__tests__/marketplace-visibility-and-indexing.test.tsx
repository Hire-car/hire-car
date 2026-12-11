/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { VehicleCard } from "@/components/vehicle-card";
import type { Vehicle } from "@/lib/types";

const sampleVehicle: Vehicle = {
  id: "veh-sync-001",
  slug: "bmw-m4-competition-2024",
  title: "2024 BMW M4 Competition Coupe",
  make: "BMW",
  model: "M4 Competition",
  year: 2024,
  seats: 4,
  fuel: "Petrol",
  transmission: "Automatic",
  category: "Sports",
  pricePerDayAud: 320,
  weeklyRateAud: 1950,
  city: "Melbourne",
  state: "VIC",
  imageUrl: "https://xyzcompany.supabase.co/storage/v1/object/public/vehicle-images/org-2/m4-front.jpg",
  vendorName: "Melbourne Drive Co",
  vendorSlug: "melbourne-drive-co",
  branchName: "Melbourne CBD Branch",
  verified: true,
  imageCount: 4,
};

describe("Marketplace Vehicle Card & Indexing Synchronization Integrity", () => {
  afterEach(() => {
    cleanup();
  });

  describe("1. VehicleCard Image 3 Presentation & Pricing Badges", () => {
    it("renders landscape clean white image containment with object-contain and distinct daily/weekly rate badges", () => {
      const { container, unmount } = render(<VehicleCard vehicle={sampleVehicle} />);
      try {
        const heroSection = container.querySelector(".aspect-\\[16\\/10\\]");
        expect(heroSection).not.toBeNull();

        // Daily and weekly pricing pills rendered cleanly
        expect(container.textContent).toContain("$320");
        expect(container.textContent).toContain("/day");
        expect(container.textContent).toContain("$1950");
        expect(container.textContent).toContain("/week");

        // Foreground car image uses object-contain and never object-cover
        const img = heroSection?.querySelector("img[alt='2024 BMW M4 Competition Coupe']");
        expect(img?.getAttribute("class")).toContain("object-contain");
        expect(img?.getAttribute("class")).not.toContain("object-cover");
      } finally {
        unmount();
      }
    });

    it("renders vehicle title, location, favourite button, and Check Availability CTA", () => {
      const { container, unmount } = render(<VehicleCard vehicle={sampleVehicle} />);
      try {
        expect(container.textContent).toContain("2024 BMW M4 Competition Coupe");
        expect(container.textContent).toContain("Melbourne, VIC");
        expect(container.textContent).toContain("Check Availability");
        expect(container.querySelector("button[aria-label='Save vehicle']")).not.toBeNull();
      } finally {
        unmount();
      }
    });

    it("shows Weekly: Not provided in the right pricing column when weeklyRateAud is unavailable without fabricating a rate", () => {
      const dailyOnly = { ...sampleVehicle, weeklyRateAud: null };
      const { container, unmount } = render(<VehicleCard vehicle={dailyOnly} priority={true} />);
      try {
        const pricingRow = container.querySelector("[data-testid='pricing-row']");
        expect(pricingRow?.getAttribute("class")).toContain("grid-cols-2");
        expect(container.textContent).toContain("$320");
        expect(container.textContent).toContain("/day");
        expect(container.textContent).toContain("Weekly: Not provided");
        expect(container.textContent).not.toContain("/week");
        expect(container.textContent).not.toContain("$2240");
      } finally {
        unmount();
      }
    });
  });
});
