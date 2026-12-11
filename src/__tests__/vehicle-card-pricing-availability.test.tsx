// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { VehicleCard } from "@/components/vehicle-card";
import { EnquiryWidget } from "@/components/enquiry-widget";
import type { Vehicle } from "@/lib/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: () => <div data-testid="mock-turnstile" />,
}));

function futureIsoDate(daysAhead: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().split("T")[0];
}

// Test-only fixture matching the verification specification ($25/day, $175/week)
const dailyAndWeeklyFixture: Vehicle = {
  id: "fixture-veh-001",
  slug: "2023-toyota-camry-hybrid-fixture",
  title: "2023 Toyota Camry Hybrid",
  make: "Toyota",
  model: "Camry Hybrid",
  year: 2023,
  seats: 5,
  fuel: "Hybrid",
  transmission: "Automatic",
  category: "Sedan",
  pricePerDayAud: 25,
  weeklyRateAud: 175,
  city: "Melbourne",
  suburb: "Melbourne",
  state: "VIC",
  imageUrl: "https://example.supabase.co/storage/v1/object/public/vehicle-images/camry.jpg",
  vendorName: "Melbourne Drive Co",
  vendorSlug: "melbourne-drive-co",
  branchName: "Melbourne CBD Branch",
  verified: true,
};

