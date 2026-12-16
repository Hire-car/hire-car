"use client";

/* eslint-disable react-hooks/set-state-in-effect */
import { useState, useEffect } from "react";
import Image, { type ImageProps } from "next/image";

const PLACEHOLDER_PATH_PATTERN = /(?:^|\/)(?:[^/?#]*-)?vehicle-placeholder\.jpg(?:[?#]|$)/i;

function VehicleSilhouette({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M36 62H24c-3.3 0-6-2.7-6-6v-7c0-3.8 2.4-7.1 6-8.4l26-9.1L78 14.5C82.4 11.6 87.6 10 92.9 10H148c6.7 0 13.2 2.2 18.5 6.2l22.8 17.3 25.4 5.5c5.4 1.2 9.3 6 9.3 11.5V56c0 3.3-2.7 6-6 6h-13"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M84 62h72"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M62 34h108l-15.5-11.8c-3.5-2.7-7.8-4.2-12.3-4.2H94.8c-3.6 0-7.2 1-10.3 2.9L62 34Z"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <circle cx="62" cy="64" r="15" stroke="currentColor" strokeWidth="4.5" />
      <circle cx="62" cy="64" r="6" fill="currentColor" />
      <circle cx="178" cy="64" r="15" stroke="currentColor" strokeWidth="4.5" />
      <circle cx="178" cy="64" r="6" fill="currentColor" />
    </svg>
  );
}

type ImageWithFallbackProps = ImageProps & {
  /** Render the clean white silhouette SVG instead of the static grey-slab placeholder JPEG. */
  cleanPlaceholder?: boolean;
};

/**
 * Drop-in replacement for next/image that renders the image's `alt`
 * description inside the white placeholder area when the image is missing,
 * points at the generic placeholder graphic (when `cleanPlaceholder` is true),
 * or fails to load.
 *
 * Per the Next.js 16 Image API, `onError` requires a Client Component to
 * serialize the callback, so this wrapper is marked "use client".
 *
 * The fallback is positioned with `absolute inset-0` so it fills the same
 * box as a `fill` image (whose parent is already position: relative).
 *
 * @validates Requirements 12.5
 */
export function ImageWithFallback({
  alt,
  onError,
  src,
  cleanPlaceholder = false,
  ...props
}: ImageWithFallbackProps) {
  const [errored, setErrored] = useState(false);
  const trimmedSrc = typeof src === "string" ? src.trim() : src;
  const isEmptySrc = typeof trimmedSrc === "string" && trimmedSrc.length === 0;
  const isPlaceholderSrc =
    cleanPlaceholder &&
    typeof trimmedSrc === "string" &&
    PLACEHOLDER_PATH_PATTERN.test(trimmedSrc);
  const isLocal = typeof trimmedSrc === "string" && trimmedSrc.startsWith("/") && !trimmedSrc.startsWith("//");
  const isDirectStorage =
    typeof trimmedSrc === "string" &&
    (trimmedSrc.includes("127.0.0.1") ||
      trimmedSrc.includes("localhost") ||
      (trimmedSrc.includes("/storage/v1/object/public/") &&
        process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORMATIONS !== "true"));

  // Reset the error state if the source changes (e.g. gallery navigation),
  // so a previously-broken image doesn't keep showing the fallback.
  useEffect(() => {
    setErrored(false);
  }, [trimmedSrc]);

  if (errored || isEmptySrc || isPlaceholderSrc) {
    const showFallbackText = errored || isEmptySrc;
    return (
      <div
        role="img"
        aria-label={typeof alt === "string" ? alt : undefined}
        className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 overflow-hidden bg-white p-2 text-center text-slate-400"
      >
        <VehicleSilhouette className="w-[58%] max-w-[190px] min-w-[36px] h-auto shrink-0 text-slate-300" />
        {showFallbackText && typeof alt === "string" && alt.length > 0 && (
          <span className="line-clamp-1 max-w-[85%] text-[10px] sm:text-[11px] font-medium leading-tight text-slate-400">
            {alt}
          </span>
        )}
      </div>
    );
  }

  return (
    <Image
      src={trimmedSrc}
      alt={alt}
      unoptimized={isLocal || isDirectStorage || props.unoptimized}
      onError={(event) => {
        setErrored(true);
        onError?.(event);
      }}
      {...props}
    />
  );
}
