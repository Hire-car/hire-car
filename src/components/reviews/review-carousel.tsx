"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { motion, useReducedMotion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Star, ShieldCheck } from "lucide-react";
import type { PublicReviewItem } from "@/lib/data/reviews";

export interface ReviewCarouselProps {
  reviews: PublicReviewItem[];
  heading?: string;
  subheading?: string;
  averageRating?: number | null;
  totalCount?: number;
  autoplayIntervalMs?: number;
  maxDesktopColumns?: 2 | 3;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatReviewDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function ReviewAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        width={48}
        height={48}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-12 w-12 shrink-0 rounded-full object-cover border border-slate-200 bg-slate-100"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white"
    >
      {getInitials(name)}
    </div>
  );
}

function PublicReviewCard({ review }: { review: PublicReviewItem }) {
  const formattedDate = formatReviewDate(review.reviewDate);
  const clampedRating = Math.min(5, Math.max(1, Math.round(review.rating)));

  return (
    <article
      data-testid="public-review-card"
      className="flex h-full flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs transition-shadow hover:shadow-md"
    >
      <div>
        {/* Top Row: Avatar + 5 Black Stars */}
        <div className="flex items-start gap-3.5">
          <ReviewAvatar name={review.customerName} avatarUrl={review.reviewerAvatarUrl} />
          <div className="min-w-0 flex-1 pt-0.5">
            <div
              className="flex items-center gap-0.5"
              role="img"
              aria-label={`${clampedRating} out of 5 stars`}
            >
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  fill={star <= clampedRating ? "#0f172a" : "none"}
                  stroke={star <= clampedRating ? "#0f172a" : "#cbd5e1"}
                  strokeWidth={1.75}
                  className="h-4 w-4"
                  aria-hidden="true"
                />
              ))}
            </div>

            {/* Vehicle or Vendor Accent Link */}
            <div className="mt-1.5">
              {review.vehicleTitle && review.vehicleSlug ? (
                <Link
                  href={`/cars/${review.vehicleSlug}`}
                  style={{ color: "#6d28d9" }}
                  className="block truncate text-sm font-bold text-purple-700 hover:underline transition-colors"
                >
                  {review.vehicleTitle}
                </Link>
              ) : (
                <Link
                  href={`/vendors/${review.vendorSlug}`}
                  style={{ color: "#6d28d9" }}
                  className="block truncate text-sm font-bold text-purple-700 hover:underline transition-colors"
                >
                  {review.vendorName}
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Review Text (2–4 lines) */}
        <p className="mt-4 line-clamp-4 text-sm leading-relaxed text-slate-700">
          {review.body}
        </p>
      </div>

      {/* Footer: Bold Name, Date, Honest Verification Indicator */}
      <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-950">{review.customerName}</p>
          {formattedDate && (
            <time
              dateTime={review.reviewDate}
              className="block text-xs text-slate-500 whitespace-nowrap"
            >
              {formattedDate}
            </time>
          )}
        </div>

        {review.isVerified && (
          <span
            data-testid="verified-review-badge"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap"
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Verified booking
          </span>
        )}
      </div>
    </article>
  );
}

export function ReviewCarousel({
  reviews,
  heading = "Recent reviews",
  subheading,
  averageRating,
  totalCount,
  autoplayIntervalMs = 5000,
  maxDesktopColumns = 3,
}: ReviewCarouselProps) {
  const prefersReducedMotion = useReducedMotion();
  const [startIndex, setStartIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [isPaused, setIsPaused] = useState(false);
  const [visibleCount, setVisibleCount] = useState<number>(maxDesktopColumns);
  const touchStartXRef = useRef<number | null>(null);

  // Responsive card count: 1 mobile, 2 tablet, 2 or 3 desktop
  useEffect(() => {
    const updateCount = () => {
      const w = window.innerWidth;
      if (w < 640) setVisibleCount(1);
      else if (w < 1024) setVisibleCount(2);
      else setVisibleCount(maxDesktopColumns);
    };
    updateCount();
    window.addEventListener("resize", updateCount, { passive: true });
    return () => window.removeEventListener("resize", updateCount);
  }, [maxDesktopColumns]);

  const total = reviews.length;
  const canNavigate = total > 1;
  const effectiveVisible = Math.min(visibleCount, Math.max(1, total));

  const goNext = useCallback(() => {
    if (total <= 1) return;
    setDirection(1);
    setStartIndex((prev) => (prev + 1) % total);
  }, [total]);

  const goPrev = useCallback(() => {
    if (total <= 1) return;
    setDirection(-1);
    setStartIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  // Smooth right-to-left autoplay; paused on hover/focus or prefers-reduced-motion
  useEffect(() => {
    if (prefersReducedMotion || isPaused || total <= effectiveVisible) {
      return;
    }
    const timer = setInterval(() => {
      goNext();
    }, autoplayIntervalMs);
    return () => clearInterval(timer);
  }, [prefersReducedMotion, isPaused, total, effectiveVisible, autoplayIntervalMs, goNext]);

  if (total === 0) {
    return null;
  }

  const displayedReviews: PublicReviewItem[] = [];
  for (let i = 0; i < effectiveVisible; i++) {
    displayedReviews.push(reviews[(startIndex + i) % total]);
  }

  const displayCount = totalCount ?? total;
  const displayAverage =
    averageRating !== undefined
      ? averageRating
      : Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / total) * 10) / 10;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goNext();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goPrev();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) > 40) {
      if (delta < 0) goNext();
      else goPrev();
    }
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={heading}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      data-testid="review-carousel"
      data-reduced-motion={prefersReducedMotion ? "true" : "false"}
      className="w-full overflow-hidden focus:outline-none"
    >
      {/* Header Row: Title + Aggregate Rating + Top-Right Chevron Controls */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              {heading}
            </h2>
            {displayAverage !== null && displayCount > 0 && (
              <div
                data-testid="carousel-aggregate-rating"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm font-bold text-slate-900 shadow-2xs"
              >
                <Star
                  fill="#0f172a"
                  stroke="#0f172a"
                  strokeWidth={1.75}
                  className="h-4 w-4"
                  aria-hidden="true"
                />
                <span>{displayAverage.toFixed(1)}</span>
                <span className="font-normal text-slate-500">
                  ({displayCount} review{displayCount === 1 ? "" : "s"})
                </span>
              </div>
            )}
          </div>
          {subheading && (
            <p className="mt-1.5 text-sm sm:text-base text-slate-600">{subheading}</p>
          )}
        </div>

        {canNavigate && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous reviews"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea580c] transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next reviews"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea580c] transition-colors cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Cards Viewport */}
      <div
        className="overflow-hidden"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${startIndex}-${effectiveVisible}`}
            initial={
              prefersReducedMotion
                ? false
                : { opacity: 0, x: direction > 0 ? 28 : -28 }
            }
            animate={{ opacity: 1, x: 0 }}
            exit={
              prefersReducedMotion
                ? undefined
                : { opacity: 0, x: direction > 0 ? -28 : 28 }
            }
            transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: "easeOut" }}
            className={`grid grid-cols-1 gap-5 sm:grid-cols-2 ${
              maxDesktopColumns === 3 ? "lg:grid-cols-3" : ""
            } items-stretch`}
          >
            {displayedReviews.map((review) => (
              <div key={review.id} className="h-full min-w-0">
                <PublicReviewCard review={review} />
              </div>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
