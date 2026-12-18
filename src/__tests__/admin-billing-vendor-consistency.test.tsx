// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

const { mockRevalidatePath, mockRevalidateTag, mockRouterReplace } = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockRevalidateTag: vi.fn(),
  mockRouterReplace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mockRouterReplace,
    push: vi.fn(),
    refresh: vi.fn(),
  }),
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
import {
  fetchAdminVendorsPageData,
  sanitizePostgrestSearchTerm,
  buildVendorSearchOrFilter,
} from "@/lib/admin/vendors-query";
import { AdminVendorsTable } from "@/app/admin/vendors/vendors-table";
import { GET as reconcileSubscriptionsGet } from "@/app/api/cron/reconcile-subscriptions/route";
import type { NextRequest } from "next/server";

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

  it("supports server-side vendor search before pagination across page-2 approved rows, suspended rows, owner names, and empty q", async () => {
    const approvedFixtures = Array.from({ length: 25 }, (_, i) => ({
      id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      name: i === 23 ? "Veloora PageTwo Hire Car" : `Approved Vendor ${i + 1}`,
      slug: `approved-vendor-${i + 1}`,
      abn: `100000000${String(i + 10).slice(-2)}`,
      billing_email: i === 23 ? "pagetwo@veloora.test" : `vendor${i + 1}@hirecar.test`,
      phone: "+61400000000",
      status: "approved",
      created_at: `2026-12-${String(25 - i).padStart(2, "0")}T00:00:00Z`,
      suspended_at: null,
      branches: [{ count: 1 }],
      organization_members: [{ user_id: `u-${i}`, profiles: { full_name: `Owner ${i + 1}` } }],
    }));
    const suspendedFixtures = [
      {
        id: "60000000-0000-4000-8000-000000000006",
        name: "Karthik Tours and Transport Pty ltd",
        slug: "karthik-tours",
        abn: "41123456789",
        billing_email: "karthik@hirecar.test",
        phone: "+61400000006",
        status: "suspended",
        created_at: "2026-12-17T09:00:00Z",
        suspended_at: "2026-12-17T09:30:00Z",
        branches: [{ count: 1 }],
        organization_members: [{ user_id: "u-karthik", profiles: { full_name: "Karthik Nair" } }],
      },
    ];
    const allOrgs = [...approvedFixtures, ...suspendedFixtures];

    let capturedOrFilter: string | null = null;

    const createMockSupabase = () => ({
      from: (table: string) => {
        if (table === "profiles") {
          return {
            select: () => ({
              ilike: (_col: string, pattern: string) => ({
                limit: async () => {
                  const needle = pattern.replace(/%/g, "").toLowerCase();
                  if ("karthik nair".includes(needle)) {
                    return { data: [{ id: "u-karthik" }], error: null };
                  }
                  return { data: [], error: null };
                },
              }),
            }),
          };
        }
        if (table === "organization_members") {
          return {
            select: () => ({
              in: (_col: string, userIds: string[]) => ({
                limit: async () => ({
                  data: userIds.includes("u-karthik")
                    ? [{ organization_id: "60000000-0000-4000-8000-000000000006" }]
                    : [],
                  error: null,
                }),
              }),
            }),
          };
        }

        // organizations table
        return {
          select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
            let statusVal = "";
            let orClause: string | null = null;
            const applyFilters = () => {
              let rows = allOrgs.filter((o) => o.status === statusVal);
              if (orClause) {
                const nameMatch = orClause.match(/name\.ilike\.%([^%]+)%/i);
                const needle = (nameMatch?.[1] ?? "").toLowerCase();
                const inMatch = orClause.match(/id\.in\.\(([^)]+)\)/);
                const matchedIds = inMatch ? inMatch[1].split(",") : [];
                rows = rows.filter(
                  (o) =>
                    o.name.toLowerCase().includes(needle) ||
                    o.abn.toLowerCase().includes(needle) ||
                    o.billing_email.toLowerCase().includes(needle) ||
                    matchedIds.includes(o.id),
                );
              }
              return rows;
            };

            const builder = {
              eq: (_col: string, val: string) => {
                statusVal = val;
                if (opts?.head) {
                  return Promise.resolve({ count: applyFilters().length, error: null });
                }
                return builder;
              },
              or: (clause: string) => {
                orClause = clause;
                capturedOrFilter = clause;
                return builder;
              },
              order: () => builder,
              range: (from: number, to: number) => {
                const matched = applyFilters();
                return Promise.resolve({
                  data: matched.slice(from, to + 1),
                  count: matched.length,
                  error: null,
                });
              },
            };
            return builder;
          },
        };
      },
    });

    // 1. Empty q returns unfiltered page 1 (20 of 25 approved) without applying .or()
    capturedOrFilter = null;
    const unfiltered = await fetchAdminVendorsPageData({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: createMockSupabase() as any,
      statusFilter: "approved",
      page: 1,
      pageSize: 20,
      searchQuery: "",
    });
    expect(capturedOrFilter).toBeNull();
    expect(unfiltered.vendors).toHaveLength(20);
    expect(unfiltered.filteredTotal).toBe(25);
    expect(unfiltered.counts.approved).toBe(25);
    expect(unfiltered.vendors.some((v) => v.name === "Veloora PageTwo Hire Car")).toBe(false);

    // 2. Searching a vendor that lives ONLY on page 2 returns it on page 1 BEFORE pagination
    const page2Hit = await fetchAdminVendorsPageData({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: createMockSupabase() as any,
      statusFilter: "approved",
      page: 1,
      pageSize: 20,
      searchQuery: "veloora pagetwo",
    });
    expect(page2Hit.vendors).toHaveLength(1);
    expect(page2Hit.vendors[0].name).toBe("Veloora PageTwo Hire Car");
    expect(page2Hit.filteredTotal).toBe(1);
    expect(page2Hit.counts.approved).toBe(25);

    // 3. Searching across Suspended returns Karthik (and owner match works too)
    const suspendedHit = await fetchAdminVendorsPageData({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: createMockSupabase() as any,
      statusFilter: "suspended",
      page: 1,
      pageSize: 20,
      searchQuery: "Karthik Nair",
    });
    expect(suspendedHit.vendors).toHaveLength(1);
    expect(suspendedHit.vendors[0].name).toBe("Karthik Tours and Transport Pty ltd");
    expect(capturedOrFilter).toContain("id.in.(60000000-0000-4000-8000-000000000006)");

    // Sanitizer strips PostgREST filter syntax characters cleanly
    expect(sanitizePostgrestSearchTerm("Karthik, (test)*")).toBe("Karthik test");
    expect(buildVendorSearchOrFilter("Veloora", [])).toBe(
      "name.ilike.%Veloora%,abn.ilike.%Veloora%,billing_email.ilike.%Veloora%",
    );

    // AdminVendorsTable syncs search form submission to URL params (status + q)
    render(
      <AdminVendorsTable
        data={[]}
        statusFilter="approved"
        initialSearch=""
        moderateVendor={vi.fn()}
      />,
    );
    const input = screen.getByPlaceholderText(
      "Search vendors by name, ABN, email, or owner...",
    );
    fireEvent.change(input, { target: { value: "Veloora" } });
    fireEvent.submit(input.closest("form")!);
    expect(mockRouterReplace).toHaveBeenCalledWith(
      "/admin/vendors?status=approved&q=Veloora",
      { scroll: false },
    );
  });

  it("schedules /api/cron/reconcile-subscriptions in vercel.json and fails closed with 401 without CRON_SECRET", async () => {
    const vercelJson = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8"),
    ) as { crons: Array<{ path: string; schedule: string }> };

    expect(vercelJson.crons).toEqual(
      expect.arrayContaining([
        { path: "/api/cron/daily-blog", schedule: "0 18 * * *" },
        { path: "/api/cron/warm-cache", schedule: "0 0 * * *" },
        { path: "/api/cron/reconcile-subscriptions", schedule: "0 */6 * * *" },
      ]),
    );

    const originalCronSecret = process.env.CRON_SECRET;
    try {
      // Unset CRON_SECRET must fail closed with 401
      delete process.env.CRON_SECRET;
      const reqNoSecret = new Request("http://localhost:3005/api/cron/reconcile-subscriptions") as unknown as NextRequest;
      const resUnset = await reconcileSubscriptionsGet(reqNoSecret);
      expect(resUnset.status).toBe(401);

      // Missing or wrong Authorization header with CRON_SECRET set must return 401
      process.env.CRON_SECRET = "test-cron-secret-value";
      const resMissingAuth = await reconcileSubscriptionsGet(reqNoSecret);
      expect(resMissingAuth.status).toBe(401);

      const reqWrongAuth = new Request("http://localhost:3005/api/cron/reconcile-subscriptions", {
        headers: { authorization: "Bearer wrong-secret" },
      }) as unknown as NextRequest;
      const resWrong = await reconcileSubscriptionsGet(reqWrongAuth);
      expect(resWrong.status).toBe(401);
    } finally {
      if (originalCronSecret === undefined) {
        delete process.env.CRON_SECRET;
      } else {
        process.env.CRON_SECRET = originalCronSecret;
      }
    }
  });
});
