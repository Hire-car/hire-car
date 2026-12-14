"use server";

import { revalidatePath } from "next/cache";
import { safeInvalidateTag } from "@/lib/cache/safe-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/security/auth";
import { authorizeVehicleOrganizationAccess } from "@/lib/admin/vendor-fleet";
import { invalidatePseoForVehicle } from "@/lib/seo/vehicle-invalidation";
import { syncVehicleCompletenessStatus } from "./actions";
import { z } from "zod";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];


const uploadTempImageSchema = z.object({
  organizationId: z.string().uuid(),
});

export type ImageActionResult =
  | { success: true; imageId: string; path: string }
  | { success: false; error: string };



export async function uploadTempVehicleImage(
  formData: FormData,
): Promise<{ success: true; path: string; bucket: string; url: string } | { success: false; error: string }> {
  const user = await requireUser();

  const organizationId = formData.get("organizationId") as string;
  const file = formData.get("file") as File | null;

  if (!file) {
    return { success: false, error: "No file provided" };
  }

  // Validate file size
  if (file.size > MAX_FILE_SIZE) {
    return { success: false, error: "File too large. Maximum size is 10MB." };
  }

  // Validate file type
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    return {
      success: false,
      error: "Invalid file type. Only JPEG, PNG, and WebP are allowed.",
    };
  }

  const parsed = uploadTempImageSchema.safeParse({ organizationId });
  if (!parsed.success) {
    return { success: false, error: "Invalid input: " + parsed.error.message };
  }

  // Verify user has permission
  await authorizeVehicleOrganizationAccess(user, organizationId);

  const supabase = createAdminClient();

  // Fetch organization status to determine the correct bucket
  const { data: orgData } = await supabase
    .from("organizations")
    .select("status")
    .eq("id", organizationId)
    .single();

  const isApproved = orgData?.status === "approved";
  const bucketName = isApproved ? "vehicle-images" : "pending-vehicle-images";

  // Generate storage path: {organizationId}/temp_{timestamp}_{filename}
  const timestamp = Date.now();
  const sanitizedFilename = file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
  const storagePath = `${organizationId}/temp_${timestamp}-${sanitizedFilename}`;

  // Upload to Supabase Storage
  const buffer = await file.arrayBuffer();
  let { error: uploadError } = await supabase.storage
    .from(bucketName)
    .upload(storagePath, buffer, {
      contentType: file.type,
      cacheControl: "3600",
    });

  let resolvedBucket = bucketName;
  // Resilient fallback: If pending-vehicle-images bucket fails or is inaccessible, attempt upload to vehicle-images
  if (uploadError && bucketName !== "vehicle-images") {
    const retry = await supabase.storage
      .from("vehicle-images")
      .upload(storagePath, buffer, {
        contentType: file.type,
        cacheControl: "3600",
      });
    if (!retry.error) {
      uploadError = null;
      resolvedBucket = "vehicle-images";
    }
  }

  if (uploadError) {
    return { success: false, error: `Upload failed: ${uploadError.message}` };
  }

  // Return a stable public URL when stored in the public bucket; signed URL when private
  if (resolvedBucket === "vehicle-images") {
    const { data } = supabase.storage.from("vehicle-images").getPublicUrl(storagePath);
    return {
      success: true,
      path: storagePath,
      bucket: resolvedBucket,
      url: data.publicUrl || "",
    };
  }

  const { data } = await supabase.storage.from(resolvedBucket).createSignedUrl(storagePath, 3600);

  return {
    success: true,
    path: storagePath,
    bucket: resolvedBucket,
    url: data?.signedUrl || "",
  };
}

export async function deleteTempVehicleImage(formData: FormData): Promise<{ success: boolean; error?: string }> {
  const user = await requireUser();
  const path = formData.get("path") as string;
  const organizationId = formData.get("organizationId") as string;

  if (!path || !organizationId) {
    return { success: false, error: "Missing required fields" };
  }

  await authorizeVehicleOrganizationAccess(user, organizationId);
  const supabase = createAdminClient();

  // Make sure it's a temp image to avoid deleting approved ones via this endpoint
  if (!path.includes("temp_")) {
    return { success: false, error: "Can only delete temporary images" };
  }

  // Fetch organization status to determine the correct bucket
  const { data: orgData } = await supabase
    .from("organizations")
    .select("status")
    .eq("id", organizationId)
    .single();

  const isApproved = orgData?.status === "approved";
  const bucketName = isApproved ? "vehicle-images" : "pending-vehicle-images";

  const { error } = await supabase.storage.from(bucketName).remove([path]);
  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}

