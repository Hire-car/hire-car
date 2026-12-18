import { requireAdmin } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import {
  CANONICAL_VENDOR_IDENTITY_SELECT,
  classifyBillingSource,
  resolveCanonicalVendorIdentity,
  type RawVendorIdentity,
} from "@/lib/admin/vendor-identity";
import {
  getEffectiveSubscriptionStatusLabel,
  isOrganizationListingsVisible,
} from "@/lib/billing/subscription-visibility";
import { AdminBillingTable, type BillingRow } from "./billing-table";

export const metadata = {
  title: "Billing Overview",
};

type RawBillingSubscriptionRow = {
  id: string;
  organization_id?: string | null;
  plan_code: string | null;
  status: string | null;
  payment_source?: string | null;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  billing_interval?: string | null;
  cancel_at_period_end?: boolean | null;
  created_at: string;
  organizations: RawVendorIdentity | RawVendorIdentity[] | null;
};

function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(error.message?.includes("payment_source") || error.message?.includes("does not exist"))
  );
}

const getCachedBillingSubscriptions = safeUnstableCache(
  async (): Promise<RawBillingSubscriptionRow[]> => {
    const supabase = createAdminClient();
    const fullSelect = `
      id, organization_id, plan_code, status, payment_source,
      stripe_customer_id, stripe_subscription_id,
      current_period_start, current_period_end, billing_interval, cancel_at_period_end,
      created_at,
      organizations(${CANONICAL_VENDOR_IDENTITY_SELECT})
    `;
    const legacySelect = `
      id, organization_id, plan_code, status,
      stripe_customer_id, stripe_subscription_id,
      current_period_start, current_period_end,
      created_at,
      organizations(${CANONICAL_VENDOR_IDENTITY_SELECT})
    `;

    const primary = await supabase
      .from("subscriptions")
      .select(fullSelect)
      .order("created_at", { ascending: false })
      .limit(200);

    if (!primary.error) {
      return (primary.data as unknown as RawBillingSubscriptionRow[]) ?? [];
    }

    if (isMissingColumnError(primary.error)) {
      const legacy = await supabase
        .from("subscriptions")
        .select(legacySelect)
        .order("created_at", { ascending: false })
        .limit(200);

      if (legacy.error) {
        throw new Error(`Failed to fetch subscriptions: ${legacy.error.message}`);
      }
      return (legacy.data as unknown as RawBillingSubscriptionRow[]) ?? [];
    }

    throw new Error(`Failed to fetch subscriptions: ${primary.error.message}`);
  },
  ["admin-billing-page-v2"],
  { revalidate: 60, tags: ["admin-billing", "subscriptions", "admin-vendors", "vendors"] },
);

export function mapSubscriptionRowToBillingRow(sub: RawBillingSubscriptionRow): BillingRow {
  const vendor = resolveCanonicalVendorIdentity(sub.organizations);
  const billingSource = classifyBillingSource({
    paymentSource: sub.payment_source,
    stripeSubscriptionId: sub.stripe_subscription_id,
  });
  const effectiveStatus = getEffectiveSubscriptionStatusLabel({
    status: sub.status,
    current_period_end: sub.current_period_end,
  });
  const listingsVisible = isOrganizationListingsVisible(
    {
      status: sub.status,
      payment_source: sub.payment_source,
      stripe_subscription_id: sub.stripe_subscription_id,
      current_period_end: sub.current_period_end,
    },
    vendor.vendorStatus,
  );

  return {
    id: sub.id,
    vendor_id: vendor.vendorId ?? sub.organization_id ?? "",
    vendor_name: vendor.vendorName,
    vendor_status: vendor.vendorStatus,
    plan_code: sub.plan_code ?? "unknown",
    status: effectiveStatus,
    listings_visible: listingsVisible,
    billing_source: billingSource.kind,
    billing_source_label: billingSource.label,
    stripe_subscription_id: sub.stripe_subscription_id ?? null,
    period_start: sub.current_period_start ?? "",
    period_end: sub.current_period_end ?? "",
    created_at: sub.created_at,
  };
}

export default async function AdminBillingPage() {
  await requireAdmin();

  const subscriptions = await getCachedBillingSubscriptions();
  const tableData: BillingRow[] = subscriptions.map(mapSubscriptionRowToBillingRow);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-foreground">Billing</h1>
        <p className="mt-2 text-muted-foreground">
          Monitor plan limits, subscription status, failed payment states, and webhook reconciliation.
        </p>
      </section>

      <AdminBillingTable data={tableData} />
    </div>
  );
}
