import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

const PUBLIC_BUCKET = "vehicle-images";
const PENDING_BUCKET = "pending-vehicle-images";

function getMimeTypeForPath(storagePath: string): string {
  const lower = storagePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/**
 * Ensures a storage object lives in the public `vehicle-images` bucket before
 * marking `vehicle_images.approved = true`, moving it from `pending-vehicle-images`
 * when necessary so logged-out (anon) visitors can always load the image.
 */
async function ensureObjectInPublicBucket(
  supabase: AdminClient,
  storagePath: string,
): Promise<boolean> {
  const cleanPath = storagePath.replace(/^\/+/, "");
  if (!cleanPath) return false;

  const { data: downloaded, error: downloadErr } = await supabase.storage
    .from(PENDING_BUCKET)
    .download(cleanPath);

  if (downloadErr || !downloaded) {
    // File may already live in `vehicle-images` (e.g. uploaded directly to public bucket)
    const { data: pubCheck } = await supabase.storage
      .from(PUBLIC_BUCKET)
      .createSignedUrl(cleanPath, 60);
    return Boolean(pubCheck?.signedUrl);
  }

  const buffer = await downloaded.arrayBuffer();
  const { error: uploadErr } = await supabase.storage
    .from(PUBLIC_BUCKET)
    .upload(cleanPath, buffer, {
      contentType: downloaded.type || getMimeTypeForPath(cleanPath),
      cacheControl: "3600",
      upsert: true,
    });

  if (uploadErr) {
    console.warn(`[VehicleImages] Failed to copy ${cleanPath} to ${PUBLIC_BUCKET}:`, uploadErr.message);
    return false;
  }

  await supabase.storage.from(PENDING_BUCKET).remove([cleanPath]).catch(() => {});
  return true;
}

/**
 * Promotes pending images for a vehicle to the public bucket and marks them approved.
 */
export async function promoteVehicleImagesToPublicBucket(
  supabase: AdminClient,
  vehicleId: string,
): Promise<void> {
  const { data: pendingImages } = await supabase
    .from("vehicle_images")
    .select("id, storage_path, approved")
    .eq("vehicle_id", vehicleId);

  if (!pendingImages || pendingImages.length === 0) return;

  for (const img of pendingImages) {
    if (!img.storage_path) continue;
    await ensureObjectInPublicBucket(supabase, img.storage_path);
    if (!img.approved) {
      await supabase
        .from("vehicle_images")
        .update({ approved: true })
        .eq("id", img.id);
    }
  }
}

/**
 * Promotes pending images across all vehicles of an approved organization.
 */
export async function promoteOrganizationImagesToPublicBucket(
  supabase: AdminClient,
  organizationId: string,
): Promise<void> {
  const { data: vehicles } = await supabase
    .from("vehicles")
    .select("id")
    .eq("organization_id", organizationId);

  if (!vehicles || vehicles.length === 0) return;

  for (const v of vehicles) {
    await promoteVehicleImagesToPublicBucket(supabase, v.id);
  }
}
