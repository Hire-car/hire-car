"use server";

import { revalidatePath } from "next/cache";
import { safeRevalidateTag } from "@/lib/cache/safe-cache";
import { requireAdminRole, requireOwnerOrSuperAdmin } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { invalidateVendorMetrics } from "@/lib/data/vendor";
import { syncOrganizationVehiclesPublicVisibility } from "@/lib/billing/sync-vehicle-visibility";
import { invalidatePseoForVehicle } from "@/lib/seo/vehicle-invalidation";
import {
  deleteVehicleDocument,
  processSearchIndexJobs,
} from "@/lib/search/typesense";
import { promoteVehicleImagesToPublicBucket } from "@/lib/storage/vehicle-images";
import {
  assignBranchPlanSchema,
  createVendorAndBranchSchema,
  isAssignableAdminPlanCode,
  updateBranchStatusSchema,
  updateVehicleStatusSchema,
  softDeleteVehicleSchema,
  type AdminActionResponse,
  type BranchLifecycleStatus,
  type CreateVendorBranchInput,
  type CreateVendorOrgInput,
  type VehicleLifecycleStatus,
} from "@/lib/validation/admin-panel";

function normalizePlanEndDateToIso(endDate?: string | null): string | null {
  if (!endDate) return null;
  const trimmed = endDate.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function getDateKey(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function formatPlanExpirySummary(isoDate: string | null): string {
  if (!isoDate) return "Active indefinitely";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return "Active indefinitely";
  return `Will expire on ${parsed.toLocaleDateString("en-AU", { timeZone: "UTC" })}`;
}

type AdminActionType =
  | "status_change"
  | "delete"
  | "plan_assign"
  | "vendor_branch_create";
type AdminTargetType = "branch" | "vehicle" | "organization";

function slugifyAdminValue(value: string): string {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "item";
}

function isMissingColumnOrTableError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    error.code === "42703" ||
    error.code === "PGRST204" ||
    error.code === "22P02" ||
    error.code === "42883" ||
    Boolean(
      error.message?.includes("does not exist") ||
        error.message?.includes("invalid input value for enum") ||
        error.message?.includes("Could not find the"),
    )
  );
}

async function authorizeAdminAction(): Promise<
  { user: { id: string; email?: string } } | { errorResponse: AdminActionResponse }
> {
  try {
    const user = await requireAdminRole(["super_admin", "owner", "admin", "moderator"]);
    if (!user?.id) {
      return {
        errorResponse: {
          success: false,
          message: "Unauthorized: Admin access required.",
        },
      };
    }
    return { user };
  } catch {
    return {
      errorResponse: {
        success: false,
        message: "Unauthorized: Admin access required.",
      },
    };
  }
}

async function authorizeOwnerAction(): Promise<
  { user: { id: string; email?: string } } | { errorResponse: AdminActionResponse }
> {
  try {
    const user = await requireOwnerOrSuperAdmin();
    if (!user?.id) {
      return {
        errorResponse: {
          success: false,
          message: "Unauthorized: Owner or Super Admin access required.",
        },
      };
    }
    return { user };
  } catch {
    return {
      errorResponse: {
        success: false,
        message: "Unauthorized: Owner or Super Admin access required.",
      },
    };
  }
}

/**
 * Persists structured audit log in `public.admin_action_logs` and falls back to
 * `public.audit_logs` if the additive table is not yet present in the database.
 */
async function recordAdminActionLog(params: {
  adminUserId: string;
  targetType: AdminTargetType;
  targetId: string;
  action: AdminActionType;
  previousState: Record<string, unknown>;
  newState: Record<string, unknown>;
}) {
  const supabase = createAdminClient();
  const { error } = await supabase.from("admin_action_logs").insert({
    admin_user_id: params.adminUserId,
    target_type: params.targetType,
    target_id: params.targetId,
    action: params.action,
    previous_state: params.previousState,
    new_state: params.newState,
  });

  if (error && isMissingColumnOrTableError(error)) {
    await supabase.from("audit_logs").insert({
      actor_user_id: params.adminUserId,
      action: `admin_${params.targetType}_${params.action}`,
      resource_type: params.targetType,
      resource_id: params.targetId,
      metadata: {
        previous_state: params.previousState,
        new_state: params.newState,
      },
    });
  } else if (error) {
    console.error("[Admin Action Log] Failed to write admin_action_logs:", error.message);
  }
}

type ExistingOrgSubRow = {
  id?: string | null;
  plan_code?: string | null;
  status?: string | null;
  payment_source?: string | null;
  stripe_subscription_id?: string | null;
  current_period_end?: string | null;
};

function isStripeManagedOrgRow(row: ExistingOrgSubRow | null | undefined): boolean {
  if (!row) return false;
  return Boolean(
    row.stripe_subscription_id &&
      row.payment_source !== "manual_offline",
  );
}

async function fetchExistingOrgSub(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
): Promise<{ row: ExistingOrgSubRow | null; error: { code?: string | null; message?: string | null } | null }> {
  const withPaymentSource = await supabase
    .from("subscriptions")
    .select("id, plan_code, status, payment_source, stripe_subscription_id, current_period_end")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!withPaymentSource.error) {
    return { row: (withPaymentSource.data as ExistingOrgSubRow | null) ?? null, error: null };
  }

  if (isMissingColumnOrTableError(withPaymentSource.error)) {
    const legacy = await supabase
      .from("subscriptions")
      .select("id, plan_code, status, stripe_subscription_id, current_period_end")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!legacy.error) {
      return { row: (legacy.data as ExistingOrgSubRow | null) ?? null, error: null };
    }
    const minimal = await supabase
      .from("subscriptions")
      .select("id, plan_code, status")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return {
      row: (minimal.data as ExistingOrgSubRow | null) ?? null,
      error: minimal.error,
    };
  }

  return { row: null, error: withPaymentSource.error };
}

