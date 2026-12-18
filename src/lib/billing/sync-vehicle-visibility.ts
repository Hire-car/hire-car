import { revalidatePath } from "next/cache";
import { safeInvalidateTag } from "@/lib/cache/safe-cache";
import { invalidateAdminVendorAndBillingCaches } from "@/lib/admin/vendor-identity";
import { invalidateVendorMetrics } from "@/lib/data/vendor";
import { deleteVehicleDocument, processSearchIndexJobs } from "@/lib/search/typesense";
import type { createAdminClient } from "@/lib/supabase/admin";

function isMissingIsPublicColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(error.message?.includes("is_public") || error.message?.includes("does not exist"))
  );
}

/**
 * Non-destructively publishes or unpublishes all vehicles belonging to an organization
 * in response to a subscription lifecycle event (expiry, cancellation, payment failure, or renewal).
 *
 * - NEVER deletes vehicles, photos, or branch records.
 * - Sets `public.vehicles.is_public = makePublic` for the organization.
 * - Immediately evicts vehicles from Typesense when `makePublic === false` and queues
 *   re-index jobs when `makePublic === true`.
 * - Invalidates public, vendor, and admin caches so changes take effect immediately.
 */
export async function syncOrganizationVehiclesPublicVisibility(
  supabase: ReturnType<typeof createAdminClient>,
  organizationId: string,
  makePublic: boolean,
): Promise<{ updatedVehicles: number; indexJobsQueued: number }> {
  let updatedVehicles = 0;
  let indexJobsQueued = 0;

  try {
    const { data: updatedRows, error: updateError } = await supabase
      .from("vehicles")
      .update({
        is_public: makePublic,
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", organizationId)
      .select("id");

    if (updateError && !isMissingIsPublicColumnError(updateError)) {
      console.error(
        `[sync-vehicle-visibility] Failed to set is_public=${makePublic} for org ${organizationId}:`,
        updateError.message,
      );
    } else if (Array.isArray(updatedRows)) {
      updatedVehicles = updatedRows.length;
    }
  } catch (err) {
    console.warn(
      `[sync-vehicle-visibility] Skipping vehicles.is_public update for org ${organizationId}:`,
      err instanceof Error ? err.message : err,
    );
  }

  // Sync Typesense search index (evict on unpublish, upsert approved non-deleted on republish)
  try {
    let vehicleQuery = supabase
      .from("vehicles")
      .select("id, status, is_deleted")
      .eq("organization_id", organizationId);

    if (makePublic) {
      vehicleQuery = vehicleQuery.eq("status", "approved");
    }

    const { data: vehicles, error: selectErr } = await vehicleQuery;
    if (!selectErr && Array.isArray(vehicles) && vehicles.length > 0) {
      const targetIds = vehicles
        .filter((v) => (v as { is_deleted?: boolean | null }).is_deleted !== true)
        .map((v) => v.id);

      if (targetIds.length > 0) {
        if (!makePublic) {
          // Immediate best-effort eviction from Typesense so listings disappear right away
          await Promise.allSettled(targetIds.map((id) => deleteVehicleDocument(id)));
        }

        const jobs = targetIds.map((vehicleId) => ({
          vehicle_id: vehicleId,
          operation: makePublic ? "upsert" : "delete",
          status: "pending",
        }));

        const { error: jobErr } = await supabase.from("search_index_jobs").insert(jobs);
        if (!jobErr) {
          indexJobsQueued = jobs.length;
          await processSearchIndexJobs(Math.max(50, jobs.length)).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn(
      `[sync-vehicle-visibility] Search index sync warning for org ${organizationId}:`,
      err instanceof Error ? err.message : err,
    );
  }

  // Invalidate public, vendor, and admin caches
  safeInvalidateTag("vehicles");
  safeInvalidateTag("public");
  safeInvalidateTag("featured");
  safeInvalidateTag("vendors");
  safeInvalidateTag("stats");
  safeInvalidateTag(`vendor-vehicles-${organizationId}`);
  invalidateVendorMetrics(organizationId);
  invalidateAdminVendorAndBillingCaches(organizationId);

  try {
    revalidatePath("/");
    revalidatePath("/search");
    revalidatePath("/locations");
    revalidatePath("/locations/[city]", "page");
    revalidatePath("/vendors");
    revalidatePath("/vendors/[slug]", "page");
    revalidatePath("/cars/[slug]", "page");
    revalidatePath("/vendor/dashboard");
    revalidatePath("/vendor/vehicles");
    revalidatePath("/vendor/branches");
    revalidatePath("/vendor/billing");
    revalidatePath("/admin/billing");
    revalidatePath("/admin/vendors");
    revalidatePath("/admin/listings");
  } catch {
    // Non-fatal outside Next.js request context (e.g. unit tests)
  }

  return { updatedVehicles, indexJobsQueued };
}
