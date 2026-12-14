"use client";

import { ErrorState } from "@/components/error-state";

export default function AdminBranchVehiclesError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      title="Failed to load branch vehicles"
      message="We couldn't load this branch's vehicle listings. Please try again."
      onRetry={reset}
    />
  );
}