export async function deleteVehicleImage(formData: FormData): Promise<ImageActionResult> {
  const user = await requireUser();

  const imageId = formData.get("imageId") as string;
  const organizationId = formData.get("organizationId") as string;

  if (!imageId || !organizationId) {
    return { success: false, error: "Image ID and organization are required" };
  }

  // Verify user has permission
  const access = await authorizeVehicleOrganizationAccess(user, organizationId);

  const supabase = createAdminClient();

  // Get image record with vehicle info
  const { data: image, error: imageError } = await supabase
    .from("vehicle_images")
    .select("id, storage_path, vehicle_id, approved, vehicles!inner(organization_id, branch_id)")
    .eq("id", imageId)
    .single();

  if (imageError || !image) {
    return { success: false, error: "Image not found" };
  }

  // Verify vehicle belongs to organization
  const vehicleRelation = image.vehicles as unknown as {
    organization_id: string;
    branch_id?: string | null;
  };
  const vehicleOrgId = vehicleRelation.organization_id;
  if (vehicleOrgId !== organizationId) {
    return { success: false, error: "Access denied" };
  }

  // Delete from storage (clean up from both primary and alternate buckets safely)
  const bucket = image.approved ? "vehicle-images" : "pending-vehicle-images";
  const alternateBucket = image.approved ? "pending-vehicle-images" : "vehicle-images";
  await supabase.storage.from(bucket).remove([image.storage_path]);
  await supabase.storage.from(alternateBucket).remove([image.storage_path]);

  // Delete database record
  const { error: deleteError } = await supabase.from("vehicle_images").delete().eq("id", imageId);

  if (deleteError) {
    return { success: false, error: `Delete failed: ${deleteError.message}` };
  }

  // Log audit event
  await supabase.from("audit_logs").insert({
    actor_user_id: user.id,
    action: "vehicle_image_deleted",
    resource_type: "vehicle_image",
    resource_id: imageId,
    metadata: {
      vehicle_id: image.vehicle_id,
      organization_id: organizationId,
      actor_role: access.actorRole,
      managed_on_behalf_of_vendor: access.actorRole === "super_admin",
    },
  });

  await syncVehicleCompletenessStatus(image.vehicle_id, supabase);
  await invalidatePseoForVehicle(supabase, image.vehicle_id).catch(() => {});

  safeInvalidateTag(`vendor-vehicles-${organizationId}`);
  safeInvalidateTag(`vendor-metrics-${organizationId}`);
  safeInvalidateTag("admin-listings");
  safeInvalidateTag("vehicles");
  safeInvalidateTag("public");
  safeInvalidateTag("featured");
  revalidatePath("/vendor/vehicles", "page");
  revalidatePath("/vendor/vehicles", "layout");
  revalidatePath(`/vendor/vehicles/${image.vehicle_id}`);
  revalidatePath("/admin/listings");
  revalidatePath(`/admin/vendors/${organizationId}/listings`);
  if (vehicleRelation.branch_id) {
    revalidatePath(`/admin/branches/${vehicleRelation.branch_id}/vehicles`);
  }

  return { success: true, imageId, path: image.storage_path };
}



export async function getVehicleImages(vehicleId: string, organizationId: string) {
  const user = await requireUser();
  await authorizeVehicleOrganizationAccess(user, organizationId);

  const supabase = createAdminClient();

  // Verify vehicle belongs to organization
  const { data: vehicle } = await supabase
    .from("vehicles")
    .select("id")
    .eq("id", vehicleId)
    .eq("organization_id", organizationId)
    .single();

  if (!vehicle) {
    throw new Error("Vehicle not found or access denied");
  }

  const { data: images, error } = await supabase
    .from("vehicle_images")
    .select("id, storage_path, alt_text, sort_order, approved, created_at")
    .eq("vehicle_id", vehicleId)
    .order("sort_order", { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch images: ${error.message}`);
  }

  // Generate signed URLs for images
  const imagesWithUrls = await Promise.all(
    (images ?? []).map(async (img) => {
      const bucket = img.approved ? "vehicle-images" : "pending-vehicle-images";
      let { data } = await supabase.storage.from(bucket).createSignedUrl(img.storage_path, 3600);
      if (!data?.signedUrl) {
        const fallbackBucket = img.approved ? "pending-vehicle-images" : "vehicle-images";
        const retry = await supabase.storage.from(fallbackBucket).createSignedUrl(img.storage_path, 3600);
        if (retry.data?.signedUrl) {
          data = retry.data;
        }
      }

      return {
        ...img,
        url: data?.signedUrl || null,
      };
    }),
  );

  return imagesWithUrls;
}
