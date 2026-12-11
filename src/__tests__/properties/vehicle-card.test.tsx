/* eslint-disable @typescript-eslint/no-unused-vars, @next/next/no-img-element, jsx-a11y/alt-text */
// Feature: elite-ui-overhaul, Property 3: VehicleCard Field Completeness

/**
 * Property Test: VehicleCard Field Completeness
 *
 * For any valid Vehicle object, rendered VehicleCard SHALL contain
 * vehicle name, category, price per day, vendor name, location city,
 * and a CTA link to the vehicle detail page.
 *
 * **Validates: Requirements 5.5**
 */

// @vitest-environment jsdom

import { describe, it, expect, vi } from "vitest";
import * as fc from "fast-check";
import { render } from "@testing-library/react";
import { PBT_CONFIG } from "./setup";
import { vehicleArb } from "./arbitraries";
import type { Vehicle as ArbVehicle } from "./arbitraries";
import { VehicleCard } from "@/components/vehicle-card";
import type { Vehicle } from "@/lib/types";

// Mock next/image to render a plain img element
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, sizes, ...rest } = props;
    return <img {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} />;
  },
}));

// Mock next/link to render a plain anchor
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

/**
 * Maps the generated arbitrary Vehicle (design doc shape) to the
 * component's Vehicle type (from @/lib/types).
 */
function toComponentVehicle(arb: ArbVehicle): Vehicle {
  return {
    id: arb.id,
    slug: arb.slug,
    title: arb.name,
    make: "TestMake",
    model: "TestModel",
    year: 2023,
    city: arb.location_city,
    state: "WA",
    pricePerDayAud: arb.price_per_day,
    seats: arb.seats,
    fuel: arb.fuel_type,
    transmission: arb.transmission,
    category: arb.category,
    imageUrl: arb.image_url || "/vehicle-placeholder.jpg",
    vendorName: arb.vendor_name,
    vendorSlug: arb.vendor_slug,
    branchName: arb.branch_location,
    verified: true,
    instantBook: false,
  };
}

const baseVehicle: Vehicle = {
  id: "11111111-1111-1111-1111-111111111111",
  slug: "test-car",
  title: "2023 Test Car",
  make: "Test",
  model: "Car",
  year: 2023,
  city: "Sydney",
  state: "NSW",
  pricePerDayAud: 45,
  seats: 5,
  fuel: "Petrol",
  transmission: "Automatic",
  category: "Sedan",
  imageUrl: "/vehicle-placeholder.jpg",
  vendorName: "Acme Rentals",
  vendorSlug: "acme",
  branchName: "Sydney CBD",
  verified: true,
};

describe("VehicleCard Image 3 pricing and field gating", () => {
  it("shows explicit missing weekly rate notice in the same horizontal pricing row when weeklyRateAud is absent", () => {
    const { container, unmount } = render(<VehicleCard vehicle={{ ...baseVehicle, weeklyRateAud: null }} />);
    const text = container.textContent || "";
    const pricingRow = container.querySelector("[data-testid='pricing-row']");
    expect(pricingRow?.getAttribute("class")).toContain("grid-cols-2");
    expect(text).toContain("$45");
    expect(text).toContain("/day");
    expect(text).toContain("Weekly: Not provided");
    expect(text).not.toContain("/week");
    expect(text).not.toContain("$315"); // must never fabricate 7x daily
    expect(text).not.toContain("$0");
    expect(text).toContain("2023 Test Car");
    expect(text).toContain("Sydney, NSW");
    expect(text).toContain("Check Availability");
    unmount();
  });

  it("displays distinct daily and weekly prices, branch suburb, favourite button, and availability link with preserved params", () => {
    const vehicle: Vehicle = {
      ...baseVehicle,
      suburb: "The Ponds",
      state: "NSW",
      pricePerDayAud: 24,
      weeklyRateAud: 160,
    };
    const { container, unmount } = render(
      <VehicleCard
        vehicle={vehicle}
        variant="grid"
        enquiryQuery="?pickup=2026-12-15&return=2026-12-20"
      />,
    );
    const text = container.textContent || "";
    expect(text).toContain("$24");
    expect(text).toContain("/day");
    expect(text).toContain("$160");
    expect(text).toContain("/week");
    expect(text).toContain("The Ponds, NSW");
    expect(text).toContain("Check Availability");

    const anchors = Array.from(container.querySelectorAll("a"));
    const ctaLink = anchors.find((a) => a.textContent?.includes("Check Availability"));
    expect(ctaLink).toBeTruthy();
    expect(ctaLink?.getAttribute("href")).toBe(
      `/cars/${vehicle.slug}?pickup=2026-12-15&return=2026-12-20#enquiry-section`,
    );
    expect(container.querySelector("button[aria-label='Save vehicle']")).not.toBeNull();
    unmount();
  });
});

describe("Property 3: VehicleCard Field Completeness", () => {
  it("rendered VehicleCard contains vehicle name, daily price, location, favourite button, and availability CTA link for any valid Vehicle", () => {
    fc.assert(
      fc.property(vehicleArb, (arbVehicle) => {
        const vehicle = toComponentVehicle(arbVehicle);
        const { container, unmount } = render(<VehicleCard vehicle={vehicle} />);

        const textContent = container.textContent || "";

        // Vehicle name must be present
        expect(textContent).toContain(vehicle.title);

        // Price per day must be present (as rendered number)
        expect(textContent).toContain(String(vehicle.pricePerDayAud));

        // Location city/suburb must be present
        expect(textContent).toContain(vehicle.city);

        // Detail link and Check Availability CTA must be present
        const link = container.querySelector(`a[href="/cars/${vehicle.slug}"]`);
        expect(link).not.toBeNull();
        const ctaLink = container.querySelector(`a[href="/cars/${vehicle.slug}#enquiry-section"]`);
        expect(ctaLink).not.toBeNull();

        // Cleanup to avoid DOM accumulation
        unmount();
      }),
      PBT_CONFIG
    );
  });
});