async function mirrorOrgSubscription(
  supabase: ReturnType<typeof createAdminClient>,
  params: {
    organizationId: string;
    planCode: string;
    existingOrgSub: ExistingOrgSubRow | null;
    currentPeriodEnd: string | null;
    now: string;
  },
): Promise<{ errorMessage: string | null }> {
  const subTable = supabase.from("subscriptions") as unknown as {
    upsert?: (row: Record<string, unknown>, opts?: { onConflict?: string }) => Promise<{ error: { code?: string | null; message?: string | null } | null }>;
    update?: (patch: Record<string, unknown>) => { eq: (col: string, val: string) => Promise<{ error: { code?: string | null; message?: string | null } | null }> };
    insert?: (row: Record<string, unknown>) => Promise<{ error: { code?: string | null; message?: string | null } | null }>;
  };

  const payload = {
    organization_id: params.organizationId,
    plan_code: params.planCode,
    status: "active",
    payment_source: "manual_offline",
    current_period_start: params.now,
    current_period_end: params.currentPeriodEnd,
    cancel_at_period_end: false,
    canceled_at: null,
    updated_at: params.now,
  };
  const legacyPayload = {
    organization_id: params.organizationId,
    plan_code: params.planCode,
    status: "active",
    current_period_end: params.currentPeriodEnd,
    updated_at: params.now,
  };

  if (typeof subTable.upsert === "function") {
    let { error } = await subTable.upsert(
      { ...payload, created_at: params.now },
      { onConflict: "organization_id" },
    );
    if (error && isMissingColumnOrTableError(error)) {
      const retry = await subTable.upsert(
        { ...legacyPayload, created_at: params.now },
        { onConflict: "organization_id" },
      );
      error = retry.error;
    }
    return { errorMessage: error?.message ?? null };
  }

  if (params.existingOrgSub?.id && typeof subTable.update === "function") {
    let { error } = await subTable
      .update({
        plan_code: params.planCode,
        status: "active",
        payment_source: "manual_offline",
        current_period_start: params.now,
        current_period_end: params.currentPeriodEnd,
        cancel_at_period_end: false,
        canceled_at: null,
        updated_at: params.now,
      })
      .eq("id", params.existingOrgSub.id);
    if (error && isMissingColumnOrTableError(error)) {
      const retry = await subTable
        .update({
          plan_code: params.planCode,
          status: "active",
          current_period_end: params.currentPeriodEnd,
          updated_at: params.now,
        })
        .eq("id", params.existingOrgSub.id);
      error = retry.error;
    }
    return { errorMessage: error?.message ?? null };
  }

  if (typeof subTable.insert === "function") {
    let { error } = await subTable.insert(payload);
    if (error && isMissingColumnOrTableError(error)) {
      const retry = await subTable.insert({
        organization_id: params.organizationId,
        plan_code: params.planCode,
        status: "active",
        current_period_end: params.currentPeriodEnd,
      });
      error = retry.error;
    }
    return { errorMessage: error?.message ?? null };
  }

  return { errorMessage: null };
}

async function syncOrgSubscriptionPeriodEnd(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
  currentPeriodEnd: string | null,
  now: string,
): Promise<void> {
  try {
    const subTable = supabase.from("subscriptions") as unknown as {
      update?: (patch: Record<string, unknown>) => {
        eq: (col: string, val: string) => Promise<{ error: { code?: string | null; message?: string | null } | null }>;
      };
    };
    if (typeof subTable.update === "function") {
      await subTable
        .update({
          current_period_start: now,
          current_period_end: currentPeriodEnd,
          status: "active",
          cancel_at_period_end: false,
          canceled_at: null,
          updated_at: now,
        })
        .eq("organization_id", organizationId);
    }
  } catch {
    // Non-fatal in minimal test mocks without update()
  }
}

async function restoreOrgVehiclesVisibilityIfColumnExists(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
  now: string,
): Promise<void> {
  try {
    const vehiclesTable = supabase.from("vehicles") as unknown as {
      update?: (patch: Record<string, unknown>) => {
        eq: (col: string, val: string) => Promise<{ error: unknown }>;
      };
    };
    if (typeof vehiclesTable.update === "function") {
      await vehiclesTable
        .update({ is_public: true, updated_at: now })
        .eq("organization_id", organizationId);
    }
  } catch {
    // Non-fatal if is_public column or update mock is absent
  }
}

function revalidatePlanPaths(organizationId: string) {
  revalidatePath("/admin/subscriptions");
  revalidatePath("/admin/vendors");
  revalidatePath("/admin/branches");
  revalidatePath("/admin/billing");
  revalidatePath("/admin");
  revalidatePath("/vendor/billing");
  revalidatePath("/vendor/vehicles");
  revalidatePath("/vendor/dashboard");
  revalidatePath("/vendor/branches");
  revalidatePath("/search");
  revalidatePath("/");
  safeRevalidateTag("admin-subscriptions");
  safeRevalidateTag("admin-billing");
  safeRevalidateTag("admin-vendors");
  safeRevalidateTag("admin-branches");
  safeRevalidateTag("subscriptions");
  safeRevalidateTag("branches");
  safeRevalidateTag("vehicles");
  safeRevalidateTag("public");
  safeRevalidateTag("featured");
  safeRevalidateTag("vendors");
  try {
    invalidateVendorMetrics(organizationId);
  } catch {
    // Non-fatal in isolated test environments without Next cache store
  }
}

/**
 * Dynamically assigns a subscription plan from `public.plans` to a vendor branch.
 * Dual-writes to both `public.branch_subscriptions` and `public.subscriptions`
 * (preserving Stripe-managed org rows when present), supports optional `endDate`
 * (null/blank = active indefinitely; YYYY-MM-DD = auto-expires on that date),
 * logs to `admin_action_logs`, and invalidates vendor/public caches.
 */
export async function assignBranchPlanAction(
  branchId: string,
  planCode: string,
  endDate?: string | null,
): Promise<
  AdminActionResponse<{
    branchId: string;
    planCode: string;
    currentPeriodEnd?: string | null;
    idempotent?: boolean;
  }>
