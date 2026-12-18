// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

const { mockRevalidatePath, mockRevalidateTag } = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockRevalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: mockRevalidateTag,
  unstable_cache: (fn: unknown) => fn,
}));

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

import {
  resolveCanonicalVendorIdentity,
  classifyBillingSource,
  invalidateAdminVendorAndBillingCaches,
} from "@/lib/admin/vendor-identity";
import { mapSubscriptionRowToBillingRow } from "@/app/admin/billing/page";
import { AdminBillingTable, type BillingRow } from "@/app/admin/billing/billing-table";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Admin Billing vs Vendor Moderation Consistency & Truthful Payment Status", () => {
  it("resolves identical canonical vendor names across billing join and moderation fixtures", () => {
    const orgFixture = {
      id: "60000000-0000-4000-8000-000000000006",
      name: "  Karthik Tours and Transport Pty ltd  ",
      status: "suspended",
    };

    const fromVendorsPage = resolveCanonicalVendorIdentity(orgFixture);
    const fromBillingObjectJoin = resolveCanonicalVendorIdentity(orgFixture);
    const fromBillingArrayJoin = resolveCanonicalVendorIdentity([orgFixture]);

    expect(fromVendorsPage.vendorName).toBe("Karthik Tours and Transport Pty ltd");
    expect(fromBillingObjectJoin.vendorName).toBe(fromVendorsPage.vendorName);
    expect(fromBillingArrayJoin.vendorName).toBe(fromVendorsPage.vendorName);
    expect(fromBillingObjectJoin.vendorStatus).toBe("suspended");

    const mapped = mapSubscriptionRowToBillingRow({
      id: "sub-row-1",
      organization_id: orgFixture.id,
      plan_code: "starter",
      status: "active",
      payment_source: "manual_offline",
      stripe_subscription_id: null,
      current_period_start: null,
      current_period_end: null,
      created_at: "2026-12-17T09:05:00Z",
      organizations: orgFixture,
    });

    expect(mapped.vendor_name).toBe(fromVendorsPage.vendorName);
    expect(mapped.vendor_status).toBe("suspended");
    expect(mapped.billing_source).toBe("manual_offline");
    expect(mapped.period_start).toBe("");
    expect(mapped.period_end).toBe("");
  });

  it("classifies Stripe-verified, manual/offline, and unlinked local subscription rows truthfully", () => {
    expect(
      classifyBillingSource({
        paymentSource: "stripe",
        stripeSubscriptionId: "sub_1RealStripeId",
      }),
    ).toEqual({
      kind: "stripe_verified",
      label: "Stripe",
      isStripeBacked: true,
    });

    expect(
      classifyBillingSource({
        paymentSource: "manual_offline",
        stripeSubscriptionId: null,
      }),
    ).toEqual({
      kind: "manual_offline",
      label: "Manual / Admin",
      isStripeBacked: false,
    });

    // Legacy row with payment_source='stripe' default but NO Stripe subscription ID
    expect(
      classifyBillingSource({
        paymentSource: "stripe",
        stripeSubscriptionId: null,
      }),
    ).toEqual({
      kind: "unlinked_local",
      label: "Local (no Stripe ID)",
      isStripeBacked: false,
    });
  });

  it("renders real period dates when present, honest '—' when absent, non-approved status chips, and billing source badges", () => {
    const rows: BillingRow[] = [
      {
        id: "1",
        vendor_id: "org-1",
        vendor_name: "Veloora Hire Car",
        vendor_status: "approved",
        plan_code: "pro",
        status: "active",
        billing_source: "stripe_verified",
        billing_source_label: "Stripe",
        stripe_subscription_id: "sub_test_veloora",
        period_start: "2026-12-01T00:00:00.000Z",
        period_end: "2027-01-01T00:00:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "2",
        vendor_id: "org-2",
        vendor_name: "Karthik Tours and Transport Pty ltd",
        vendor_status: "suspended",
        plan_code: "starter",
        status: "active",
        billing_source: "manual_offline",
        billing_source_label: "Manual / Admin",
        stripe_subscription_id: null,
        period_start: "",
        period_end: "",
        created_at: "2026-12-17T09:05:00.000Z",
      },
      {
        id: "3",
        vendor_id: "org-3",
        vendor_name: "Aplus Car Hire",
        vendor_status: "pending",
        plan_code: "starter",
        status: "active",
        billing_source: "unlinked_local",
        billing_source_label: "Local (no Stripe ID)",
        stripe_subscription_id: null,
        period_start: "",
        period_end: "",
        created_at: "2026-12-17T10:05:00.000Z",
      },
    ];

    render(<AdminBillingTable data={rows} />);

    // Real Stripe dates rendered (AU format) for Veloora Hire Car
    expect(screen.getAllByText(/01\/12\/2026|1\/12\/2026/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/01\/01\/2027|1\/01\/2027/).length).toBeGreaterThanOrEqual(1);

    // Honest "—" rendered for missing period_start & period_end (2 rows x 2 columns = 4)
    expect(screen.getAllByText("—")).toHaveLength(4);

    // Non-approved status chips rendered ONLY for Karthik (suspended) and Aplus (pending), NOT Veloora (approved)
    const statusChips = screen.getAllByTestId("billing-vendor-status-chip");
    expect(statusChips).toHaveLength(2);
    expect(statusChips.map((el) => el.textContent?.trim())).toEqual(["suspended", "pending"]);
    expect(statusChips[0].getAttribute("href")).toBe("/admin/vendors?status=suspended");
    expect(statusChips[1].getAttribute("href")).toBe("/admin/vendors?status=pending");

    // Honest billing source pills rendered for all 3 rows
    expect(screen.getByText("Stripe")).toBeTruthy();
    expect(screen.getByText("Manual / Admin")).toBeTruthy();
    expect(screen.getByText("Local (no Stripe ID)")).toBeTruthy();

    // Search filters cleanly by vendor status chip or vendor name
    const searchInput = screen.getByPlaceholderText("Search by vendor, plan, or status...");
    fireEvent.change(searchInput, { target: { value: "suspended" } });
    expect(screen.getByText("Karthik Tours and Transport Pty ltd")).toBeTruthy();
    expect(screen.queryByText("Veloora Hire Car")).toBeNull();
  });

  it("invalidates all shared admin billing/vendor/subscription cache tags and paths across mutations", () => {
    invalidateAdminVendorAndBillingCaches("org-123");

    const tagCalls = mockRevalidateTag.mock.calls.map((c) => c[0]);
    expect(tagCalls).toContain("admin-billing");
    expect(tagCalls).toContain("admin-vendors");
    expect(tagCalls).toContain("admin-subscriptions");
    expect(tagCalls).toContain("vendors");
    expect(tagCalls).toContain("subscriptions");
    expect(tagCalls).toContain("vendor-metrics-org-123");

    const pathCalls = mockRevalidatePath.mock.calls.map((c) => c[0]);
    expect(pathCalls).toContain("/admin/billing");
    expect(pathCalls).toContain("/admin/vendors");
    expect(pathCalls).toContain("/admin/subscriptions");

    // Static guard: org rename, vendor moderation, and Stripe webhook helpers invalidate admin billing/vendor caches
    const settingsSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/vendor/settings/actions.ts"),
      "utf8",
    );
    const adminActionsSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/admin/actions.ts"),
      "utf8",
    );
    const webhookHelpersSrc = fs.readFileSync(
      path.join(process.cwd(), "src/lib/billing/webhook-helpers.ts"),
      "utf8",
    );
    const webhookRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/stripe/webhook/route.ts"),
      "utf8",
    );

    expect(settingsSrc).toContain("invalidateAdminVendorAndBillingCaches");
    expect(adminActionsSrc).toContain('safeRevalidateTag("admin-billing")');
    expect(webhookHelpersSrc).toContain("invalidateAdminVendorAndBillingCaches");
    expect(webhookRouteSrc).toContain("current_period_start");
    expect(webhookRouteSrc).toContain("invalidateAdminVendorAndBillingCaches");
  });
});
