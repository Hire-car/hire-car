export default function customImageLoader({
  src,
  width,
  quality,
}: {
  src: string;
  width: number;
  quality?: number;
}) {
  // Bypass rewriting for signed Supabase Storage URLs (preserves valid HMAC signatures and tokens)
  if (src.includes("/storage/v1/object/sign/") || src.includes("/storage/v1/object/authenticated/")) {
    return src;
  }

  // Bypass rewriting for client-generated blob/data URLs
  if (src.startsWith("blob:") || src.startsWith("data:")) {
    return src;
  }

  // Bypass transformation for local Supabase emulator instances (which do not run imgproxy)
  if (src.includes("127.0.0.1") || src.includes("localhost")) {
    return src;
  }

  // Normalize Supabase Storage public & render URLs so vehicle images never arrive pre-cropped.
  // Rewriting `/object/public/` -> `/render/image/public/` is gated on Pro+ image transformations.
  if (
    src.includes("/storage/v1/object/public/") ||
    src.includes("/storage/v1/render/image/public/")
  ) {
    try {
      const url = new URL(src);
      if (process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS === "true") {
        url.pathname = url.pathname.replace(
          "/storage/v1/object/public/",
          "/storage/v1/render/image/public/"
        );
        url.searchParams.set("width", width.toString());
        url.searchParams.set("resize", "contain");
        url.searchParams.delete("fit");
        url.searchParams.delete("crop");
        if (quality) url.searchParams.set("quality", quality.toString());
        return url.href;
      }

      if (
        url.pathname.includes("/storage/v1/render/image/public/") ||
        url.searchParams.size > 0
      ) {
        url.pathname = url.pathname.replace(
          "/storage/v1/render/image/public/",
          "/storage/v1/object/public/"
        );
        ["width", "height", "resize", "quality", "format", "fit", "crop"].forEach((param) => {
          url.searchParams.delete(param);
        });
        return url.href;
      }

      return src;
    } catch {
      return src;
    }
  }

  // Optimize Unsplash images natively via Imgix without cropping
  if (src.includes("images.unsplash.com")) {
    try {
      const url = new URL(src);
      const fit = url.searchParams.get("fit");
      if (fit && fit !== "max") {
        url.searchParams.set("fit", "max");
      }
      url.searchParams.delete("crop");
      url.searchParams.set("w", width.toString());
      if (quality) url.searchParams.set("q", quality.toString());
      url.searchParams.set("auto", "format,compress");
      return url.href;
    } catch {
      return src;
    }
  }

  // Fallback for local assets (served directly from /public without broken /_next/image endpoint)
  if (src.startsWith("/") && !src.startsWith("//")) {
    return src;
  }

  try {
    // For absolute URLs not caught above, preserve aspect ratio and append width
    const url = new URL(src);
    const existingResize = url.searchParams.get("resize");
    if (existingResize && existingResize !== "contain") {
      url.searchParams.set("resize", "contain");
    }
    const existingFit = url.searchParams.get("fit");
    if (existingFit && existingFit !== "contain" && existingFit !== "scale-down") {
      url.searchParams.set("fit", "contain");
    }
    url.searchParams.set("w", width.toString());
    if (quality) url.searchParams.set("q", quality.toString());
    return url.href;
  } catch {
    return src;
  }
}
