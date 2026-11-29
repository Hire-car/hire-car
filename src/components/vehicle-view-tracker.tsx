"use client";

import { useEffect, useRef } from "react";

/**
 * Client-side view tracker:
 * Records vehicle views asynchronously only when viewed by real human browsers with JS enabled.
 * Excludes headless bots, scrapers, and search engine crawlers from triggering serverless compute
 * or incrementing view counters.
 */
export function VehicleViewTracker({ vehicleId }: { vehicleId: string }) {
  const trackedRef = useRef(false);

  useEffect(() => {
    if (!vehicleId || trackedRef.current) return;
    trackedRef.current = true;

    try {
      fetch(`/api/vehicles/${vehicleId}/view`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      }).catch(() => {
        // Silently catch background tracking failures
      });
    } catch {
      // Ignore
    }
  }, [vehicleId]);

  return null;
}
