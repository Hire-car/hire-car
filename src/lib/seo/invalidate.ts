import { revalidatePath } from "next/cache";
import { safeInvalidateTag } from "@/lib/cache/safe-cache";
import { categoryToSlug } from "./categories";
import { cityToSlug } from "./slugs";

export type PseoInvalidationInput = {
  city?: string | null;
  category?: string | null;
  vehicleSlug?: string | null;
  make?: string | null;
  vendorSlug?: string | null;
};

export async function invalidatePseo(input: PseoInvalidationInput = {}) {
  // Purge path caches
  revalidatePath("/locations");
  revalidatePath("/");
  revalidatePath("/search");
  revalidatePath("/vendors");
  revalidatePath("/vendors/[slug]", "page");

  if (input.vendorSlug) {
    revalidatePath(`/vendors/${input.vendorSlug}`);
  }

  if (input.city) {
    const citySlug = cityToSlug(input.city);
    revalidatePath(`/locations/${citySlug}`);
    revalidatePath(`/locations/${citySlug}/suburbs/[suburb]`, "page");
    revalidatePath(`/locations/${citySlug}/suburbs/[suburb]/[category]`, "page");
    if (input.category) {
      revalidatePath(`/locations/${citySlug}/${categoryToSlug(input.category)}`);
    }
    if (input.make) {
      revalidatePath(`/locations/${citySlug}/${input.make.toLowerCase().replace(/\s+/g, "-")}`);
    }
  }

  if (input.category) {
    revalidatePath(`/categories/${categoryToSlug(input.category)}`);
  }

  if (input.vehicleSlug) {
    revalidatePath(`/cars/${input.vehicleSlug}`);
  }

  revalidatePath("/sitemap.xml");
  revalidatePath("/sitemap/0.xml");
  revalidatePath("/sitemap/1.xml");
  revalidatePath("/sitemap/2.xml");

  // Purge data cache tags (Next 16 updateTag + 2-arg revalidateTag(..., "max"))
  safeInvalidateTag("vehicles");
  safeInvalidateTag("branches");
  safeInvalidateTag("seo-discovery");
  safeInvalidateTag("public");
  safeInvalidateTag("featured");
  safeInvalidateTag("stats");
  safeInvalidateTag("vendors");
}

export async function invalidateBlog(slug?: string) {
  revalidatePath("/blog");
  if (slug) {
    revalidatePath(`/blog/${slug}`);
  }
  revalidatePath("/sitemap.xml");
  revalidatePath("/sitemap/0.xml");

  // Purge data cache tag for blog
  safeInvalidateTag("blog");
}

/** Resolve branch city from branch id for invalidation hooks. */
export async function getBranchCityForInvalidation(
  supabase: ReturnType<typeof import("@/lib/supabase/admin").createAdminClient>,
  branchId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("branches")
    .select("city")
    .eq("id", branchId)
    .maybeSingle();
  return data?.city ?? null;
}