> {
  const auth = await authorizeOwnerAction();
  if ("errorResponse" in auth) return auth.errorResponse as AdminActionResponse<{
    branchId: string;
    planCode: string;
    currentPeriodEnd?: string | null;
    idempotent?: boolean;
  }>;

  const parsed = assignBranchPlanSchema.safeParse({ branchId, planCode, endDate });
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid branch, plan, or expiry date input.",
    };
  }

  const supabase = createAdminClient();
  const { branchId: validBranchId, planCode: validPlanCode, endDate: validEndDate } = parsed.data;
  const normalizedEndDate = normalizePlanEndDateToIso(validEndDate);
  const expirySummary = formatPlanExpirySummary(normalizedEndDate);

  // 1. Validate plan dynamically against public.plans and block legacy ghost/contact-sales plans
  let planRes = await supabase
    .from("plans")
    .select("code, name, vehicle_limit, contact_sales")
    .eq("code", validPlanCode)
    .maybeSingle();

  if (planRes.error && isMissingColumnOrTableError(planRes.error)) {
    planRes = (await supabase
      .from("plans")
      .select("code, name, vehicle_limit")
      .eq("code", validPlanCode)
      .maybeSingle()) as typeof planRes;
  }

  const plan = planRes.data as {
    code: string;
    name: string;
    vehicle_limit?: number | null;
    contact_sales?: boolean | null;
  } | null;

  if (planRes.error || !plan) {
    return {
      success: false,
      message: `Plan "${validPlanCode}" does not exist in public.plans.`,
    };
  }

  if (!isAssignableAdminPlanCode(plan.code, plan.contact_sales)) {
    return {
      success: false,
      message: `Plan "${plan.name}" is not available for manual assignment.`,
    };
  }

  // 2. Validate branch exists and is not soft-deleted
  const { data: branch, error: branchErr } = await supabase
    .from("branches")
    .select("id, organization_id, name, status")
    .eq("id", validBranchId)
    .maybeSingle();

  if (branchErr || !branch) {
    return {
      success: false,
      message: "Branch not found.",
    };
  }

  if (branch.status === "deleted" || branch.status === "archived") {
    return {
      success: false,
      message: "Cannot assign a plan to a deleted branch.",
    };
  }

  // 3. Check existing branch_subscriptions + org subscriptions for idempotency & Stripe preservation
  const [{ data: existingBranchSub, error: existingSubErr }, { row: existingOrgSub }] =
    await Promise.all([
      supabase
        .from("branch_subscriptions")
        .select("id, plan_code, status")
        .eq("branch_id", validBranchId)
        .maybeSingle(),
      fetchExistingOrgSub(supabase, branch.organization_id),
    ]);

  const useOrgSubscriptionsFallback = isMissingColumnOrTableError(existingSubErr);
  const stripeManagedOrg = isStripeManagedOrgRow(existingOrgSub);

  const existingPeriodDateKey = getDateKey(existingOrgSub?.current_period_end);
  const targetPeriodDateKey = getDateKey(normalizedEndDate);
  const periodMatchesOrPreserved =
    stripeManagedOrg || existingPeriodDateKey === targetPeriodDateKey;

  const branchMatches =
    existingBranchSub?.plan_code === plan.code &&
    existingBranchSub?.status === "active";
  const orgMatchesOrPreserved =
    stripeManagedOrg ||
    (existingOrgSub?.plan_code === plan.code &&
      existingOrgSub?.status === "active");

  if (
    !useOrgSubscriptionsFallback &&
    branchMatches &&
    orgMatchesOrPreserved &&
    periodMatchesOrPreserved
  ) {
    return {
      success: true,
      message: `${branch.name} is already assigned to the ${plan.name} plan (${expirySummary}).`,
      data: {
        branchId: validBranchId,
        planCode: plan.code,
        currentPeriodEnd: normalizedEndDate,
        idempotent: true,
      },
    };
  }

  if (
    useOrgSubscriptionsFallback &&
    !stripeManagedOrg &&
    existingOrgSub?.plan_code === plan.code &&
    existingOrgSub?.status === "active" &&
    periodMatchesOrPreserved
  ) {
    return {
      success: true,
      message: `${branch.name} is already assigned to the ${plan.name} plan (${expirySummary}).`,
      data: {
        branchId: validBranchId,
        planCode: plan.code,
        currentPeriodEnd: normalizedEndDate,
        idempotent: true,
      },
    };
  }

  const now = new Date().toISOString();

  // 4. Primary atomic path: DB RPC public.admin_assign_branch_plan + period_end sync
  if (!useOrgSubscriptionsFallback && typeof supabase.rpc === "function") {
    const rpcResult = await supabase.rpc("admin_assign_branch_plan", {
      p_admin_user_id: auth.user.id,
      p_branch_id: validBranchId,
      p_plan_code: plan.code,
    });

    if (!rpcResult.error && rpcResult.data) {
      if (!stripeManagedOrg) {
        await syncOrgSubscriptionPeriodEnd(supabase, branch.organization_id, normalizedEndDate, now);
        await syncOrganizationVehiclesPublicVisibility(supabase, branch.organization_id, true);
      }
      revalidatePlanPaths(branch.organization_id);
      return {
        success: true,
        message: `Plan assigned. ${expirySummary}.`,
        data: {
          branchId: validBranchId,
          planCode: plan.code,
          currentPeriodEnd: normalizedEndDate,
        },
      };
    }

    if (rpcResult.error && !isMissingColumnOrTableError(rpcResult.error)) {
      return {
        success: false,
        message: `Failed to assign plan: ${rpcResult.error.message}`,
      };
    }
  }

  // 5. Fallback path when RPC is unavailable: sequential dual-write + dual audit logs
  if (!useOrgSubscriptionsFallback) {
    let { error: upsertErr } = await supabase
      .from("branch_subscriptions")
      .upsert(
        {
          branch_id: validBranchId,
          organization_id: branch.organization_id,
          plan_code: plan.code,
          status: "active",
          payment_source: "manual_offline",
          assigned_by_admin_id: auth.user.id,
          updated_at: now,
        },
        { onConflict: "branch_id" },
      );

    if (upsertErr && isMissingColumnOrTableError(upsertErr)) {
      const retry = await supabase
        .from("branch_subscriptions")
        .upsert(
          {
            branch_id: validBranchId,
            organization_id: branch.organization_id,
            plan_code: plan.code,
            status: "active",
            assigned_by_admin_id: auth.user.id,
            updated_at: now,
          },
          { onConflict: "branch_id" },
        );
      upsertErr = retry.error;
    }

    if (upsertErr) {
      return {
        success: false,
        message: `Failed to assign plan: ${upsertErr.message}`,
      };
    }

    if (!stripeManagedOrg) {
      const mirrorRes = await mirrorOrgSubscription(supabase, {
        organizationId: branch.organization_id,
        planCode: plan.code,
        existingOrgSub,
        currentPeriodEnd: normalizedEndDate,
        now,
      });
      if (mirrorRes.errorMessage) {
        return {
          success: false,
          message: `Failed to mirror organization plan: ${mirrorRes.errorMessage}`,
        };
      }
      await restoreOrgVehiclesVisibilityIfColumnExists(supabase, branch.organization_id, now);
    }

    await recordAdminActionLog({
      adminUserId: auth.user.id,
      targetType: "branch",
      targetId: validBranchId,
      action: "plan_assign",
      previousState: {
        plan_code: existingBranchSub?.plan_code ?? null,
        status: existingBranchSub?.status ?? null,
      },
      newState: {
        plan_code: plan.code,
        plan_name: plan.name,
        status: "active",
        payment_source: "manual_offline",
        current_period_end: normalizedEndDate,
        branch_name: branch.name,
      },
    });

    await recordAdminActionLog({
      adminUserId: auth.user.id,
      targetType: "organization",
      targetId: branch.organization_id,
      action: "plan_assign",
      previousState: {
        plan_code: existingOrgSub?.plan_code ?? null,
        status: existingOrgSub?.status ?? null,
        payment_source: existingOrgSub?.payment_source ?? null,
        current_period_end: existingOrgSub?.current_period_end ?? null,
      },
      newState: {
        plan_code: stripeManagedOrg ? (existingOrgSub?.plan_code ?? null) : plan.code,
        plan_name: plan.name,
        status: stripeManagedOrg ? (existingOrgSub?.status ?? null) : "active",
        current_period_end: stripeManagedOrg
          ? (existingOrgSub?.current_period_end ?? null)
          : normalizedEndDate,
        mirrored: !stripeManagedOrg,
        stripe_preserved: stripeManagedOrg,
        branch_id: validBranchId,
      },
    });
  } else {
    // Legacy fallback when branch_subscriptions table does not exist yet
    if (!stripeManagedOrg) {
      const mirrorRes = await mirrorOrgSubscription(supabase, {
        organizationId: branch.organization_id,
        planCode: plan.code,
        existingOrgSub,
        currentPeriodEnd: normalizedEndDate,
        now,
      });
      if (mirrorRes.errorMessage) {
        return {
          success: false,
          message: `Failed to assign plan: ${mirrorRes.errorMessage}`,
        };
      }
      await restoreOrgVehiclesVisibilityIfColumnExists(supabase, branch.organization_id, now);
    }

    await recordAdminActionLog({
      adminUserId: auth.user.id,
      targetType: "branch",
      targetId: validBranchId,
      action: "plan_assign",
      previousState: { plan_code: existingOrgSub?.plan_code ?? null, status: existingOrgSub?.status ?? null },
      newState: {
        plan_code: plan.code,
        plan_name: plan.name,
        status: "active",
        current_period_end: normalizedEndDate,
        organization_id: branch.organization_id,
      },
    });

    await recordAdminActionLog({
      adminUserId: auth.user.id,
      targetType: "organization",
      targetId: branch.organization_id,
      action: "plan_assign",
      previousState: { plan_code: existingOrgSub?.plan_code ?? null, status: existingOrgSub?.status ?? null },
      newState: {
        plan_code: stripeManagedOrg ? (existingOrgSub?.plan_code ?? null) : plan.code,
        plan_name: plan.name,
        status: stripeManagedOrg ? (existingOrgSub?.status ?? null) : "active",
        current_period_end: stripeManagedOrg
          ? (existingOrgSub?.current_period_end ?? null)
          : normalizedEndDate,
        mirrored: !stripeManagedOrg,
        stripe_preserved: stripeManagedOrg,
        branch_id: validBranchId,
      },
    });
  }

  if (!stripeManagedOrg) {
    await syncOrganizationVehiclesPublicVisibility(supabase, branch.organization_id, true);
  }
  revalidatePlanPaths(branch.organization_id);

  return {
    success: true,
    message: `Plan assigned. ${expirySummary}.`,
    data: {
      branchId: validBranchId,
      planCode: plan.code,
      currentPeriodEnd: normalizedEndDate,
    },
  };
}

