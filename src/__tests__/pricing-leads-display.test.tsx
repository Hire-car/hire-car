/**
 * @vitest-environment jsdom
 */
import type { ReactNode } from "react";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { PricingContent } from "@/app/(public)/pricing/pricing-content";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/motion-scroll", () => ({
  MotionScroll: ({
    children,
    className,
  }: {
    children: ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
}));

afterEach(() => {
  cleanup();
});

afterAll(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 10));
});

describe("Pricing Page Leads Display Update", () => {
  it("renders zero mentions of 'leads' or 'No leads' on the Starter ($20) card while preserving existing features", () => {
    const { unmount } = render(<PricingContent />);
    try {
      const starterCard = screen.getByTestId("plan-card-starter");
      const starterText = starterCard.textContent ?? "";

      expect(starterText).toContain("Starter");
      expect(starterText).toContain("$20");
      expect(starterText).toContain("5 vehicles");
      expect(starterText).toContain("1 branch");
      expect(starterText).not.toMatch(/\bleads\b/i);
      expect(starterText).not.toMatch(/no leads/i);
      expect(starterText).not.toMatch(/minimum\s+\d+\s+leads/i);
      expect(screen.queryByTestId("plan-leads-item-starter")).toBeNull();
    } finally {
      unmount();
    }
  });

  it("renders '10 leads / month' highlighted in light orange on Growth ($49) and '25 leads / month' in light blue on Pro ($99)", () => {
    const { unmount } = render(<PricingContent />);
    try {
      const growthCard = screen.getByTestId("plan-card-growth");
      expect(growthCard.textContent).toContain("$49");
      const growthLeads = within(growthCard).getByTestId("plan-leads-item-growth");
      expect(growthLeads.textContent).toContain("10 leads / month");
      expect(growthLeads.className).toContain("bg-orange-50");
      expect(growthLeads.className).toContain("text-orange-700");

      const proCard = screen.getByTestId("plan-card-pro");
      expect(proCard.textContent).toContain("$99");
      const proLeads = within(proCard).getByTestId("plan-leads-item-pro");
      expect(proLeads.textContent).toContain("25 leads / month");
      expect(proLeads.className).toContain("bg-blue-50");
      expect(proLeads.className).toContain("text-blue-700");
    } finally {
      unmount();
    }
  });
});
