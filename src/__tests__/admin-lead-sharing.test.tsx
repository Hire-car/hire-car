/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { render, fireEvent } from "@testing-library/react";

// Mock email & auth modules
const sendLeadAlertMock = vi.fn<(...args: unknown[]) => Promise<{ skipped: boolean }>>(
  async () => ({ skipped: false }),
);
const sendCustomerEnquiryConfirmationMock = vi.fn<
  (...args: unknown[]) => Promise<{ skipped: boolean }>
>(async () => ({ skipped: false }));

vi.mock("@/lib/email/ses", () => ({
  sendLeadAlert: (...args: unknown[]) => sendLeadAlertMock(...args),
  sendCustomerEnquiryConfirmation: (...args: unknown[]) =>
    sendCustomerEnquiryConfirmationMock(...args),
}));

const requireApiAdminMock = vi.fn();
vi.mock("@/lib/security/auth", () => ({
  requireApiAdmin: () => requireApiAdminMock(),
  requireAdmin: vi.fn(async () => ({ id: "admin-uuid-1", email: "admin@hirecar.com.au" })),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
  }),
}));

// Stateful in-memory Supabase admin client mock for lead sharing tests
const dbState = {
  leads: new Map<string, Record<string, unknown>>(),
  organizations: new Map<string, Record<string, unknown>>(),
  lead_shares: [] as Array<Record<string, unknown>>,
  lead_vendor_assignments: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  audit_logs: [] as Array<Record<string, unknown>>,
  lead_events: [] as Array<Record<string, unknown>>,
  leadsInsertCalled: false,
  leadsUpdateCalled: false,
  simulateMissingLeadSharesTable: false,
};