/**
 * Updates branch lifecycle status (`pending`, `approved`, `suspended`, `rejected`, `deleted`).
 * Enforces warning guard before soft-deleting branches with active vehicles or active subscriptions.
 */
export async function updateBranchStatusAction(
  branchId: string,
  newStatus: BranchLifecycleStatus,
  options?: { force?: boolean },
): Promise<
  AdminActionResponse<{
    branchId: string;
    status: string;
    idempotent?: boolean;
    activeVehicleCount?: number;
    hasActiveSubscription?: boolean;
  }>
> {
  const auth = await authorizeAdminAction();
  if ("errorResponse" in auth) return auth.errorResponse as AdminActionResponse<{
    branchId: string;
    status: string;
  }>;

  const parsed = updateBranchStatusSchema.safeParse({
    branchId,
    newStatus,
    force: options?.force ?? false,
  });
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid branch status input.",
    };
  }

  const supabase = createAdminClient();
  const { branchId: validBranchId, newStatus: targetStatus, force } = parsed.data;

  const { data: branch, error: branchErr } = await supabase
    .from("branches")
    .select("id, organization_id, name, status")
    .eq("id", validBranchId)
    .maybeSingle();

  if (branchErr || !branch) {
    return { success: false, message: "Branch not found." };
  }

  const isAlreadyDeleted = branch.status === "deleted" || branch.status === "archived";
  if (
    (targetStatus === "deleted" && isAlreadyDeleted) ||
    (targetStatus !== "deleted" && branch.status === targetStatus)
  ) {
    return {
      success: true,
      message: `${branch.name} is already ${targetStatus}.`,
      data: { branchId: validBranchId, status: targetStatus, idempotent: true },
    };
  }

  // Guard: Warn before deleting a branch with active vehicles or an active subscription
  if (targetStatus === "deleted" && !force) {
    const [activeVehiclesRes, branchSubRes, orgSubRes] = await Promise.all([
      supabase
        .from("vehicles")
        .select("id", { count: "exact", head: true })
        .eq("branch_id", validBranchId)
        .in("status", ["approved", "pending"]),
      supabase
        .from("branch_subscriptions")
        .select("id")
        .eq("branch_id", validBranchId)
        .eq("status", "active")
        .maybeSingle(),
      supabase
        .from("subscriptions")
        .select("id")
        .eq("organization_id", branch.organization_id)
        .eq("status", "active")
        .maybeSingle(),
    ]);

    const activeVehicleCount = activeVehiclesRes.count ?? 0;
    const hasActiveBranchSub = Boolean(!branchSubRes.error && branchSubRes.data);
    const hasActiveOrgSub = Boolean(!orgSubRes.error && orgSubRes.data);
    const hasActiveSubscription = hasActiveBranchSub || hasActiveOrgSub;

    if (activeVehicleCount > 0 || hasActiveSubscription) {
      const warning =
        "This branch has active vehicles/subscriptions. Please suspend or transfer them first.";
      return {
        success: false,
        requiresConfirmation: true,
        warning,
        message: warning,
        data: {
          branchId: validBranchId,
          status: branch.status,
          activeVehicleCount,
          hasActiveSubscription,
        },
      };
    }
  }

  const now = new Date().toISOString();
  let effectiveStatus: string = targetStatus;

  if (targetStatus === "deleted") {
    // Soft delete ONLY — never hard-delete branches to preserve historical leads/bookings FKs
    const { error: softDelErr } = await supabase
      .from("branches")
      .update({
        status: "deleted",
        is_deleted: true,
        deleted_at: now,
        updated_at: now,
      })
      .eq("id", validBranchId);

    if (softDelErr) {
      if (isMissingColumnOrTableError(softDelErr)) {
        const { error: archiveErr } = await supabase
          .from("branches")
          .update({ status: "archived", updated_at: now })
          .eq("id", validBranchId);
        if (archiveErr) {
          return {
            success: false,
            message: `Failed to delete branch: ${archiveErr.message}`,
          };
        }
        effectiveStatus = "archived";
      } else {
        return {
          success: false,
          message: `Failed to delete branch: ${softDelErr.message}`,
        };
      }
    }
  } else {
    const { error: statusErr } = await supabase
      .from("branches")
      .update({
        status: targetStatus,
        is_deleted: false,
        deleted_at: null,
        updated_at: now,
      })
      .eq("id", validBranchId);

    if (statusErr) {
      if (isMissingColumnOrTableError(statusErr)) {
        const { error: legacyErr } = await supabase
          .from("branches")
          .update({ status: targetStatus, updated_at: now })
          .eq("id", validBranchId);
        if (legacyErr) {
          return {
            success: false,
            message: `Failed to update branch status: ${legacyErr.message}`,
          };
        }
      } else {
        return {
          success: false,
          message: `Failed to update branch status: ${statusErr.message}`,
        };
      }
    }
  }

  // Sync search index for vehicles belonging to this branch
  const { data: branchVehicles } = await supabase
    .from("vehicles")
    .select("id")
    .eq("branch_id", validBranchId);

  if (branchVehicles && branchVehicles.length > 0) {
    const operation = targetStatus === "approved" ? "upsert" : "delete";
    if (operation === "delete") {
      await Promise.all(
        branchVehicles.map((v) => deleteVehicleDocument(v.id).catch(() => {})),
      );
    }
    await supabase
      .from("search_index_jobs")
      .insert(
        branchVehicles.map((v) => ({
          vehicle_id: v.id,
          operation,
          status: "pending",
        })),
      )
      .then(async () => {
        await processSearchIndexJobs().catch(() => {});
      });
  }

  await recordAdminActionLog({
    adminUserId: auth.user.id,
    targetType: "branch",
    targetId: validBranchId,
    action: targetStatus === "deleted" ? "delete" : "status_change",
    previousState: { status: branch.status, name: branch.name },
    newState: { status: effectiveStatus, is_deleted: targetStatus === "deleted" },
  });

  revalidatePath("/admin/subscriptions");
  revalidatePath("/admin/vendors");
  revalidatePath("/admin/branches");
  revalidatePath("/admin/listings");
  revalidatePath("/admin");
  revalidatePath("/search");
  revalidatePath("/");
  revalidatePath("/vendors");
  revalidatePath("/vendors/[slug]", "page");
  safeRevalidateTag("admin-branches");
  safeRevalidateTag("branches");
  safeRevalidateTag("admin-vendors");
  safeRevalidateTag("vendors");
  safeRevalidateTag("admin-listings");
  safeRevalidateTag("admin-subscriptions");
  safeRevalidateTag("vehicles");
  safeRevalidateTag("public");
  safeRevalidateTag("featured");
  safeRevalidateTag("vendor-context");

  const verbMap: Record<BranchLifecycleStatus, string> = {
    approved: "approved",
    pending: "moved to pending",
    suspended: "suspended",
    rejected: "rejected",
    deleted: "deleted",
  };

  return {
    success: true,
    message: `Branch "${branch.name}" ${verbMap[targetStatus]} successfully.`,
    data: { branchId: validBranchId, status: effectiveStatus },
  };
}

