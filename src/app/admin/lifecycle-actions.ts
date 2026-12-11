"use server";

import { revalidatePath } from "next/cache";
import { requireAdminRole } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { invalidatePseoForVehicle } from "@/lib/seo/vehicle-invalidation";
import { processSearchIndexJobs } from "@/lib/search/typesense";
import {
  assignBranchPlanSchema,
  updateBranchStatusSchema,
  updateVehicleStatusSchema,
  softDeleteVehicleSchema,
  type AdminActionResponse,
  type BranchLifecycleStatus,
  type VehicleLifecycleStatus,
} from "@/lib/validation/admin-panel";

type AdminActionType = "status_change" | "delete" | "plan_assign";
type AdminTargetType = "branch" | "vehicle";

function isMissingColumnOrTableError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "42703" ||
    error.code === "PGRST204" ||
    error.code === "22P02" ||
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
    const user = await requireAdminRole(["super_admin", "moderator"]);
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

/**
 * Dynamically assigns a subscription plan from `public.plans` to a vendor branch.
 * Includes Zod validation, DB plan verification, idempotency check, and audit logging.
 */
export async function assignBranchPlanAction(
  branchId: string,
  planCode: string,
): Promise<AdminActionResponse<{ branchId: string; planCode: string; idempotent?: boolean }>> {
  const auth = await authorizeAdminAction();
  if ("errorResponse" in auth) return auth.errorResponse as AdminActionResponse<{
    branchId: string;
    planCode: string;
    idempotent?: boolean;
  }>;

  const parsed = assignBranchPlanSchema.safeParse({ branchId, planCode });
  if (!parsed.success) {
    return {
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid branch or plan input.",
    };
  }

  const supabase = createAdminClient();
  const { branchId: validBranchId, planCode: validPlanCode } = parsed.data;

  // 1. Validate plan dynamically against public.plans (zero hardcoded plans)
  const { data: plan, error: planErr } = await supabase
    .from("plans")
    .select("code, name, vehicle_limit")
    .eq("code", validPlanCode)
    .maybeSingle();

  if (planErr || !plan) {
    return {
      success: false,
      message: `Plan "${validPlanCode}" does not exist in public.plans.`,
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

  // 3. Check existing branch_subscriptions row for idempotency
  const { data: existingBranchSub, error: existingSubErr } = await supabase
    .from("branch_subscriptions")
    .select("id, plan_code, status")
    .eq("branch_id", validBranchId)
    .maybeSingle();

  const useOrgSubscriptionsFallback = isMissingColumnOrTableError(existingSubErr);

  if (!useOrgSubscriptionsFallback) {
    if (
      existingBranchSub &&
      existingBranchSub.plan_code === plan.code &&
      existingBranchSub.status === "active"
    ) {
      return {
        success: true,
        message: `${branch.name} is already assigned to the ${plan.name} plan.`,
        data: { branchId: validBranchId, planCode: plan.code, idempotent: true },
      };
    }

    const now = new Date().toISOString();
    const { error: upsertErr } = await supabase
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

    if (upsertErr) {
      return {
        success: false,
        message: `Failed to assign plan: ${upsertErr.message}`,
      };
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
        branch_name: branch.name,
      },
    });
  } else {
    // Existing-schema fallback: sync organization's subscription plan_code
    const { data: orgSub } = await supabase
      .from("subscriptions")
      .select("id, plan_code, status")
      .eq("organization_id", branch.organization_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (orgSub && orgSub.plan_code === plan.code && orgSub.status === "active") {
      return {
        success: true,
        message: `${branch.name} is already assigned to the ${plan.name} plan.`,
        data: { branchId: validBranchId, planCode: plan.code, idempotent: true },
      };
    }

    const now = new Date().toISOString();
    if (orgSub) {
      const { error: updErr } = await supabase
        .from("subscriptions")
        .update({ plan_code: plan.code, status: "active", updated_at: now })
        .eq("id", orgSub.id);
      if (updErr) {
        return { success: false, message: `Failed to assign plan: ${updErr.message}` };
      }
    } else {
      const { error: insErr } = await supabase.from("subscriptions").insert({
        organization_id: branch.organization_id,
        plan_code: plan.code,
        status: "active",
      });
      if (insErr) {
        return { success: false, message: `Failed to assign plan: ${insErr.message}` };
      }
    }

    await recordAdminActionLog({
      adminUserId: auth.user.id,
      targetType: "branch",
      targetId: validBranchId,
      action: "plan_assign",
      previousState: { plan_code: orgSub?.plan_code ?? null, status: orgSub?.status ?? null },
      newState: {
        plan_code: plan.code,
        plan_name: plan.name,
        status: "active",
        organization_id: branch.organization_id,
      },
    });
  }

  revalidatePath("/admin/vendors");
  revalidatePath("/admin/branches");
  revalidatePath("/admin/billing");
  revalidatePath("/admin");

  return {
    success: true,
    message: `Assigned ${plan.name} plan to ${branch.name}.`,
    data: { branchId: validBranchId, planCode: plan.code },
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

  revalidatePath("/admin/vendors");
  revalidatePath("/admin/branches");
  revalidatePath("/admin/listings");
  revalidatePath("/admin");
  revalidatePath("/search");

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
    .select("id, title, status")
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

  // Remove from public search index & invalidate pSEO pages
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
  revalidatePath("/admin");
  revalidatePath("/search");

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
    .select("id, title, status, suspended_at")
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
    await supabase
      .from("vehicle_images")
      .update({ approved: true })
      .eq("vehicle_id", validVehicleId)
      .eq("approved", false);
  }

  const indexOp = targetStatus === "approved" ? "upsert" : "delete";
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
  revalidatePath("/admin");
  revalidatePath("/search");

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
