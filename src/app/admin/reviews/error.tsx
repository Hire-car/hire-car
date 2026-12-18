"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/error-state";

export default function AdminReviewsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[AdminReviewsError]", error);
  }, [error]);

  return (
    <ErrorState
      title="Failed to load reviews"
      message="We couldn't load the reviews data. Please try again."
      onRetry={reset}
    />
  );
}