/**
 * Soft-deletes a vehicle listing without breaking historical lead/booking foreign keys.
 */
export async function softDeleteVehicleAction(
  vehicleId: string,
): Promise<AdminActionResponse<{ vehicleId: string; status: string; idempotent?: boolean }>> {
  const auth = await authorizeAdminAction();
  if ("errorResponse" in auth) return auth.errorResponse as AdminActionResponse<{
    vehicleId: string;
    status: string;
  }>;

  const parsed = softDeleteVehicleSchema.safeParse({ vehicleId });
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid vehicle ID.",
    };
  }

  const supabase = createAdminClient();
  const { vehicleId: validVehicleId } = parsed.data;

  const { data: vehicle, error: vehicleErr } = await supabase
    .from("vehicles")
    .select("id, title, status, organization_id, branch_id")
    .eq("id", validVehicleId)
    .maybeSingle();

  if (vehicleErr || !vehicle) {
    return { success: false, message: "Vehicle not found." };
  }

  if (vehicle.status === "deleted" || vehicle.status === "archived") {
    return {
      success: true,
      message: `Vehicle "${vehicle.title}" is already deleted.`,
      data: { vehicleId: validVehicleId, status: vehicle.status, idempotent: true },
    };
  }

  const now = new Date().toISOString();
  let effectiveStatus = "deleted";

  const { error: softDelErr } = await supabase
    .from("vehicles")
    .update({
      status: "deleted",
      is_deleted: true,
      deleted_at: now,
      updated_at: now,
    })
    .eq("id", validVehicleId);

  if (softDelErr) {
    if (isMissingColumnOrTableError(softDelErr)) {
      const { error: archiveErr } = await supabase
        .from("vehicles")
        .update({ status: "archived", updated_at: now })
        .eq("id", validVehicleId);
      if (archiveErr) {
        return {
          success: false,
          message: `Failed to delete vehicle: ${archiveErr.message}`,
        };
      }
      effectiveStatus = "archived";
    } else {
      return {
        success: false,
        message: `Failed to delete vehicle: ${softDelErr.message}`,
      };
    }
  }

  // Remove from public search index immediately & invalidate pSEO pages
  await deleteVehicleDocument(validVehicleId).catch(() => {});
  await supabase
    .from("search_index_jobs")
    .insert({
      vehicle_id: validVehicleId,
      operation: "delete",
      status: "pending",
    })
    .then(async () => {
      await processSearchIndexJobs().catch(() => {});
    });
  await invalidatePseoForVehicle(supabase, validVehicleId).catch(() => {});

  await recordAdminActionLog({
    adminUserId: auth.user.id,
    targetType: "vehicle",
    targetId: validVehicleId,
    action: "delete",
    previousState: { status: vehicle.status, title: vehicle.title },
    newState: { status: effectiveStatus, is_deleted: true },
  });

  revalidatePath("/admin/listings");
  revalidatePath("/admin/vehicles");
  if ((vehicle as { organization_id?: string | null }).organization_id) {
    revalidatePath(`/admin/vendors/${(vehicle as { organization_id: string }).organization_id}/listings`);
  }
  if ((vehicle as { branch_id?: string | null }).branch_id) {
    revalidatePath(`/admin/branches/${(vehicle as { branch_id: string }).branch_id}/vehicles`);
  }
  revalidatePath("/admin/vendors", "layout");
  revalidatePath("/admin/branches", "layout");
  revalidatePath("/admin");
  revalidatePath("/search");
  revalidatePath("/");
  revalidatePath("/vendors");
  revalidatePath("/vendors/[slug]", "page");
  safeRevalidateTag("admin-listings");
  safeRevalidateTag("admin-vendors");
  safeRevalidateTag("vendors");
  safeRevalidateTag("admin-branches");
  safeRevalidateTag("vehicles");
  safeRevalidateTag("public");
  safeRevalidateTag("featured");
  safeRevalidateTag("stats");
  safeRevalidateTag("vendor-context");

  return {
    success: true,
    message: `Vehicle "${vehicle.title}" deleted successfully.`,
    data: { vehicleId: validVehicleId, status: effectiveStatus },
  };
}