function createMockSupabase() {
  return {
    from: (table: string) => {
      if (table === "leads") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data: dbState.leads.get(val) ?? null,
                error: null,
              }),
            }),
          }),
          insert: () => {
            dbState.leadsInsertCalled = true;
            throw new Error("Sharing must NEVER insert duplicate leads!");
          },
          update: () => {
            dbState.leadsUpdateCalled = true;
            throw new Error("Sharing must NEVER mutate original leads!");
          },
        };
      }

      if (table === "organizations") {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) => ({
              then: undefined,
              data: ids
                .map((id) => dbState.organizations.get(id))
                .filter(Boolean),
              error: null,
            }),
          }),
        };
      }

      if (table === "lead_shares") {
        if (dbState.simulateMissingLeadSharesTable) {
          const missingErr = {
            code: "42P01",
            message: 'relation "public.lead_shares" does not exist',
          };
          const errPromise = Promise.resolve({ data: null, error: missingErr });
          const missingChain: Record<string, unknown> = {
            eq: () => missingChain,
            neq: () => missingChain,
            in: () => missingChain,
            order: () => missingChain,
            limit: () => missingChain,
            then: errPromise.then.bind(errPromise),
          };
          return {
            select: () => missingChain,
            insert: () => ({
              select: () => ({
                single: async () => ({ data: null, error: missingErr }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: (_col: string, leadId: string) => ({
              neq: (_col2: string, status: string) =>
                Promise.resolve({
                  data: dbState.lead_shares.filter(
                    (s) => s.lead_id === leadId && s.status !== status,
                  ),
                  error: null,
                }),
              order: () =>
                Promise.resolve({
                  data: dbState.lead_shares
                    .filter((s) => s.lead_id === leadId)
                    .map((s) => {
                      const org = dbState.organizations.get(
                        String(s.recipient_organization_id),
                      );
                      return {
                        ...s,
                        recipient: org ?? null,
                        admin_profile: {
                          id: s.shared_by_user_id,
                          full_name: "Super Admin",
                          email: "admin@hirecar.com.au",
                        },
                      };
                    }),
                  error: null,
                }),
            }),
          }),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const duplicate = dbState.lead_shares.find(
                  (s) =>
                    s.lead_id === row.lead_id &&
                    s.recipient_organization_id === row.recipient_organization_id &&
                    s.status !== "revoked",
                );
                if (duplicate) {
                  return { data: null, error: { code: "23505", message: "duplicate" } };
                }
                const created = {
                  id: `share-${dbState.lead_shares.length + 1}`,
                  ...row,
                };
                dbState.lead_shares.push(created);
                return { data: { id: created.id }, error: null };
              },
            }),
          }),
        };
      }

      if (table === "lead_vendor_assignments") {
        const makeFilterChain = (rows: Array<Record<string, unknown>>) => {
          let current = [...rows];
          const chain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              current = current.filter((r) => r[col] === val);
              return chain;
            },
            in: (col: string, vals: unknown[]) => {
              current = current.filter((r) => vals.includes(r[col]));
              return chain;
            },
            then: (resolve: (v: unknown) => void) => resolve({ data: current, error: null }),
          };
          return chain;
        };

        return {
          select: () => makeFilterChain(dbState.lead_vendor_assignments),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const duplicate = dbState.lead_vendor_assignments.find(
                  (a) =>
                    a.lead_id === row.lead_id &&
                    a.organization_id === row.organization_id,
                );
                if (duplicate) {
                  return { data: null, error: { code: "23505", message: "duplicate key" } };
                }
                const created = {
                  id: `assign-${dbState.lead_vendor_assignments.length + 1}`,
                  assigned_at: row.assigned_at ?? new Date().toISOString(),
                  ...row,
                };
                dbState.lead_vendor_assignments.push(created);
                return { data: { id: created.id }, error: null };
              },
            }),
          }),
          upsert: async (row: Record<string, unknown>) => {
            const idx = dbState.lead_vendor_assignments.findIndex(
              (a) =>
                a.lead_id === row.lead_id &&
                a.organization_id === row.organization_id,
            );
            if (idx >= 0) {
              dbState.lead_vendor_assignments[idx] = {
                ...dbState.lead_vendor_assignments[idx],
                ...row,
              };
            } else {
              dbState.lead_vendor_assignments.push({
                id: `assign-${dbState.lead_vendor_assignments.length + 1}`,
                assigned_at: new Date().toISOString(),
                ...row,
              });
            }
            return { error: null };
          },
        };
      }

      if (table === "profiles") {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) =>
              Promise.resolve({
                data: ids.map((id) => ({
                  id,
                  full_name: id === ADMIN_ID ? "Super Admin" : "Platform User",
                  email: id === ADMIN_ID ? "admin@hirecar.com.au" : "user@example.com",
                })),
                error: null,
              }),
          }),
        };
      }

      if (table === "notifications") {
        return {
          insert: (row: Record<string, unknown>) => {
            dbState.notifications.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }

      if (table === "audit_logs") {
        const makeAuditChain = (rows: Array<Record<string, unknown>>) => {
          let current = [...rows];
          const chain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              current = current.filter((r) => r[col] === val);
              return chain;
            },
            in: (col: string, vals: unknown[]) => {
              current = current.filter((r) => vals.includes(r[col]));
              return chain;
            },
            order: () => chain,
            limit: (n: number) => {
              current = current.slice(0, n);
              return chain;
            },
            then: (resolve: (v: unknown) => void) => resolve({ data: current, error: null }),
          };
          return chain;
        };

        return {
          select: () => makeAuditChain(dbState.audit_logs),
          insert: (row: Record<string, unknown>) => {
            const created = {
              id: `audit-${dbState.audit_logs.length + 1}`,
              created_at: new Date().toISOString(),
              ...row,
            };
            dbState.audit_logs.push(created);
            const result = Promise.resolve({ data: { id: created.id }, error: null });
            return {
              then: result.then.bind(result),
              select: () => ({
                single: async () => ({ data: { id: created.id }, error: null }),
              }),
            };
          },
        };
      }

      if (table === "lead_events") {
        return {
          insert: (row: Record<string, unknown>) => {
            dbState.lead_events.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }

      return {
        select: () => Promise.resolve({ data: [], error: null }),
        insert: () => Promise.resolve({ error: null }),
      };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => createMockSupabase(),
}));

import {
  shareLeadWithVendorsCore,
  getLeadSharingHistory,
  getAllLeadSharingHistory,
  getAdminSharedLeadsForOrganizations,
} from "@/lib/leads/lead-sharing";
import { POST as shareLeadPostRoute, GET as shareLeadGetRoute } from "@/app/api/admin/leads/[id]/share/route";
import { AdminLeadsTable } from "@/app/admin/leads/leads-table";

