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

  // Rewrite Supabase public Storage URLs to the image transformation endpoint
  // ONLY when explicitly enabled (Supabase Pro+ plans). On Free-tier projects,
  // `/storage/v1/render/image/public/` is disabled and returns HTTP 403/400, so
  // serve `/storage/v1/object/public/` directly and rely on `object-contain` CSS.
  if (src.includes("/storage/v1/object/public/")) {
    if (process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS === "true") {
      try {
        const url = new URL(src);
        url.pathname = url.pathname.replace(
          "/storage/v1/object/public/",
          "/storage/v1/render/image/public/"
        );
        url.searchParams.set("width", width.toString());
        url.searchParams.set("resize", "contain");
        if (quality) url.searchParams.set("quality", quality.toString());
        return url.href;
      } catch {
        return src;
      }
    }
    return src;
  }

  // Optimize Unsplash images natively via Imgix
  if (src.includes("images.unsplash.com")) {
    try {
      const url = new URL(src);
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
    
    // For absolute URLs not caught above, just append width
    const url = new URL(src);
    url.searchParams.set("w", width.toString());
    if (quality) url.searchParams.set("q", quality.toString());
    return url.href;
  } catch {
    return src;
  }
}