/**
 * Updates vehicle listing status (`pending`, `approved`, `suspended`, `rejected`, `deleted`).
 * Delegates `deleted` to `softDeleteVehicleAction`, enforces idempotency, updates search index,
 * and logs to `admin_action_logs`.
 */
export async function updateVehicleStatusAction(
  vehicleId: string,
  newStatus: VehicleLifecycleStatus,
): Promise<AdminActionResponse<{ vehicleId: string; status: string; idempotent?: boolean }>> {
  const auth = await authorizeAdminAction();
  if ("errorResponse" in auth) return auth.errorResponse as AdminActionResponse<{
    vehicleId: string;
    status: string;
  }>;

  const parsed = updateVehicleStatusSchema.safeParse({ vehicleId, newStatus });
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid vehicle status input.",
    };
  }

  const { vehicleId: validVehicleId, newStatus: targetStatus } = parsed.data;
  if (targetStatus === "deleted") {
    return softDeleteVehicleAction(validVehicleId);
  }

  const supabase = createAdminClient();

  const { data: vehicle, error: vehicleErr } = await supabase
    .from("vehicles")
    .select("id, title, status, suspended_at, organization_id, branch_id")
    .eq("id", validVehicleId)
    .maybeSingle();

  if (vehicleErr || !vehicle) {
    return { success: false, message: "Vehicle not found." };
  }

  if (vehicle.status === targetStatus) {
    return {
      success: true,
      message: `Vehicle "${vehicle.title}" is already ${targetStatus}.`,
      data: { vehicleId: validVehicleId, status: targetStatus, idempotent: true },
    };
  }

  const now = new Date().toISOString();
  const baseUpdate = {
    status: targetStatus,
    suspended_at: targetStatus === "suspended" ? now : null,
    updated_at: now,
  };

  const { error: updateErr } = await supabase
    .from("vehicles")
    .update({ ...baseUpdate, is_deleted: false, deleted_at: null })
    .eq("id", validVehicleId);

  if (updateErr) {
    if (isMissingColumnOrTableError(updateErr)) {
      const { error: legacyErr } = await supabase
        .from("vehicles")
        .update(baseUpdate)
        .eq("id", validVehicleId);
      if (legacyErr) {
        return {
          success: false,
          message: `Failed to update vehicle status: ${legacyErr.message}`,
        };
      }
    } else {
      return {
        success: false,
        message: `Failed to update vehicle status: ${updateErr.message}`,
      };
    }
  }

  if (targetStatus === "approved") {
    await promoteVehicleImagesToPublicBucket(supabase, validVehicleId).catch(() => {});
  }

  const indexOp = targetStatus === "approved" ? "upsert" : "delete";
  if (indexOp === "delete") {
    await deleteVehicleDocument(validVehicleId).catch(() => {});
  }
  await supabase
    .from("search_index_jobs")
    .insert({
      vehicle_id: validVehicleId,
      operation: indexOp,
      status: "pending",
    })
    .then(async () => {
      await processSearchIndexJobs().catch(() => {});
    });
  await invalidatePseoForVehicle(supabase, validVehicleId).catch(() => {});

  await recordAdminActionLog({
    adminUserId: auth.user.id,
    targetType: "vehicle",
    targetId: validVehicleId,
    action: "status_change",
    previousState: { status: vehicle.status, title: vehicle.title },
    newState: { status: targetStatus },
  });

  revalidatePath("/admin/listings");
  revalidatePath("/admin/vehicles");
  if ((vehicle as { organization_id?: string | null }).organization_id) {
    revalidatePath(`/admin/vendors/${(vehicle as { organization_id: string }).organization_id}/listings`);
  }
  if ((vehicle as { branch_id?: string | null }).branch_id) {
    revalidatePath(`/admin/branches/${(vehicle as { branch_id: string }).branch_id}/vehicles`);
  }
  revalidatePath("/admin/vendors", "layout");
  revalidatePath("/admin/branches", "layout");
  revalidatePath("/admin");
  revalidatePath("/search");
  revalidatePath("/");
  revalidatePath("/vendors");
  revalidatePath("/vendors/[slug]", "page");
  safeRevalidateTag("admin-listings");
  safeRevalidateTag("admin-vendors");
  safeRevalidateTag("vendors");
  safeRevalidateTag("admin-branches");
  safeRevalidateTag("vehicles");
  safeRevalidateTag("public");
  safeRevalidateTag("featured");
  safeRevalidateTag("stats");
  safeRevalidateTag("vendor-context");

  const verbMap: Record<Exclude<VehicleLifecycleStatus, "deleted">, string> = {
    approved: "approved",
    pending: "moved to pending",
    suspended: "suspended",
    rejected: "rejected",
  };

  return {
    success: true,
    message: `Vehicle "${vehicle.title}" ${verbMap[targetStatus]} successfully.`,
    data: { vehicleId: validVehicleId, status: targetStatus },
  };
}