const LEAD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PRIMARY_ORG_ID = "11111111-1111-4111-8111-111111111111";
const VENDOR_B_ID = "22222222-2222-4222-8222-222222222222";
const VENDOR_C_ID = "33333333-3333-4333-8333-333333333333";
const SUSPENDED_ORG_ID = "44444444-4444-4444-8444-444444444444";
const ADMIN_ID = "99999999-9999-4999-8999-999999999999";

describe("Feature 4 — Admin Lead Sharing, History & Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbState.leads.clear();
    dbState.organizations.clear();
    dbState.lead_shares = [];
    dbState.lead_vendor_assignments = [];
    dbState.notifications = [];
    dbState.audit_logs = [];
    dbState.lead_events = [];
    dbState.leadsInsertCalled = false;
    dbState.leadsUpdateCalled = false;
    dbState.simulateMissingLeadSharesTable = false;

    dbState.leads.set(LEAD_ID, {
      id: LEAD_ID,
      vendor_id: PRIMARY_ORG_ID,
      vehicle_id: "veh-1",
      customer_name: "Sarah Connor",
      pickup_city: "Saint Marys",
      start_date: "2026-12-15",
      end_date: "2026-12-20",
      status: "new",
      vehicles: { title: "2023 Toyota Camry Hybrid" },
    });

    dbState.organizations.set(PRIMARY_ORG_ID, {
      id: PRIMARY_ORG_ID,
      name: "Original Fleet Co",
      status: "approved",
      billing_email: "orig@example.com",
      phone: "0400000001",
    });
    dbState.organizations.set(VENDOR_B_ID, {
      id: VENDOR_B_ID,
      name: "ABC Car Rentals",
      status: "approved",
      billing_email: "abc@example.com",
      phone: "0400000002",
    });
    dbState.organizations.set(VENDOR_C_ID, {
      id: VENDOR_C_ID,
      name: "Sydney Auto Hire",
      status: "approved",
      billing_email: "sydney@example.com",
      phone: "0400000003",
    });
    dbState.organizations.set(SUSPENDED_ORG_ID, {
      id: SUSPENDED_ORG_ID,
      name: "Suspended Rentals",
      status: "suspended",
      billing_email: "susp@example.com",
      phone: "0400000004",
    });
  });

  it("shares a lead with multiple eligible vendors, preserves original lead, prevents duplicates, and notifies vendors ONLY", async () => {
    const res = await shareLeadWithVendorsCore({
      leadId: LEAD_ID,
      recipientOrganizationIds: [
        VENDOR_B_ID,
        VENDOR_C_ID,
        PRIMARY_ORG_ID, // should be skipped as primary owner
        SUSPENDED_ORG_ID, // should be rejected as ineligible
      ],
      adminUserId: ADMIN_ID,
      adminEmail: "admin@hirecar.com.au",
      notes: "Backup availability in Western Sydney",
    });

    expect(res.shared).toHaveLength(2);
    expect(res.shared.map((s) => s.vendorName)).toEqual([
      "ABC Car Rentals",
      "Sydney Auto Hire",
    ]);
    expect(res.skippedPrimary).toBe(true);
    expect(res.skippedIneligible).toEqual([SUSPENDED_ORG_ID]);

    // Original lead was NEVER modified and NO duplicate enquiry was created
    expect(dbState.leadsInsertCalled).toBe(false);
    expect(dbState.leadsUpdateCalled).toBe(false);
    expect(dbState.leads.get(LEAD_ID)?.vendor_id).toBe(PRIMARY_ORG_ID);
    expect(dbState.leads.get(LEAD_ID)?.status).toBe("new");

    // Audit trail & notifications recorded; customer NEVER emailed
    expect(dbState.lead_shares).toHaveLength(2);
    expect(dbState.lead_vendor_assignments).toHaveLength(2);
    expect(dbState.notifications).toHaveLength(2);
    expect(dbState.audit_logs).toHaveLength(1);
    expect(dbState.lead_events).toHaveLength(1);
    expect(sendLeadAlertMock).toHaveBeenCalledTimes(2);
    expect(sendCustomerEnquiryConfirmationMock).not.toHaveBeenCalled();

    // Sharing history contains exact vendor names, admin name, timestamps, and status
    const history = await getLeadSharingHistory(LEAD_ID);
    expect(history).toHaveLength(2);
    expect(history.map((h) => h.vendorName)).toContain("ABC Car Rentals");
    expect(history.map((h) => h.vendorName)).toContain("Sydney Auto Hire");
    expect(history[0].sharedByName).toBe("Super Admin");
    expect(history[0].status).toBe("shared");

    // Re-sharing to the exact same vendor is prevented as duplicate
    const dupRes = await shareLeadWithVendorsCore({
      leadId: LEAD_ID,
      recipientOrganizationIds: [VENDOR_B_ID],
      adminUserId: ADMIN_ID,
    });
    expect(dupRes.shared).toHaveLength(0);
    expect(dupRes.skippedDuplicates).toEqual(["ABC Car Rentals"]);
    expect(dbState.lead_shares).toHaveLength(2);
  });

  it("blocks non-admin and unauthenticated callers on /api/admin/leads/[id]/share", async () => {
    const { NextResponse } = await import("next/server");

    // Unauthenticated -> 401
    requireApiAdminMock.mockResolvedValueOnce({
      user: null,
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    });
    const req1 = new NextRequest(`http://localhost/api/admin/leads/${LEAD_ID}/share`, {
      method: "POST",
      body: JSON.stringify({ recipientOrganizationIds: [VENDOR_B_ID] }),
    });
    const res1 = await shareLeadPostRoute(req1, { params: Promise.resolve({ id: LEAD_ID }) });
    expect(res1.status).toBe(401);

    // Non-admin authenticated vendor -> 403
    requireApiAdminMock.mockResolvedValueOnce({
      user: null,
      response: NextResponse.json({ error: "Admin access required" }, { status: 403 }),
    });
    const req2 = new NextRequest(`http://localhost/api/admin/leads/${LEAD_ID}/share`, {
      method: "GET",
    });
    const res2 = await shareLeadGetRoute(req2, { params: Promise.resolve({ id: LEAD_ID }) });
    expect(res2.status).toBe(403);

    // Authorized admin -> 201
    requireApiAdminMock.mockResolvedValueOnce({
      user: { id: ADMIN_ID, email: "admin@hirecar.com.au" },
      response: null,
    });
    const req3 = new NextRequest(`http://localhost/api/admin/leads/${LEAD_ID}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipientOrganizationIds: [VENDOR_B_ID] }),
    });
    const res3 = await shareLeadPostRoute(req3, { params: Promise.resolve({ id: LEAD_ID }) });
    expect(res3.status).toBe(201);
    const json3 = await res3.json();
    expect(json3.ok).toBe(true);
    expect(json3.result.shared).toHaveLength(1);
  });

  it("renders Share Lead action, vendor selection, confirmation step, and Lead Sharing History in AdminLeadsTable", () => {
    const { getByText, getByLabelText } = render(
      <AdminLeadsTable
        data={[
          {
            id: LEAD_ID,
            vendor_id: PRIMARY_ORG_ID,
            customer_name: "Sarah Connor",
            customer_email: "sarah@example.com",
            customer_phone: "0412345678",
            pickup_city: "Saint Marys",
            start_date: "2026-12-15",
            end_date: "2026-12-20",
            message: "Need a hybrid sedan",
            lead_type: "enquiry",
            status: "new",
            vendor_name: "Original Fleet Co",
            vehicle_title: "2023 Toyota Camry Hybrid",
            created_at: "2026-12-11T04:00:00.000Z",
          },
        ]}
        eligibleVendors={[
          {
            id: PRIMARY_ORG_ID,
            name: "Original Fleet Co",
            abn: "51824753556",
            billingEmail: "orig@example.com",
            phone: "0400000001",
            locations: ["Saint Marys, NSW"],
          },
          {
            id: VENDOR_B_ID,
            name: "ABC Car Rentals",
            abn: "53004085616",
            billingEmail: "abc@example.com",
            phone: "0400000002",
            locations: ["Parramatta, NSW"],
          },
        ]}
        initialSharesByLeadId={{
          [LEAD_ID]: [
            {
              id: "share-existing-1",
              leadId: LEAD_ID,
              sourceOrganizationId: PRIMARY_ORG_ID,
              recipientOrganizationId: VENDOR_C_ID,
              vendorName: "Sydney Auto Hire",
              vendorContact: "sydney@example.com · 0400000003",
              sharedByUserId: ADMIN_ID,
              sharedByName: "Super Admin",
              sharedAt: "2026-12-11T04:15:00.000Z",
              status: "shared",
              notes: null,
            },
          ],
        }}
      />,
    );

    // Table shows Shared (1) indicator and Share Lead button
    expect(getByText("Shared (1)")).toBeTruthy();
    const shareBtn = getByText("Share Lead");
    fireEvent.click(shareBtn);

    // Search vendor and select ABC Car Rentals
    const searchInput = getByLabelText("Search eligible vendors");
    fireEvent.change(searchInput, { target: { value: "ABC" } });
    fireEvent.click(getByText("ABC Car Rentals"));

    // Proceed to confirmation view
    fireEvent.click(getByText("Review & Confirm"));
    expect(getByText("Confirm Lead Sharing")).toBeTruthy();
    expect(getByText("Selected Recipient Vendors (1)")).toBeTruthy();
    expect(getByText("Confirm & Share Lead")).toBeTruthy();
  });

  it("supports complete persistent lead sharing, history, duplicate prevention, and vendor isolation on the existing schema (without public.lead_shares)", async () => {
    dbState.simulateMissingLeadSharesTable = true;

    const res = await shareLeadWithVendorsCore({
      leadId: LEAD_ID,
      recipientOrganizationIds: [VENDOR_B_ID, PRIMARY_ORG_ID, SUSPENDED_ORG_ID],
      adminUserId: ADMIN_ID,
      adminEmail: "admin@hirecar.com.au",
      notes: "Shared via existing schema tables",
    });

    expect(res.shared).toHaveLength(1);
    expect(res.shared[0].vendorName).toBe("ABC Car Rentals");
    expect(res.skippedPrimary).toBe(true);
    expect(res.skippedIneligible).toEqual([SUSPENDED_ORG_ID]);

    // Original lead untouched, no duplicate enquiry, no recipient vendor names leaked into lead_events
    expect(dbState.leadsInsertCalled).toBe(false);
    expect(dbState.leadsUpdateCalled).toBe(false);
    expect(dbState.leads.get(LEAD_ID)?.vendor_id).toBe(PRIMARY_ORG_ID);
    expect(dbState.leads.get(LEAD_ID)?.status).toBe("new");
    expect(JSON.stringify(dbState.lead_events)).not.toContain("ABC Car Rentals");
    expect(JSON.stringify(dbState.lead_events)).not.toContain(VENDOR_B_ID);

    // Persisted into lead_vendor_assignments + admin-only audit_logs + vendor notification
    expect(dbState.lead_vendor_assignments).toHaveLength(1);
    expect(dbState.audit_logs).toHaveLength(1);
    expect(dbState.notifications).toHaveLength(1);
    expect(sendLeadAlertMock).toHaveBeenCalledTimes(1);
    expect(sendCustomerEnquiryConfirmationMock).not.toHaveBeenCalled();

    // Sharing history reconstructed accurately from audit_logs + lead_vendor_assignments + organizations + profiles
    const history = await getLeadSharingHistory(LEAD_ID);
    expect(history).toHaveLength(1);
    expect(history[0].vendorName).toBe("ABC Car Rentals");
    expect(history[0].vendorContact).toBe("abc@example.com · 0400000002");
    expect(history[0].sharedByName).toBe("Super Admin");
    expect(history[0].status).toBe("shared");
    expect(history[0].notes).toBe("Shared via existing schema tables");

    // Batch admin overview history matches
    const grouped = await getAllLeadSharingHistory(100);
    expect(grouped[LEAD_ID]).toHaveLength(1);
    expect(grouped[LEAD_ID][0].vendorName).toBe("ABC Car Rentals");

    // Duplicate share prevented by lead_vendor_assignments UNIQUE(lead_id, organization_id)
    const dupRes = await shareLeadWithVendorsCore({
      leadId: LEAD_ID,
      recipientOrganizationIds: [VENDOR_B_ID],
      adminUserId: ADMIN_ID,
    });
    expect(dupRes.shared).toHaveLength(0);
    expect(dupRes.skippedDuplicates).toEqual(["ABC Car Rentals"]);

    // Recipient vendor sees the shared lead; unrelated vendor sees nothing
    const vendorBShares = await getAdminSharedLeadsForOrganizations([VENDOR_B_ID]);
    expect(vendorBShares.has(LEAD_ID)).toBe(true);
    const vendorCShares = await getAdminSharedLeadsForOrganizations([VENDOR_C_ID]);
    expect(vendorCShares.size).toBe(0);
  });
});
