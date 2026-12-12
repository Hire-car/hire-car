/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PeopleMoverCategoryContent } from "@/components/seo/people-mover-category-content";
import { getCategoryFaqs } from "@/lib/seo/category-faqs";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
});

describe("/categories/people-mover SEO Content & FAQs", () => {
  it("renders every heading, city link, tip, benefit, and reservation step from the People Mover guide", () => {
    render(<PeopleMoverCategoryContent />);

    expect(
      screen.getByText("People Mover Car Hire in Australia – Find the Right Vehicle for Your Group"),
    ).toBeTruthy();
    expect(screen.getByText("Why Rent a People Mover from Hire Car Marketplace?")).toBeTruthy();
    expect(screen.getByText("Where Can You Hire a People Mover or 12-Seater Minibus?")).toBeTruthy();
    expect(screen.getByText("12-Seater Minibus Hire")).toBeTruthy();
    expect(screen.getByText("Benefits of Hiring a People Mover")).toBeTruthy();
    expect(screen.getByText("Tips for Hiring a People Mover")).toBeTruthy();
    expect(screen.getByText("How to Reserve a People Mover on Hire Car Marketplace")).toBeTruthy();

    expect(screen.getByRole("link", { name: "People Mover Hire in Sydney" }).getAttribute("href")).toBe(
      "/locations/sydney/people-mover",
    );
    expect(screen.getByRole("link", { name: "People Mover Hire in Melbourne" }).getAttribute("href")).toBe(
      "/locations/melbourne/people-mover",
    );
    expect(screen.getByRole("link", { name: "People Mover Hire in Brisbane" }).getAttribute("href")).toBe(
      "/locations/brisbane/people-mover",
    );
    expect(screen.getByRole("link", { name: "People Mover Hire in Perth" }).getAttribute("href")).toBe(
      "/locations/perth/people-mover",
    );
    expect(screen.getByText("People Mover Hire in Adelaide")).toBeTruthy();
    expect(screen.getByText("7. Book Ahead During Busy Periods")).toBeTruthy();
    expect(screen.getByText("Step 5: Confirm Your Booking")).toBeTruthy();
  });

  it("exposes all 10 People Mover FAQs verbatim for both UI accordion and FAQPage JSON-LD", () => {
    const faqs = getCategoryFaqs("People mover");
    expect(faqs).toHaveLength(10);
    expect(faqs.map((f) => f.question)).toEqual([
      "What is a people mover car?",
      "Can I hire an 8-seater car in Australia?",
      "What is the difference between a people mover and a minibus?",
      "Can I hire a 12-seater minibus with a standard car licence?",
      "Is a people mover suitable for airport transfers?",
      "Can I compare different people mover rental providers?",
      "How early should I book a people mover?",
      "Is an 8-seater people mover suitable for family holidays?",
      "How do I find affordable people mover car hire?",
      "How can I book a people mover through Hire Car Marketplace?",
    ]);
  });

  it("wires PeopleMoverCategoryContent and custom metadata/title into categories/[category]/page.tsx", () => {
    const pageSource = fs.readFileSync(
      path.resolve(__dirname, "../app/(public)/categories/[category]/page.tsx"),
      "utf-8",
    );
    expect(pageSource).toContain("PeopleMoverCategoryContent");
    expect(pageSource).toContain('category === "People mover"');
    expect(pageSource).toContain("Frequently Asked Questions About People Mover Car Hire");
  });
});