/**
 * Owner / Super Admin batch activation action for moving existing `suspended`
 * vehicle listings to `approved` after explicit admin confirmation.
 * Reuses `updateVehicleStatusAction` so audit logs, storage bucket promotion,
 * Typesense upsert, pSEO invalidation, and cache tags all execute per vehicle.
 */
export async function approveSuspendedVehiclesAction(
  vehicleIds: string[],
): Promise<
  AdminActionResponse<{
    approvedIds: string[];
    skippedIds: string[];
    failedIds: string[];
  }>
> {
  const auth = await authorizeOwnerAction();
  if ("errorResponse" in auth) {
    return auth.errorResponse as AdminActionResponse<{
      approvedIds: string[];
      skippedIds: string[];
      failedIds: string[];
    }>;
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const uniqueIds = Array.from(
    new Set((Array.isArray(vehicleIds) ? vehicleIds : []).map((id) => String(id).trim())),
  ).filter((id) => uuidRegex.test(id));

  if (uniqueIds.length === 0) {
    return {
      success: false,
      message: "Select at least one valid suspended vehicle ID to approve.",
    };
  }

  if (uniqueIds.length > 100) {
    return {
      success: false,
      message: "Batch activation is limited to 100 vehicles per request.",
    };
  }

  const supabase = createAdminClient();
  const { data: candidates, error: fetchErr } = await supabase
    .from("vehicles")
    .select("id, status, is_deleted")
    .in("id", uniqueIds);

  if (fetchErr) {
    return {
      success: false,
      message: `Failed to inspect candidate vehicles: ${fetchErr.message}`,
    };
  }

  const candidateMap = new Map(
    (candidates ?? []).map((row) => [
      String(row.id),
      row as { id: string; status?: string | null; is_deleted?: boolean | null },
    ]),
  );

  const approvedIds: string[] = [];
  const skippedIds: string[] = [];
  const failedIds: string[] = [];

  for (const id of uniqueIds) {
    const row = candidateMap.get(id);
    if (!row || row.status !== "suspended" || row.is_deleted === true) {
      skippedIds.push(id);
      continue;
    }

    const res = await updateVehicleStatusAction(id, "approved");
    if (res.success) {
      approvedIds.push(id);
    } else {
      failedIds.push(id);
    }
  }

  if (approvedIds.length === 0 && failedIds.length > 0) {
    return {
      success: false,
      message: `Failed to approve suspended vehicles (${failedIds.length} failed).`,
      data: { approvedIds, skippedIds, failedIds },
    };
  }

  return {
    success: true,
    message: `Approved ${approvedIds.length} suspended vehicle(s)${skippedIds.length > 0 ? ` (${skippedIds.length} skipped)` : ""}.`,
    data: { approvedIds, skippedIds, failedIds },
  };
}

export interface CreateVendorAndBranchResult {
  organizationId: string;
  organizationSlug: string;
  branchId: string;
  branchSubscriptionId: string | null;
  planCode: string;
  planName: string;
  paymentSource: "manual_offline";
}

/**
 * Superadmin transactional onboarding flow:
 * Creates a new Vendor (Organization), its first Branch, and immediately assigns
 * a dynamic subscription plan from `public.plans` (Manual / Offline — bypasses Stripe checkout).
 */
export async function createVendorAndBranchAction(
  orgData: CreateVendorOrgInput,
  branchData: CreateVendorBranchInput,
  planCode: string,
  endDate?: string | null,
): Promise<AdminActionResponse<CreateVendorAndBranchResult>> {
  const auth = await authorizeOwnerAction();
  if ("errorResponse" in auth) {
    return auth.errorResponse as AdminActionResponse<CreateVendorAndBranchResult>;
  }

  const parsed = createVendorAndBranchSchema.safeParse({
    orgData,
    branchData,
    planCode,
    endDate,
  });

  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid vendor, branch, or plan details.",
    };
  }

  const {
    orgData: validOrg,
    branchData: validBranch,
    planCode: validPlanCode,
    endDate: validEndDate,
  } = parsed.data;
  const normalizedEndDate = normalizePlanEndDateToIso(validEndDate);
  const expirySummary = formatPlanExpirySummary(normalizedEndDate);
  const supabase = createAdminClient();

  // 1. Verify plan exists dynamically in public.plans and block legacy ghost/contact-sales plans
  let planRes = await supabase
    .from("plans")
    .select("code, name, vehicle_limit, contact_sales")
    .eq("code", validPlanCode)
    .maybeSingle();

  if (planRes.error && isMissingColumnOrTableError(planRes.error)) {
    planRes = (await supabase
      .from("plans")
      .select("code, name, vehicle_limit")
      .eq("code", validPlanCode)
      .maybeSingle()) as typeof planRes;
  }

  const plan = planRes.data as {
    code: string;
    name: string;
    vehicle_limit?: number | null;
    contact_sales?: boolean | null;
  } | null;

  if (planRes.error || !plan) {
    return {
      success: false,
      message: `Plan "${validPlanCode}" does not exist in public.plans.`,
    };
  }

  if (!isAssignableAdminPlanCode(plan.code, plan.contact_sales)) {
    return {
      success: false,
      message: `Plan "${plan.name}" is not available for manual assignment.`,
    };
  }

  // 2. Generate collision-safe slugs
  const baseOrgSlug = slugifyAdminValue(validOrg.name);
  let orgSlug = baseOrgSlug;
  const { data: existingSlug } = await supabase
    .from("organizations")
    .select("id")
    .eq("slug", orgSlug)
    .maybeSingle();

  if (existingSlug) {
    orgSlug = `${baseOrgSlug}-${Date.now().toString(36).slice(-5)}`;
  }

  const branchSlug = slugifyAdminValue(`${validBranch.name}-${validBranch.city}`);

  // 3. Primary path: atomic single-transaction DB RPC
  const rpcResult =
    typeof supabase.rpc === "function"
      ? await supabase.rpc("admin_create_vendor_and_branch", {
          p_admin_user_id: auth.user.id,
          p_org_name: validOrg.name,
          p_org_slug: orgSlug,
          p_org_abn: validOrg.abn || null,
          p_org_billing_email: validOrg.billingEmail,
          p_org_phone: validOrg.phone || null,
          p_org_status: validOrg.status,
          p_branch_name: validBranch.name,
          p_branch_slug: branchSlug,
          p_branch_city: validBranch.city,
          p_branch_state: validBranch.state,
          p_branch_address: validBranch.address,
          p_branch_phone: validBranch.phone || validOrg.phone || null,
          p_branch_status: validBranch.status,
          p_plan_code: plan.code,
        })
      : { data: null, error: { code: "PGRST202", message: "rpc unavailable" } };

  if (!rpcResult.error && rpcResult.data) {
    const payload = rpcResult.data as {
      organization_id: string;
      organization_slug?: string;
      branch_id: string;
      branch_subscription_id?: string | null;
      plan_code?: string;
      plan_name?: string;
    };

    const rpcNow = new Date().toISOString();
    await syncOrgSubscriptionPeriodEnd(supabase, payload.organization_id, normalizedEndDate, rpcNow);
    revalidatePlanPaths(payload.organization_id);

    return {
      success: true,
      message: `Created vendor "${validOrg.name}", branch "${validBranch.name}", and assigned ${plan.name} plan. ${expirySummary}.`,
      data: {
        organizationId: payload.organization_id,
        organizationSlug: payload.organization_slug ?? orgSlug,
        branchId: payload.branch_id,
        branchSubscriptionId: payload.branch_subscription_id ?? null,
        planCode: payload.plan_code ?? plan.code,
        planName: payload.plan_name ?? plan.name,
        paymentSource: "manual_offline",
      },
    };
  }

  if (rpcResult.error && !isMissingColumnOrTableError(rpcResult.error)) {
    return {
      success: false,
      message: `Failed to create vendor and branch: ${rpcResult.error.message}`,
    };
  }

  // 4. Fallback path when RPC is not yet deployed: sequential insert with compensating rollback
  const now = new Date().toISOString();
  const { data: createdOrg, error: orgErr } = await supabase
    .from("organizations")
    .insert({
      name: validOrg.name,
      slug: orgSlug,
      abn: validOrg.abn || null,
      billing_email: validOrg.billingEmail,
      phone: validOrg.phone || null,
      address: validBranch.address,
      status: validOrg.status,
      verified_at: validOrg.status === "approved" ? now : null,
      created_at: now,
      updated_at: now,
    })
    .select("id, slug")
    .single();

  if (orgErr || !createdOrg) {
    return {
      success: false,
      message: `Failed to create vendor organization: ${orgErr?.message || "Unknown error"}`,
    };
  }

  const { data: createdBranch, error: branchErr } = await supabase
    .from("branches")
    .insert({
      organization_id: createdOrg.id,
      name: validBranch.name,
      slug: branchSlug,
      city: validBranch.city,
      state: validBranch.state,
      address: validBranch.address,
      phone: validBranch.phone || validOrg.phone || null,
      status: validBranch.status,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (branchErr || !createdBranch) {
    // Compensating rollback so we never leave an orphaned organization
    await supabase.from("organizations").delete().eq("id", createdOrg.id);
    return {
      success: false,
      message: `Failed to create first branch: ${branchErr?.message || "Unknown error"}`,
    };
  }

  let branchSubId: string | null = null;
  let { data: createdSub, error: subErr } = await supabase
    .from("branch_subscriptions")
    .insert({
      branch_id: createdBranch.id,
      organization_id: createdOrg.id,
      plan_code: plan.code,
      status: "active",
      payment_source: "manual_offline",
      assigned_by_admin_id: auth.user.id,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (subErr && isMissingColumnOrTableError(subErr)) {
    const retry = await supabase
      .from("branch_subscriptions")
      .insert({
        branch_id: createdBranch.id,
        organization_id: createdOrg.id,
        plan_code: plan.code,
        status: "active",
        assigned_by_admin_id: auth.user.id,
        created_at: now,
        updated_at: now,
      })
      .select("id")
      .single();
    createdSub = retry.data;
    subErr = retry.error;

    if (subErr && isMissingColumnOrTableError(subErr)) {
      const orgSubFallback = await supabase
        .from("subscriptions")
        .insert({
          organization_id: createdOrg.id,
          plan_code: plan.code,
          status: "active",
        })
        .select("id")
        .single();
      createdSub = orgSubFallback.data;
      subErr = orgSubFallback.error;
    }
  }

  if (subErr) {
    await supabase.from("organizations").delete().eq("id", createdOrg.id);
    return {
      success: false,
      message: `Failed to assign subscription plan: ${subErr.message}`,
    };
  }

  branchSubId = createdSub?.id ?? null;

  // Mirror onto organization-level public.subscriptions as well
  await mirrorOrgSubscription(supabase, {
    organizationId: createdOrg.id,
    planCode: plan.code,
    existingOrgSub: null,
    currentPeriodEnd: normalizedEndDate,
    now,
  });

  await recordAdminActionLog({
    adminUserId: auth.user.id,
    targetType: "organization",
    targetId: createdOrg.id,
    action: "vendor_branch_create",
    previousState: {},
    newState: {
      organization_id: createdOrg.id,
      organization_name: validOrg.name,
      organization_status: validOrg.status,
      branch_id: createdBranch.id,
      branch_name: validBranch.name,
      branch_status: validBranch.status,
      plan_code: plan.code,
      plan_name: plan.name,
      payment_source: "manual_offline",
    },
  });

  await recordAdminActionLog({
    adminUserId: auth.user.id,
    targetType: "branch",
    targetId: createdBranch.id,
    action: "plan_assign",
    previousState: {},
    newState: {
      plan_code: plan.code,
      plan_name: plan.name,
      status: "active",
      payment_source: "manual_offline",
      branch_name: validBranch.name,
    },
  });

  revalidatePlanPaths(createdOrg.id);

  return {
    success: true,
    message: `Created vendor "${validOrg.name}", branch "${validBranch.name}", and assigned ${plan.name} plan. ${expirySummary}.`,
    data: {
      organizationId: createdOrg.id,
      organizationSlug: createdOrg.slug,
      branchId: createdBranch.id,
      branchSubscriptionId: branchSubId,
      planCode: plan.code,
      planName: plan.name,
      paymentSource: "manual_offline",
    },
  };
}
