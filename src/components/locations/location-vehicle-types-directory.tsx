"use client";

import { useState } from "react";
import Link from "next/link";
import type { LocationVehicleTypeItem } from "@/lib/locations/vehicle-types-directory";

export interface LocationVehicleTypesDirectoryProps {
  displayCity: string;
  items: LocationVehicleTypeItem[];
  initialVisibleCount?: number;
}

const DEFAULT_INITIAL_VISIBLE_COUNT = 10;

/**
 * Turo-inspired, inventory-gated Vehicle Types directory for city location pages.
 *
 * - Renders ONLY categories backed by eligible public inventory in the current city.
 * - All eligible links are rendered in server-side HTML inside a semantic
 *   `<nav aria-label="..."><ul><li><a>` landmark so Googlebot discovers every
 *   destination without requiring client-side interaction.
 * - Progressive disclosure (`Show more` / `Show less`) appears only when
 *   `items.length > initialVisibleCount`.
 */
export function LocationVehicleTypesDirectory({
  displayCity,
  items,
  initialVisibleCount = DEFAULT_INITIAL_VISIBLE_COUNT,
}: LocationVehicleTypesDirectoryProps) {
  const [expanded, setExpanded] = useState(false);

  if (!items || items.length === 0) {
    return null;
  }

  const safeLimit = Math.max(1, initialVisibleCount);
  const hasOverflow = items.length > safeLimit;

  return (
    <section
      aria-labelledby="location-vehicle-types-heading"
      data-testid="location-vehicle-types-directory"
      className="bg-white border-t border-slate-200 py-12 px-4 sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-7xl">
        <div className="border-b border-slate-200 mb-6">
          <h2
            id="location-vehicle-types-heading"
            className="inline-block border-b-2 border-[#ea580c] pb-2.5 text-sm sm:text-base font-extrabold uppercase tracking-wider text-slate-950"
          >
            Vehicle Types in {displayCity}
          </h2>
        </div>

        <nav aria-label={`Vehicle types in ${displayCity}`}>
          <ul
            data-testid="location-vehicle-types-list"
            className="grid grid-cols-1 min-[390px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-1.5 md:gap-y-3"
          >
            {items.map((item, index) => {
              const isCollapsedItem = hasOverflow && !expanded && index >= safeLimit;
              return (
                <li
                  key={item.categorySlug}
                  hidden={isCollapsedItem}
                  className={isCollapsedItem ? "hidden" : "min-w-0"}
                >
                  <Link
                    href={item.href}
                    className="inline-flex min-h-[44px] md:min-h-0 w-full items-center py-1.5 md:py-0.5 text-sm font-medium text-slate-700 hover:text-[#c04505] hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c04505] focus-visible:rounded-sm transition-colors break-words"
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {hasOverflow && (
          <div className="mt-5">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              data-testid="location-vehicle-types-toggle"
              className="inline-flex min-h-[44px] md:min-h-0 items-center py-1.5 text-sm font-semibold text-slate-900 underline decoration-slate-300 underline-offset-4 hover:text-[#c04505] hover:decoration-[#c04505] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c04505] focus-visible:rounded-sm transition-colors cursor-pointer"
            >
              {expanded ? "Show less" : "Show more"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
