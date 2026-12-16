/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * image-utils.ts
 *
 * Single source of truth for resolving a vehicle image URL from Supabase Storage.
 *
 * The system uses TWO storage buckets:
 *   "vehicle-images"         — public  — images uploaded by APPROVED orgs   (approved=true)
 *   "pending-vehicle-images" — private — images uploaded by PENDING  orgs   (approved=false)
 *
 * getPublicUrl() on the PRIVATE bucket returns a URL that always 404s for public users.
 * This helper always routes to the correct bucket based on the `approved` flag.
 *
 * Priority order when resolving a fallback:
 *   1. Category-specific Unsplash stock photo (relevant visuals, never broken)
 *   2. Generic car placeholder
 */

/** Minimal image record returned from vehicle_images join */
export type VehicleImageRecord = {
  storage_path: string;
  approved: boolean;
  sort_order: number;
};

const GENERIC_PLACEHOLDER = "/vehicle-placeholder.jpg";

/** Return an appropriate fallback for a category (never a broken URL). */
export function getCategoryFallback(category?: string | null): string {
  return GENERIC_PLACEHOLDER;
}

/**
 * Normalize an external or pre-resolved vehicle image URL so stale Supabase
 * render URLs revert to canonical object URLs and crop/cover params are stripped
 * before `customImageLoader` or any card/search consumer renders them.
 */
export function normalizeVehicleImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return GENERIC_PLACEHOLDER;
  }

  if (
    trimmed.includes("/storage/v1/object/sign/") ||
    trimmed.includes("/storage/v1/object/authenticated/") ||
    !/^https?:\/\//i.test(trimmed)
  ) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);

    if (
      url.pathname.includes("/storage/v1/render/image/public/") ||
      url.pathname.includes("/storage/v1/object/public/")
    ) {
      url.pathname = url.pathname.replace(
        "/storage/v1/render/image/public/",
        "/storage/v1/object/public/",
      );
      ["width", "height", "resize", "quality", "format", "fit", "crop"].forEach((param) => {
        url.searchParams.delete(param);
      });
      return url.href;
    }

    if (url.hostname.includes("images.unsplash.com")) {
      const fit = url.searchParams.get("fit");
      if (fit && fit !== "max") {
        url.searchParams.set("fit", "max");
      }
      url.searchParams.delete("crop");
      return url.href;
    }

    const resize = url.searchParams.get("resize");
    if (resize && resize !== "contain") {
      url.searchParams.set("resize", "contain");
    }
    const fit = url.searchParams.get("fit");
    if (fit && fit !== "contain" && fit !== "scale-down") {
      url.searchParams.set("fit", "contain");
    }
    url.searchParams.delete("crop");
    return url.href;
  } catch {
    return trimmed;
  }
}

/**
 * Build a Supabase Storage public URL for a vehicle_images row.
 *
 * @param supabaseUrl  process.env.NEXT_PUBLIC_SUPABASE_URL
 * @param img          A row from vehicle_images (needs storage_path + approved)
 */
export function buildStorageUrl(supabaseUrl: string, img: VehicleImageRecord): string {
  const rawPath = typeof img?.storage_path === "string" ? img.storage_path.trim() : "";
  if (!rawPath) {
    return GENERIC_PLACEHOLDER;
  }

  if (/^https?:\/\//i.test(rawPath)) {
    return normalizeVehicleImageUrl(rawPath);
  }

  const baseUrl = (supabaseUrl || "").trim().replace(/\/+$/, "");
  if (!baseUrl) {
    return GENERIC_PLACEHOLDER;
  }

  const bucket = img.approved ? "vehicle-images" : "pending-vehicle-images";
  const cleanPath = rawPath.replace(/^\/+/, "");
  // Construct direct public URL — avoids instantiating a Supabase client just for this
  return `${baseUrl}/storage/v1/object/public/${bucket}/${cleanPath}`;
}

/**
 * Resolve the best displayable image URL for a vehicle given a list of
 * vehicle_images rows (already fetched from Supabase).
 *
 * Preference order:
 *   1. First approved image (lowest sort_order)
 *   2. First any image (lowest sort_order)  — so pending-org images still show
 *   3. Category stock photo fallback
 *
 * @param supabaseUrl   process.env.NEXT_PUBLIC_SUPABASE_URL
 * @param images        Rows from vehicle_images join
 * @param category      Vehicle category for fallback selection
 */
/**
 * Deterministically orders vehicle images by `sort_order` ascending with a
 * stable `storage_path` tie-breaker so cards, search index, OG metadata,
 * and detail galleries always select the exact same primary image.
 */