describe("VehicleCard Image Containment, Daily/Weekly Pricing & Check Availability QA", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    global.fetch = vi.fn();
    window.history.replaceState({}, "", "/");
  });

  describe("1. Vehicle Image Full-Fit Containment (object-contain, never object-cover)", () => {
    it.each(["default", "grid", "featured", "list", "compact"] as const)(
      "uses object-contain and never object-cover in %s variant with clean white container",
      (variant) => {
        const { container } = render(
          <VehicleCard vehicle={dailyAndWeeklyFixture} variant={variant} />,
        );
        const img = container.querySelector("img[alt='2023 Toyota Camry Hybrid']");
        expect(img).not.toBeNull();
        const cls = img?.getAttribute("class") || "";
        expect(cls).toContain("object-contain");
        expect(cls).toContain("object-center");
        expect(cls).not.toContain("object-cover");
        expect(cls).not.toContain("group-hover:scale");
        expect(img?.getAttribute("src")).toContain("camry.jpg");

        // Clean neutral white container around image
        expect(container.querySelector(".bg-white.overflow-hidden")).not.toBeNull();
      },
    );

    it("falls back cleanly to an accessible placeholder when image loading fails", () => {
      const { container } = render(<VehicleCard vehicle={dailyAndWeeklyFixture} />);
      const img = container.querySelector("img[alt='2023 Toyota Camry Hybrid']");
      expect(img).not.toBeNull();

      fireEvent.error(img!);

      const fallback = container.querySelector("[role='img'][aria-label='2023 Toyota Camry Hybrid']");
      expect(fallback).not.toBeNull();
      expect(fallback?.textContent).toContain("2023 Toyota Camry Hybrid");
    });
  });

  describe("2. Daily & Weekly Pricing Presentation and Missing-Price Handling", () => {
    it("displays both authoritative daily ($25 /day) and weekly ($175 /week) prices side by side on ONE horizontal line", () => {
      const { getByTestId, container } = render(
        <VehicleCard vehicle={dailyAndWeeklyFixture} variant="grid" />,
      );

      const pricingRow = getByTestId("pricing-row");
      expect(pricingRow.className).toContain("grid-cols-2");

      const dailyBadge = getByTestId("daily-rate-badge");
      const weeklyBadge = getByTestId("weekly-rate-badge");

      expect(dailyBadge.textContent).toContain("$25");
      expect(dailyBadge.textContent).toContain("/day");
      expect(dailyBadge.className).toContain("bg-[#EFF4FA]");

      expect(weeklyBadge.textContent).toContain("$175");
      expect(weeklyBadge.textContent).toContain("/week");
      expect(weeklyBadge.className).toContain("bg-[#FFF3EB]");

      expect(container.textContent).not.toContain("Not provided");
    });

    it("renders discounted daily ($150 -> $120 /day) and weekly ($175 /week) on one horizontal row", () => {
      const discountedWeeklyFixture: Vehicle = {
        ...dailyAndWeeklyFixture,
        pricePerDayAud: 150,
        offerPriceAud: 120,
        weeklyRateAud: 175,
      };
      const { getByTestId } = render(
        <VehicleCard vehicle={discountedWeeklyFixture} variant="grid" />,
      );

      expect(getByTestId("pricing-row").className).toContain("grid-cols-2");
      expect(getByTestId("daily-rate-badge").textContent).toContain("$150");
      expect(getByTestId("daily-rate-badge").textContent).toContain("$120");
      expect(getByTestId("daily-rate-badge").textContent).toContain("/day");
      expect(getByTestId("weekly-rate-badge").textContent).toContain("$175");
      expect(getByTestId("weekly-rate-badge").textContent).toContain("/week");
    });

    it("shows 'Weekly: Not provided' in the same 2-column horizontal row when weeklyRateAud is missing and never fabricates 7x daily or $0", () => {
      const missingWeekly: Vehicle = {
        ...dailyAndWeeklyFixture,
        pricePerDayAud: 25,
        weeklyRateAud: null,
      };
      const { getByTestId, queryByTestId, container } = render(
        <VehicleCard vehicle={missingWeekly} variant="grid" />,
      );

      expect(getByTestId("pricing-row").className).toContain("grid-cols-2");
      expect(getByTestId("daily-rate-badge").textContent).toContain("$25");
      expect(queryByTestId("weekly-rate-badge")).toBeNull();
      expect(getByTestId("weekly-rate-missing").textContent).toContain("Weekly: Not provided");
      expect(container.textContent).not.toContain("$175");
      expect(container.textContent).not.toContain("$0");
      expect(container.textContent).not.toContain("/week");
    });

    it("treats zero weeklyRateAud (0) as missing and never renders $0 /week", () => {
      const zeroWeekly: Vehicle = {
        ...dailyAndWeeklyFixture,
        weeklyRateAud: 0,
      };
      const { getByTestId, queryByTestId, container } = render(
        <VehicleCard vehicle={zeroWeekly} variant="list" />,
      );

      expect(getByTestId("pricing-row").className).toContain("grid-cols-2");
      expect(queryByTestId("weekly-rate-badge")).toBeNull();
      expect(getByTestId("weekly-rate-missing").textContent).toContain("Weekly: Not provided");
      expect(container.textContent).not.toContain("$0");
    });

    it("treats missing or zero pricePerDayAud as unavailable in the left column and never renders $0 /day", () => {
      const zeroDaily: Vehicle = {
        ...dailyAndWeeklyFixture,
        pricePerDayAud: 0,
        weeklyRateAud: 175,
      };
      const { getByTestId, queryByTestId, container } = render(
        <VehicleCard vehicle={zeroDaily} variant="grid" />,
      );

      expect(getByTestId("pricing-row").className).toContain("grid-cols-2");
      expect(queryByTestId("daily-rate-badge")).toBeNull();
      expect(getByTestId("daily-rate-missing").textContent).toContain("Daily: Not provided");
      expect(getByTestId("weekly-rate-badge").textContent).toContain("$175");
      expect(container.textContent).not.toContain("$0");
    });
  });

  describe("3. Check Availability Routing, Parameter Preservation & Enquiry Pricing Consistency", () => {
    it("routes Check Availability to the exact vehicle detail enquiry section with pickup/return/location params and does NOT auto-create a lead", () => {
      const pickup = futureIsoDate(5);
      const returnDate = futureIsoDate(12);
      const { container } = render(
        <VehicleCard
          vehicle={dailyAndWeeklyFixture}
          variant="grid"
          enquiryQuery={`?pickup=${pickup}&return=${returnDate}&location=Melbourne`}
        />,
      );

      const article = container.querySelector("article[data-vehicle-id='fixture-veh-001']");
      expect(article).not.toBeNull();

      const cta = Array.from(container.querySelectorAll("a")).find((a) =>
        a.textContent?.includes("Check Availability"),
      );
      expect(cta).toBeTruthy();
      expect(cta?.getAttribute("href")).toBe(
        `/cars/2023-toyota-camry-hybrid-fixture?pickup=${pickup}&return=${returnDate}&location=Melbourne#enquiry-section`,
      );

      fireEvent.click(cta!);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("hydrates forwarded pickup/return/location params into EnquiryWidget, matches daily & weekly rates, and submits exactly one lead", async () => {
      const pickup = futureIsoDate(6);
      const returnDate = futureIsoDate(13);
      window.history.replaceState(
        {},
        "",
        `/cars/${dailyAndWeeklyFixture.slug}?pickup=${pickup}&return=${returnDate}&location=Southbank#enquiry-section`,
      );

      vi.mocked(global.fetch).mockResolvedValue(
        new Response(
          JSON.stringify({ success: true, leadId: "lead-avail-001" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      );

      render(
        <EnquiryWidget
          vehicleId={dailyAndWeeklyFixture.id}
          vendorId="vendor-melb-001"
          isLoggedIn={false}
          pricePerDay={dailyAndWeeklyFixture.pricePerDayAud}
          weeklyRateAud={dailyAndWeeklyFixture.weeklyRateAud}
          defaultCity={dailyAndWeeklyFixture.city}
          vehicleTitle={dailyAndWeeklyFixture.title}
          vendorName={dailyAndWeeklyFixture.vendorName}
        />,
      );

      // URL pickup, return, and location params hydrate cleanly
      await waitFor(() => {
        expect(screen.getByDisplayValue(pickup)).toBeDefined();
        expect(screen.getByDisplayValue(returnDate)).toBeDefined();
        expect(screen.getByDisplayValue("Southbank")).toBeDefined();
      });

      // Pricing consistency: matches card's $25/day (7 days = $175) and weekly rate $175 AUD /week
      const weeklyLine = screen.getByTestId("enquiry-weekly-rate");
      expect(weeklyLine.textContent).toContain("$175");
      expect(weeklyLine.textContent).toContain("AUD /week");

      // Fill customer fields and submit
      fireEvent.change(screen.getByPlaceholderText(/e\.g\. Sarah Jenkins/i), {
        target: { value: "Alex Taylor" },
      });
      fireEvent.change(screen.getByPlaceholderText(/name@example\.com/i), {
        target: { value: "alex.taylor@example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText(/0412 345 678/i), {
        target: { value: "0412 345 678" },
      });
      fireEvent.click(screen.getByRole("checkbox"));

      const submitBtn = screen.getByRole("button", { name: /request to book/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledTimes(1);
      });

      const [calledUrl, init] = vi.mocked(global.fetch).mock.calls[0];
      expect(calledUrl).toBe("/api/leads");
      const sentBody = JSON.parse(String((init as RequestInit).body));
      expect(sentBody.vehicleId).toBe("fixture-veh-001");
      expect(sentBody.vendorId).toBe("vendor-melb-001");
      expect(sentBody.startDate).toBe(pickup);
      expect(sentBody.endDate).toBe(returnDate);
      expect(sentBody.pickupCity).toBe("Southbank");

      await waitFor(() => {
        expect(screen.getByText(/booking request submitted!/i)).toBeDefined();
      });
    });

    it("shows 'Weekly rate not provided' in EnquiryWidget when weeklyRateAud is null", () => {
      render(
        <EnquiryWidget
          vehicleId={dailyAndWeeklyFixture.id}
          vendorId="vendor-melb-001"
          isLoggedIn={false}
          pricePerDay={120}
          weeklyRateAud={null}
          defaultCity="Sydney"
          vehicleTitle="2023 Mercedes-Benz C200 Sedan"
          vendorName="Sydney Prestige Cars"
        />,
      );

      expect(screen.getByTestId("enquiry-weekly-rate-missing").textContent).toContain(
        "Weekly rate not provided",
      );
      expect(screen.queryByTestId("enquiry-weekly-rate")).toBeNull();
    });

    it("keeps discounted daily offer price ($150 -> $120) consistent between VehicleCard and EnquiryWidget", () => {
      const offerVehicle: Vehicle = {
        ...dailyAndWeeklyFixture,
        pricePerDayAud: 150,
        offerPriceAud: 120,
        weeklyRateAud: null,
      };
      const { getByTestId, unmount } = render(
        <VehicleCard vehicle={offerVehicle} variant="grid" />,
      );
      const cardDaily = getByTestId("daily-rate-badge").textContent || "";
      expect(cardDaily).toContain("$150");
      expect(cardDaily).toContain("$120");
      expect(cardDaily).toContain("/day");
      unmount();

      render(
        <EnquiryWidget
          vehicleId={offerVehicle.id}
          vendorId="vendor-syd-001"
          isLoggedIn={false}
          pricePerDay={offerVehicle.pricePerDayAud}
          offerPrice={offerVehicle.offerPriceAud}
          weeklyRateAud={offerVehicle.weeklyRateAud}
          defaultCity="Sydney"
          vehicleTitle={offerVehicle.title}
          vendorName={offerVehicle.vendorName}
        />,
      );
      expect(screen.getByText("$120")).toBeDefined();
      expect(screen.getByText("$150")).toBeDefined();
    });
  });
});
