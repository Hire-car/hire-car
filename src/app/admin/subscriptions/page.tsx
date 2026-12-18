import { requireOwnerOrSuperAdmin } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import { resolveCanonicalVendorIdentity } from "@/lib/admin/vendor-identity";
import { isAssignableAdminPlanCode } from "@/lib/validation/admin-panel";
import {
  CreateVendorBranchModal,
  type PlanOption,
} from "./create-vendor-branch-modal";
import {
  AdminSubscriptionsClient,
  type SubscriptionVendorRow,
} from "./subscriptions-client";

export const metadata = {
  title: "Subscriptions",
};

export const dynamic = "force-dynamic";

type RawBranch = {
  id: string;
  name: string;
  city?: string | null;
  state?: string | null;
  status?: string | null;
};

type RawSub = {
  plan_code?: string | null;
  status?: string | null;
  current_period_end?: string | null;
};

type RawVendor = {
  id: string;
  name: string;
  abn: string;
  billing_email?: string | null;
  status: string;
  branches?: RawBranch | RawBranch[] | null;
  subscriptions?: RawSub | RawSub[] | null;
};

function toArray<T>(value: T | T[] | null | undefined): T[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return [value];
  return [];
}

async function safeQuery<T, F>(
  runner: () => PromiseLike<T>,
  fallback: F,
): Promise<T | F> {
  try {
    const res = await runner();
    return res ?? fallback;
  } catch {
    return fallback;
  }
}

const getCachedSubscriptionsPageData = safeUnstableCache(
  async () => {
    const supabase = createAdminClient();

    const [vendorsRes, plansRes, branchSubsRes] = await Promise.all([
      safeQuery(
        () =>
          supabase
            .from("organizations")
            .select(
              `
              id, name, abn, billing_email, status, created_at,
              branches(id, name, city, state, status),
              subscriptions(plan_code, status, current_period_end)
            `,
            )
            .order("created_at", { ascending: false })
            .limit(200),
        { data: null as RawVendor[] | null, error: { message: "vendors unavailable" } },
      ),
      safeQuery(
        () =>
          supabase
            .from("plans")
            .select("code, name, vehicle_limit, contact_sales")
            .order("vehicle_limit", { ascending: true, nullsFirst: false }),
        {
          data: null as Array<{
            code: string;
            name: string;
            vehicle_limit?: number | null;
            contact_sales?: boolean | null;
          }> | null,
          error: { message: "plans query failed" } as { message: string } | null,
        },
      ),
      safeQuery(
        () =>
          supabase
            .from("branch_subscriptions")
            .select("branch_id, plan_code, status")
            .eq("status", "active"),
        {
          data: null as Array<{ branch_id: string; plan_code: string; status: string }> | null,
          error: null,
        },
      ),
    ]);

    let rawPlans = plansRes.data ?? [];
    if (plansRes.error || rawPlans.length === 0) {
      const legacyPlansRes = await safeQuery(
        () =>
          supabase
            .from("plans")
            .select("code, name, vehicle_limit")
            .order("vehicle_limit", { ascending: true, nullsFirst: false }),
        {
          data: [] as Array<{ code: string; name: string; vehicle_limit?: number | null }>,
          error: null,
        },
      );
      if (legacyPlansRes.data && legacyPlansRes.data.length > 0) {
        rawPlans = legacyPlansRes.data;
      }
    }

    let rawVendors = (vendorsRes.data as unknown as RawVendor[]) ?? [];
    if (vendorsRes.error) {
      const fallbackVendors = await safeQuery(
        () =>
          supabase
            .from("organizations")
            .select(
              `
              id, name, abn, billing_email, status, created_at,
              branches(id, name, city, state, status),
              subscriptions(plan_code, status)
            `,
            )
            .order("created_at", { ascending: false })
            .limit(200),
        { data: null as RawVendor[] | null, error: { message: "fallback failed" } },
      );
      if (!fallbackVendors.error && fallbackVendors.data) {
        rawVendors = fallbackVendors.data as unknown as RawVendor[];
      } else {
        const bareVendors = await safeQuery(
          () =>
            supabase
              .from("organizations")
              .select("id, name, abn, billing_email, status, created_at, branches(id, name, city, state, status)")
              .order("created_at", { ascending: false })
              .limit(200),
          { data: [] as RawVendor[], error: null },
        );
        rawVendors = (bareVendors.data as unknown as RawVendor[]) ?? [];
      }
    }

    return {
      rawVendors,
      plans: rawPlans,
      branchSubs: !branchSubsRes.error ? (branchSubsRes.data ?? []) : [],
    };
  },
  ["admin-subscriptions-page-v2"],
  { revalidate: 60, tags: ["admin-subscriptions", "subscriptions", "branches", "admin-vendors", "vendors"] },
);

export default async function AdminSubscriptionsPage() {
  await requireOwnerOrSuperAdmin("/admin?error=owner_only");

  const { rawVendors, plans: rawPlans, branchSubs } = await getCachedSubscriptionsPageData();

  // Exclude legacy ghost / contact-sales plans (Business, Enterprise) dynamically from public.plans
  const plans: PlanOption[] = rawPlans
    .filter((p) =>
      isAssignableAdminPlanCode(
        p.code,
        (p as { contact_sales?: boolean | null }).contact_sales,
      ),
    )
    .map((p) => ({
      code: p.code,
      name: p.name,
      vehicleLimit: p.vehicle_limit ?? null,
    }));

  const branchPlanMap = new Map<string, string>();
  for (const bs of branchSubs) {
    branchPlanMap.set(bs.branch_id, bs.plan_code);
  }

  const vendors: SubscriptionVendorRow[] = rawVendors.map((vendor) => {
    const branches = toArray(vendor.branches);
    const orgSubs = toArray(vendor.subscriptions);
    const primaryOrgSub =
      orgSubs.find((s) => s.status === "active") ?? orgSubs[0] ?? null;
    const activeOrgPlan = primaryOrgSub?.plan_code ?? null;
    const orgPeriodEnd = primaryOrgSub?.current_period_end ?? null;

    const identity = resolveCanonicalVendorIdentity(vendor);

    return {
      id: vendor.id,
      name: identity.vendorName,
      abn: vendor.abn ?? "",
      billing_email: vendor.billing_email ?? "",
      status: identity.vendorStatus === "unknown" ? vendor.status : identity.vendorStatus,
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        city: b.city ?? "",
        state: b.state ?? "",
        status: b.status ?? "pending",
        planCode: branchPlanMap.get(b.id) ?? activeOrgPlan,
        currentPeriodEnd: orgPeriodEnd,
      })),
    };
  });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Subscriptions</h1>
          <p className="mt-2 text-muted-foreground">
            Create approved vendor organizations with their first branch, and assign or change branch subscription plans from active catalog tiers.
          </p>
        </div>
        <CreateVendorBranchModal plans={plans} />
      </section>

      <AdminSubscriptionsClient vendors={vendors} plans={plans} />
    </div>
  );
}