export function sortVehicleImages<T extends VehicleImageRecord>(images: readonly T[]): T[] {
  return [...images].sort((a, b) => {
    const orderDiff = (a.sort_order ?? 0) - (b.sort_order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return (a.storage_path ?? "").localeCompare(b.storage_path ?? "");
  });
}

export function resolveVehicleImage(
  supabaseUrl: string,
  images: VehicleImageRecord[] | null | undefined,
  category?: string | null,
): string {
  if (!images || images.length === 0) {
    return getCategoryFallback(category);
  }

  const sorted = sortVehicleImages(images);
  // Prefer approved (public bucket) first.
  // Do not show pending images on the public site to avoid 404 errors.
  const best = sorted.find((img) => img.approved && typeof img.storage_path === "string" && img.storage_path.trim().length > 0);
  if (!best) {
    return getCategoryFallback(category);
  }
  return buildStorageUrl(supabaseUrl, best);
}

/**
 * Resolve ALL images for the detail-page gallery.
 * Returns an array of { url, alt_text } objects ready for <ImageGallery>.
 *
 * @param supabaseUrl   process.env.NEXT_PUBLIC_SUPABASE_URL
 * @param images        Rows from vehicle_images join (must include alt_text)
 * @param vehicleTitle  Used for default alt text
 */
export type GalleryImage = {
  id: string;
  url: string;
  alt_text: string;
};

export type FullImageRecord = VehicleImageRecord & {
  id: string;
  alt_text: string | null;
};

export function resolveGalleryImages(
  supabaseUrl: string,
  images: FullImageRecord[] | null | undefined,
  vehicleTitle: string,
): GalleryImage[] {
  if (!images || images.length === 0) return [];

  // Only show approved images on the public site to avoid 404 errors
  const approvedImages = images.filter(
    (img) => img.approved && typeof img.storage_path === "string" && img.storage_path.trim().length > 0,
  );
  
  if (approvedImages.length === 0) return [];

  return sortVehicleImages(approvedImages).map((img) => ({
      id: img.id,
      url: buildStorageUrl(supabaseUrl, img),
      alt_text: img.alt_text || `${vehicleTitle} rental car image`,
    }));
}

/**
 * Resolves a list of GalleryImage objects for a vehicle.
 * Combines Supabase database images with standard and custom image fields,
 * and falls back to a category-specific stock photo placeholder if all fields are empty.
 */
export function getVehicleImages(vehicle: any): GalleryImage[] {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const title = vehicle.title || "Rental Car";
  
  // 1. Collect from database vehicle_images relation
  const dbImages = (vehicle.vehicle_images as FullImageRecord[]) || [];
  const galleryImages = resolveGalleryImages(supabaseUrl, dbImages, title);
  
  // 2. Collect other potential custom/standard fields defensively
  const rawUrls: string[] = [];
  if (typeof vehicle.featuredImage === "string" && vehicle.featuredImage.trim()) {
    rawUrls.push(vehicle.featuredImage);
  }
  if (typeof vehicle.image === "string" && vehicle.image.trim()) {
    rawUrls.push(vehicle.image);
  }
  if (typeof vehicle.thumbnail === "string" && vehicle.thumbnail.trim()) {
    rawUrls.push(vehicle.thumbnail);
  }
  
  if (Array.isArray(vehicle.images)) {
    vehicle.images.forEach((img: any) => {
      if (typeof img === "string" && img.trim()) {
        rawUrls.push(img);
      } else if (img && typeof img.url === "string" && img.url.trim()) {
        rawUrls.push(img.url);
      }
    });
  }
  
  if (Array.isArray(vehicle.gallery)) {
    vehicle.gallery.forEach((img: any) => {
      if (typeof img === "string" && img.trim()) {
        rawUrls.push(img);
      } else if (img && typeof img.url === "string" && img.url.trim()) {
        rawUrls.push(img.url);
      }
    });
  }
  
  const customImages: GalleryImage[] = rawUrls.map((url, index) => ({
    id: `custom-img-${index}`,
    url: normalizeVehicleImageUrl(url),
    alt_text: `${title} rental car image`,
  }));
  
  const combined = [...galleryImages, ...customImages];
  
  // 3. Fallback to category stock photo if completely empty
  if (combined.length === 0) {
    const fallbackUrl = getCategoryFallback(vehicle.category);
    return [
      {
        id: "fallback-category-stock",
        url: fallbackUrl,
        alt_text: `${title} placeholder stock image`,
      },
    ];
  }
  
  return combined;
}
