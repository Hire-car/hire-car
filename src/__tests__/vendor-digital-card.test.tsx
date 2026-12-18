/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { VendorDigitalCard } from "@/components/vendor/vendor-digital-card";
import { buildVendorVCard } from "@/lib/vendor/vcard";
import { buildAutoRentalSchema } from "@/lib/seo/schema";

describe("Workstream F — Vendor Digital Visitor Card, Scannable QR, vCard & AggregateRating JSON-LD", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders authorized vendor fields, scannable QR SVG inside scanner brackets, and handles copy/share/vCard cleanly", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    });

    const profileUrl = "https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95";
    const { container } = render(
      <VendorDigitalCard
        name="Techtonika Autolink Pty Ltd"
        slug="techtonika-autolink-pty-ltd-nsj95"
        profileUrl={profileUrl}
        verified={true}
        city="Sydney"
        state="NSW"
        phone="0434 930 437"
        email="bookings@techtonika.example.com"
        website="https://techtonika.example.com"
        averageRating={4.9}
        reviewCount={12}
      />,
    );

    expect(screen.getByText("Techtonika Autolink Pty Ltd")).toBeTruthy();
    expect(screen.getByText("Verified Operator")).toBeTruthy();
    expect(screen.getByText("Sydney, NSW")).toBeTruthy();
    expect(screen.getByText("Scan to save contact")).toBeTruthy();
    expect(screen.getByTestId("digital-card-rating").textContent).toContain("4.9");
    expect(screen.getByTestId("digital-card-rating").textContent).toContain("(12 published reviews)");

    // Genuine SVG QR rendered inside scanner frame
    const qrFrame = screen.getByTestId("vendor-qr-scanner-frame");
    const svg = qrFrame.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.querySelector("path")).not.toBeNull();

    // Copy Link writes canonical URL to clipboard
    fireEvent.click(screen.getByRole("button", { name: /Copy Link/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(profileUrl);
    });

    // Share Profile falls back to clipboard cleanly when Web Share API is unavailable
    fireEvent.click(screen.getByRole("button", { name: /Share Profile/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(2);
    });

    expect(container.querySelector('[data-testid="vendor-digital-card"]')).not.toBeNull();
  });

  it("omits star rating when reviewCount is 0 and builds a valid public-only RFC 6350 vCard", () => {
    render(
      <VendorDigitalCard
        name="New Operator Pty Ltd"
        slug="new-operator"
        profileUrl="https://www.hirecarmarketplace.com.au/vendors/new-operator"
        verified={false}
        city="Melbourne"
        state="VIC"
        averageRating={null}
        reviewCount={0}
      />,
    );

    expect(screen.queryByTestId("digital-card-rating")).toBeNull();
    expect(screen.queryByText("Verified Operator")).toBeNull();

    const vcf = buildVendorVCard({
      name: "Techtonika Autolink Pty Ltd",
      slug: "techtonika-autolink-pty-ltd-nsj95",
      profileUrl: "https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95",
      city: "Sydney",
      state: "NSW",
      phone: "0434 930 437",
      email: "bookings@techtonika.example.com",
      website: "https://techtonika.example.com",
    });

    expect(vcf).toContain("BEGIN:VCARD");
    expect(vcf).toContain("VERSION:3.0");
    expect(vcf).toContain("FN:Techtonika Autolink Pty Ltd");
    expect(vcf).toContain("TEL;TYPE=WORK,VOICE:0434 930 437");
    expect(vcf).toContain("URL;TYPE=PROFILE:https://www.hirecarmarketplace.com.au/vendors/techtonika-autolink-pty-ltd-nsj95");
    expect(vcf).toContain("END:VCARD");
  });

  it("emits JSON-LD AggregateRating on vendor AutoRental schema ONLY from real published reviews", () => {
    const withReviews = buildAutoRentalSchema({
      name: "Techtonika Autolink Pty Ltd",
      url: "/vendors/techtonika-autolink-pty-ltd-nsj95",
      city: "Sydney",
      state: "NSW",
      rating: { value: 4.9, count: 6 },
    });
    expect(withReviews.aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: 4.9,
      reviewCount: 6,
      bestRating: 5,
      worstRating: 1,
    });

    const withoutReviews = buildAutoRentalSchema({
      name: "Zero Reviews Operator",
      url: "/vendors/zero-reviews",
      rating: { value: 0, count: 0 },
    });
    expect(withoutReviews.aggregateRating).toBeUndefined();
  });
});
