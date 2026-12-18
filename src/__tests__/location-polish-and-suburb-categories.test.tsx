/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { SydneyContent } from "@/components/locations/sydney-content";
import { SuburbCategoryBanners } from "@/components/locations/suburb-category-banners";
import { getSuburbMeta } from "@/lib/seo/suburbs";

describe("Workstreams D & E — Location Content Preservation & Bankstown Category Discovery", () => {
  afterEach(() => {
    cleanup();
  });

  it("preserves all original Sydney editorial copy, links, price ranges, tips, and footnotes verbatim while upgrading visual presentation", () => {
    const { container } = render(<SydneyContent />);
    const text = container.textContent || "";

    // Verbatim copy assertions
    expect(text).toContain("potentially save up to 30% on car rentals");
    expect(text).toContain("Most importantly, don't compare only the daily rate.");
    expect(text).toContain("Current Sydney listings may offer small cars from around $45 per day");
    expect(text).toContain("Sydney Car Rental Price Comparison by Vehicle Type");
    expect(text).toContain("AUD $40–$80");
    expect(text).toContain("AUD $45–$90");
    expect(text).toContain("AUD $60–$110");
    expect(text).toContain("AUD $70–$140");
    expect(text).toContain("AUD $90–$170+");
    expect(text).toContain("AUD $150–$300+");
    expect(text).toContain("*Indicative ranges only. Actual prices change based on dates, supplier, vehicle availability, location, insurance and extras.");
    expect(text).toContain("Sydney Car Hire Tips");
    expect(text).toContain("Book according to your actual needs");
    expect(text).toContain("Check the fuel policy");
    expect(text).toContain("Understand the excess");
    expect(text).toContain("Inspect the vehicle");
    expect(text).toContain("Check parking arrangements");
    expect(text).toContain("NSW Government states that eligible temporary overseas visitors");
    expect(text).toContain("Top Car Rental Companies in Sydney");

    // Brand-orange table header applied
    const thead = container.querySelector("thead");
    expect(thead?.className).toContain("bg-[#ea580c]");
    expect(thead?.className).toContain("text-white");

    // Internal category links preserved
    expect(container.querySelector('a[href="/locations/sydney/suv"]')).not.toBeNull();
    expect(container.querySelector('a[href="/locations/sydney/van"]')).not.toBeNull();
    expect(container.querySelector('a[href="/locations/sydney/luxury"]')).not.toBeNull();
  });

  it("registers Bankstown (NSW 2200) alongside Blacktown in SUBURB_REGISTRY and renders data-driven category banners only for active inventory", () => {
    const bankstown = getSuburbMeta("sydney", "bankstown");
    expect(bankstown).not.toBeNull();
    expect(bankstown?.name).toBe("Bankstown");
    expect(bankstown?.postcode).toBe("2200");
    expect(getSuburbMeta("sydney", "blacktown")?.name).toBe("Blacktown");

    const { container } = render(
      <SuburbCategoryBanners
        citySlug="sydney"
        suburbSlug="bankstown"
        suburbName="Bankstown"
        categories={[
          { category: "Sedan", count: 5 },
          { category: "Van", count: 2 },
          { category: "Luxury", count: 0 }, // Must NOT render zero-inventory banner
        ]}
      />,
    );

    expect(screen.getByText("Car Hire in Bankstown")).toBeTruthy();
    expect(screen.getByText("Van Hire in Bankstown")).toBeTruthy();
    expect(screen.queryByText("Luxury Car Hire in Bankstown")).toBeNull();
    expect(container.querySelector('a[href="/locations/sydney/suburbs/bankstown/sedan"]')).not.toBeNull();
    expect(container.querySelector('a[href="/locations/sydney/suburbs/bankstown/van"]')).not.toBeNull();
    expect(container.querySelector('a[href="/locations/sydney/suburbs/bankstown/luxury"]')).toBeNull();
  });
});
