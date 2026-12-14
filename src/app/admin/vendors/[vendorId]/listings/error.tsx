"use client";

import { ErrorState } from "@/components/error-state";

export default function AdminVendorListingsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      title="Failed to load vendor fleet"
      message="We couldn't load the vendor's vehicle listings. Please try again."
      onRetry={reset}
    />
  );
}
