import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  buildPaginationSequence,
  buildVendorProfileHref,
  computeVendorPaginationMeta,
  VENDOR_FLEET_PAGE_SIZE,
} from "@/lib/vendor/fleet-pagination";

export interface VendorFleetPaginationProps {
  vendorSlug: string;
  currentPage: number;
  totalCount: number;
  pageSize?: number;
  extraSearchParams?: Record<string, string | string[] | undefined>;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";

/**
 * Determines whether a numbered page link in the desktop sequence should hide
 * on narrow mobile screens (<640px) to prevent horizontal overflow while keeping
 * ellipses intact and avoiding duplicate DOM anchors.
 */
function isHiddenOnCompactMobile(
  pageNumber: number,
  currentPage: number,
  totalPages: number,
): boolean {
  if (totalPages <= 5) return false;
  if (pageNumber === 1 || pageNumber === totalPages || pageNumber === currentPage) {
    return false;
  }
  // Keep direct anchor neighbor near page 1 / last page so no gap appears without an ellipsis
  if (currentPage <= 3 && pageNumber <= currentPage) return false;
  if (currentPage === 1 && pageNumber === 2) return false;
  if (currentPage >= totalPages - 2 && pageNumber >= currentPage) return false;
  if (currentPage === totalPages && pageNumber === totalPages - 1) return false;
  return true;
}

/**
 * Server-rendered, crawlable pagination navigation for public vendor fleet listings.
 * Renders real `<a href>` links via Next.js `<Link>`, hides automatically when `totalPages <= 1`,
 * and adapts cleanly down to 320px viewports without horizontal overflow or duplicate links.
 */
export function VendorFleetPagination({
  vendorSlug,
  currentPage,
  totalCount,
  pageSize = VENDOR_FLEET_PAGE_SIZE,
  extraSearchParams,
}: VendorFleetPaginationProps) {
  const meta = computeVendorPaginationMeta(totalCount, currentPage, pageSize);

  if (!meta.showPagination || meta.isOutOfRange) {
    return null;
  }

  const sequence = buildPaginationSequence(meta.page, meta.totalPages, {
    compact: false,
  });

  const previousHref = meta.hasPrevious
    ? buildVendorProfileHref(vendorSlug, meta.page - 1, extraSearchParams)
    : null;
  const nextHref = meta.hasNext
    ? buildVendorProfileHref(vendorSlug, meta.page + 1, extraSearchParams)
    : null;

  const navBtnBase = `inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card h-10 px-2.5 sm:px-4 text-sm font-semibold shadow-xs transition-colors ${FOCUS_RING}`;

  return (
    <div
      data-testid="vendor-fleet-pagination"
      className="mt-8 pt-6 border-t border-border flex flex-col items-center gap-4"
    >
      <p
        data-testid="vendor-fleet-pagination-summary"
        className="text-sm font-medium text-muted-foreground text-center"
      >
        Showing{" "}
        <span className="font-semibold text-foreground">
          {meta.rangeStart}–{meta.rangeEnd}
        </span>{" "}
        of{" "}
        <span className="font-semibold text-foreground">{meta.totalCount}</span>{" "}
        vehicle{meta.totalCount !== 1 ? "s" : ""}
      </p>

      <nav
        aria-label="Available fleet pagination"
        className="flex flex-wrap items-center justify-center gap-1 sm:gap-2 max-w-full"
      >
        {previousHref ? (
          <Link
            href={previousHref}
            aria-label="Previous page"
            className={`${navBtnBase} text-foreground hover:bg-muted`}
          >
            <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Prev</span>
            <span className="hidden sm:inline">Previous</span>
          </Link>
        ) : (
          <span
            aria-label="Previous page"
            aria-disabled="true"
            className={`${navBtnBase} text-muted-foreground opacity-45 cursor-not-allowed select-none`}
          >
            <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Prev</span>
            <span className="hidden sm:inline">Previous</span>
          </span>
        )}

        <div className="flex items-center gap-1 sm:gap-1.5">
          {sequence.map((item, index) => {
            if (item === "ellipsis") {
              return (
                <span
                  key={`ellipsis-${index}`}
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-6 sm:w-8 h-10 text-sm font-medium text-muted-foreground select-none"
                >
                  …
                </span>
              );
            }

            const isCurrent = item === meta.page;
            const href = buildVendorProfileHref(vendorSlug, item, extraSearchParams);
            const mobileVisibility = isHiddenOnCompactMobile(
              item,
              meta.page,
              meta.totalPages,
            )
              ? "hidden sm:inline-flex"
              : "inline-flex";

            if (isCurrent) {
              return (
                <Link
                  key={item}
                  href={href}
                  aria-label={`Page ${item}`}
                  aria-current="page"
                  className={`${mobileVisibility} items-center justify-center min-w-[36px] sm:min-w-10 h-10 px-2.5 sm:px-3 rounded-lg border border-primary bg-primary text-primary-foreground text-sm font-bold shadow-xs transition-colors ${FOCUS_RING}`}
                >
                  {item}
                </Link>
              );
            }

            return (
              <Link
                key={item}
                href={href}
                aria-label={`Page ${item}`}
                className={`${mobileVisibility} items-center justify-center min-w-[36px] sm:min-w-10 h-10 px-2.5 sm:px-3 rounded-lg border border-border bg-card text-foreground text-sm font-semibold hover:bg-muted transition-colors shadow-xs ${FOCUS_RING}`}
              >
                {item}
              </Link>
            );
          })}
        </div>

        {nextHref ? (
          <Link
            href={nextHref}
            aria-label="Next page"
            className={`${navBtnBase} text-foreground hover:bg-muted`}
          >
            <span>Next</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        ) : (
          <span
            aria-label="Next page"
            aria-disabled="true"
            className={`${navBtnBase} text-muted-foreground opacity-45 cursor-not-allowed select-none`}
          >
            <span>Next</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </span>
        )}
      </nav>
    </div>
  );
}
