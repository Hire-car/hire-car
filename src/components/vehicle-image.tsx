import type { ImageProps } from "next/image";
import { ImageWithFallback } from "@/components/image-with-fallback";
import { cn } from "@/lib/utils";

export const VEHICLE_IMAGE_CONTAINER_CLASS = "relative overflow-hidden bg-white";
export const VEHICLE_IMAGE_FIT_CLASS = "object-contain object-center";

const FORBIDDEN_FIT_OR_ZOOM_TOKEN = /^(?:[a-z0-9-]+:)*(?:object-(?:cover|fill|none|scale-down)|group-hover:scale-\S+)$/i;

/**
 * Normalizes vehicle photograph class names so full-vehicle containment is never
 * overridden by crop or hover-zoom utilities across public, vendor, or admin views.
 */
export function sanitizeVehicleImageClassName(className?: string): string {
  const safeTokens = (className ?? "")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !FORBIDDEN_FIT_OR_ZOOM_TOKEN.test(token));

  return cn(VEHICLE_IMAGE_FIT_CLASS, safeTokens.join(" "));
}

/**
 * Unified vehicle photo renderer with neutral white framing, `object-contain`,
 * centered alignment, and graceful fallback via `ImageWithFallback`.
 */
export function VehicleImage({
  className,
  alt,
  cleanPlaceholder,
  ...props
}: ImageProps & { cleanPlaceholder?: boolean }) {
  return (
    <ImageWithFallback
      {...props}
      alt={alt}
      cleanPlaceholder={cleanPlaceholder}
      className={sanitizeVehicleImageClassName(className)}
    />
  );
}
