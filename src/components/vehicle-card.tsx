import Link from "next/link";
import { VehicleImage } from "@/components/vehicle-image";
import { normalizeVehicleImageUrl } from "@/lib/image-utils";
import { MapPin, ArrowRight, CalendarDays, Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { SavedVehicleButton } from "@/components/saved-vehicle-button";
import type { Vehicle } from "@/lib/types";

interface VehicleCardProps {
  vehicle: Vehicle;
  priority?: boolean;
  variant?: "default" | "compact" | "featured" | "grid" | "list";
  saved?: boolean;
  /** Optional query string (e.g. "?pickup=2026-12-15&return=2026-12-18&location=Saint+Marys") */
  enquiryQuery?: string;
}

function isValidRate(rate: number | null | undefined): rate is number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0;
}

function formatAudWhole(rate: number): string {
  return `$${Math.round(rate)}`;
}

export interface VehicleCardImageFrameProps {
  src: string;
  alt: string;
  detailHref: string;
  priority: boolean;
  sizes: string;
  containerClassName: string;
  vehicleId?: string;
  saved?: boolean;
  showSaveButton?: boolean;
  asLink?: boolean;
}

/** Shared full-bleed white `aspect-[7/5]` image header across all VehicleCard variants. */
export function VehicleCardImageFrame({
  src,
  alt,
  detailHref,
  priority,
  sizes,
  containerClassName,
  vehicleId,
  saved = false,
  showSaveButton = false,
  asLink = true,
}: VehicleCardImageFrameProps) {
  const imageNode = (
    <VehicleImage
      src={src}
      alt={alt}
      fill
      priority={priority}
      fetchPriority={priority ? "high" : "auto"}
      sizes={sizes}
      cleanPlaceholder
      className="object-contain object-center"
    />
  );

  return (
    <div
      data-testid="vehicle-card-image-frame"
      className={`relative aspect-[7/5] shrink-0 overflow-hidden bg-white ${containerClassName}`}
    >
      {asLink ? (
        <Link href={detailHref} className="relative block w-full h-full z-10" aria-label={alt}>
          {imageNode}
        </Link>
      ) : (
        <div className="relative w-full h-full">{imageNode}</div>
      )}
      {showSaveButton && vehicleId && (
        <div className="absolute top-3 right-3 z-20">
          <SavedVehicleButton
            vehicleId={vehicleId}
            initialSaved={saved}
            className="!h-9 !w-9 !min-h-0 !min-w-0 bg-white/95 border-slate-200/80 shadow-sm"
          />
        </div>
      )}
    </div>
  );
}

export function VehicleCard({
  vehicle,
  priority = false,
  variant = "default",
  saved = false,
  enquiryQuery = "",
}: VehicleCardProps) {
  const displayTitle =
    vehicle.title ||
    [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ");
  const locationPrimary = vehicle.suburb?.trim() || vehicle.city?.trim() || "";
  const locationLabel = [locationPrimary, vehicle.state?.trim()]
    .filter(Boolean)
    .join(", ");
  const hasDailyRate = isValidRate(vehicle.pricePerDayAud);
  const hasOfferPrice =
    hasDailyRate &&
    isValidRate(vehicle.offerPriceAud) &&
    vehicle.offerPriceAud < vehicle.pricePerDayAud;
  const effectiveDailyRate = hasOfferPrice
    ? vehicle.offerPriceAud!
    : vehicle.pricePerDayAud;
  const hasWeeklyRate = isValidRate(vehicle.weeklyRateAud);
  const showNoHiddenFeesBadge = vehicle.noHiddenFees === true;
  const safeImageUrl = normalizeVehicleImageUrl(vehicle.imageUrl ?? "");
  const detailHref = `/cars/${vehicle.slug}${enquiryQuery}`;
  const availabilityHref = `/cars/${vehicle.slug}${enquiryQuery}#enquiry-section`;

  if (variant === "compact") {
    return (
      <Card
        variant="interactive"
        data-vehicle-id={vehicle.id}
        className="flex-row p-0 gap-0 card-lift border-slate-200/80 shadow-xs overflow-hidden bg-white relative group"
      >
        <VehicleCardImageFrame
          src={safeImageUrl}
          alt={displayTitle}
          detailHref={detailHref}
          priority={priority}
          sizes="144px"
          containerClassName="w-36 rounded-none"
          asLink={false}
        />
        <CardContent className="flex-1 min-w-0 py-3 px-4 flex flex-col justify-between">
          <div>
            <Link
              href={detailHref}
              className="font-bold tracking-tight text-slate-900 hover:text-[#ea580c] transition-colors truncate block text-sm sm:text-base"
            >
              {displayTitle}
            </Link>
            {locationLabel && (
              <div className="flex items-center gap-1 mt-1 text-xs text-slate-500">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{locationLabel}</span>
              </div>
            )}
          </div>
          <div
            data-testid="pricing-row"
            className="grid grid-cols-2 gap-1.5 mt-2.5"
          >
            {hasDailyRate ? (
              <span
                data-testid="daily-rate-badge"
                className="inline-flex items-baseline justify-center gap-1 rounded-md bg-[#EFF4FA] border border-slate-200/70 px-1.5 py-1 text-slate-900 min-w-0 whitespace-nowrap"
              >
                {hasOfferPrice && (
                  <span className="text-[10px] font-semibold text-slate-400 line-through">
                    {formatAudWhole(vehicle.pricePerDayAud)}
                  </span>
                )}
                <strong className="text-xs font-extrabold">
                  {formatAudWhole(effectiveDailyRate)}
                </strong>
                <span className="text-[10px] font-medium text-slate-500">/day</span>
              </span>
            ) : (
              <span
                data-testid="daily-rate-missing"
                className="inline-flex items-center justify-center rounded-md bg-slate-50 border border-slate-200/80 px-1.5 py-1 text-[10px] font-medium text-slate-500 text-center min-w-0 truncate"
              >
                Daily: Not provided
              </span>
            )}

            {hasWeeklyRate ? (
              <span
                data-testid="weekly-rate-badge"
                className="inline-flex items-baseline justify-center gap-1 rounded-md bg-[#FFF3EB] border border-orange-200/70 px-1.5 py-1 text-slate-900 min-w-0 whitespace-nowrap"
              >
                <strong className="text-xs font-extrabold">
                  {formatAudWhole(vehicle.weeklyRateAud!)}
                </strong>
                <span className="text-[10px] font-medium text-slate-600">/week</span>
              </span>
            ) : (
              <span
                data-testid="weekly-rate-missing"
                className="inline-flex items-center justify-center rounded-md bg-slate-50 border border-slate-200/80 px-1.5 py-1 text-[10px] font-medium text-slate-500 text-center min-w-0 truncate"
              >
                Weekly: Not provided
              </span>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (variant === "list") {
    return (
      <article
        data-vehicle-id={vehicle.id}
        className="w-full bg-white rounded-2xl border border-slate-200/90 shadow-xs hover:shadow-md hover:border-[#ea580c]/30 transition-all duration-200 overflow-hidden flex flex-col sm:flex-row"
      >
        {/* Image (shared full-bleed white aspect-[7/5] container, no grey inset) */}
        <VehicleCardImageFrame
          src={safeImageUrl}
          alt={displayTitle}
          detailHref={detailHref}
          priority={priority}
          sizes="(max-width: 640px) 100vw, 288px"
          containerClassName="w-full sm:w-72 border-b sm:border-b-0 sm:border-r border-slate-100"
          vehicleId={vehicle.id}
          saved={saved}
          showSaveButton
        />

        {/* Details & Pricing */}
        <div className="flex-1 min-w-0 p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div
              data-testid="pricing-row"
              className="grid grid-cols-2 sm:inline-grid sm:grid-cols-2 gap-2"
            >
              {hasDailyRate ? (
                <div
                  data-testid="daily-rate-badge"
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#EFF4FA] border border-slate-200/60 px-2.5 py-1.5 min-w-0 whitespace-nowrap"
                >
                  <CalendarDays
                    className="h-3.5 w-3.5 text-[#2563EB] shrink-0"
                    aria-hidden="true"
                  />
                  {hasOfferPrice && (
                    <span className="text-xs font-semibold text-slate-400 line-through leading-none">
                      {formatAudWhole(vehicle.pricePerDayAud)}
                    </span>
                  )}
                  <span className="text-sm sm:text-base font-extrabold text-slate-950 leading-none">
                    {formatAudWhole(effectiveDailyRate)}
                  </span>
                  <span className="text-[11px] sm:text-xs font-medium text-slate-500">
                    /day
                  </span>
                </div>
              ) : (
                <div
                  data-testid="daily-rate-missing"
                  className="flex items-center justify-center gap-1 rounded-lg bg-slate-50 border border-slate-200/80 px-2 py-1.5 text-[11px] font-medium text-slate-500 min-w-0 whitespace-nowrap"
                >
                  <span className="truncate">Daily: Not provided</span>
                </div>
              )}

              {hasWeeklyRate ? (
                <div
                  data-testid="weekly-rate-badge"
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#FFF3EB] border border-orange-200/60 px-2.5 py-1.5 min-w-0 whitespace-nowrap"
                >
                  <CalendarDays
                    className="h-3.5 w-3.5 text-[#ea580c] shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-sm sm:text-base font-extrabold text-slate-950 leading-none">
                    {formatAudWhole(vehicle.weeklyRateAud!)}
                  </span>
                  <span className="text-[11px] sm:text-xs font-medium text-slate-600">
                    /week
                  </span>
                </div>
              ) : (
                <div
                  data-testid="weekly-rate-missing"
                  className="flex items-center justify-center gap-1 rounded-lg bg-slate-50 border border-slate-200/80 px-2 py-1.5 text-[11px] font-medium text-slate-500 min-w-0 whitespace-nowrap"
                >
                  <span className="truncate">Weekly: Not provided</span>
                </div>
              )}
            </div>

            <Link href={detailHref} className="block">
              <div className="text-sm sm:text-base font-bold leading-snug tracking-tight text-slate-950 hover:text-[#ea580c] transition-colors truncate">
                {displayTitle}
              </div>
            </Link>

            {locationLabel && (
              <div className="flex items-center gap-1.5 text-sm text-slate-600">
                <MapPin className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{locationLabel}</span>
              </div>
            )}

            {showNoHiddenFeesBadge && (
              <div>
                <span
                  data-testid="no-hidden-fees-badge"
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                >
                  <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                  No hidden fees
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end pt-1">
            <Link
              href={availabilityHref}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-colors group/btn"
            >
              Check Availability
              <ArrowRight className="h-4 w-4 transition-transform group-hover/btn:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </article>
    );
  }

  // Reference Image 3 Marketplace Vehicle Card (default / grid / featured)
  return (
    <article
      data-vehicle-id={vehicle.id}
      className="min-w-0 w-full h-full bg-white rounded-2xl border border-slate-200/90 shadow-xs hover:shadow-lg hover:border-[#ea580c]/30 transition-all duration-200 group flex flex-col overflow-hidden"
    >
      {/* 1. Full-Bleed White Vehicle Image Header (aspect-[7/5], zero inner padding) */}
      <VehicleCardImageFrame
        src={safeImageUrl}
        alt={displayTitle}
        detailHref={detailHref}
        priority={priority}
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1280px) 34vw, 26vw"
        containerClassName="w-full"
        vehicleId={vehicle.id}
        saved={saved}
        showSaveButton
      />

      {/* 2. Card Body: Daily/Weekly Pricing on ONE Horizontal Row, Vehicle Name, Location, CTA */}
      <div className="flex flex-1 flex-col px-3.5 pb-3.5 pt-2 bg-white">
        {/* Daily & Weekly Rate Badges — ALWAYS side by side in 2 equal-width columns */}
        <div
          data-testid="pricing-row"
          className="grid grid-cols-2 gap-1.5 sm:gap-2 mb-3 items-stretch"
        >
          {hasDailyRate ? (
            <div
              data-testid="daily-rate-badge"
              className="flex items-center justify-center gap-1 rounded-lg bg-[#EFF4FA] border border-slate-200/60 px-2 py-1.5 min-w-0 min-h-[34px] overflow-hidden whitespace-nowrap"
            >
              <CalendarDays
                className="h-3.5 w-3.5 text-[#2563EB] shrink-0"
                aria-hidden="true"
              />
              {hasOfferPrice && (
                <span className="text-[11px] font-semibold text-slate-400 line-through leading-none shrink-0">
                  {formatAudWhole(vehicle.pricePerDayAud)}
                </span>
              )}
              <span className="text-[13px] sm:text-[15px] font-extrabold text-slate-950 leading-none">
                {formatAudWhole(effectiveDailyRate)}
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 shrink-0">
                /day
              </span>
            </div>
          ) : (
            <div
              data-testid="daily-rate-missing"
              className="flex items-center justify-center rounded-lg bg-slate-50 border border-slate-200/80 px-1.5 py-1.5 min-w-0 min-h-[34px] overflow-hidden text-[10px] sm:text-[11px] font-medium text-slate-500 text-center"
            >
              <span className="truncate">Daily: Not provided</span>
            </div>
          )}

          {hasWeeklyRate ? (
            <div
              data-testid="weekly-rate-badge"
              className="flex items-center justify-center gap-1 rounded-lg bg-[#FFF3EB] border border-orange-200/60 px-2 py-1.5 min-w-0 min-h-[34px] overflow-hidden whitespace-nowrap"
            >
              <CalendarDays
                className="h-3.5 w-3.5 text-[#ea580c] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[13px] sm:text-[15px] font-extrabold text-slate-950 leading-none">
                {formatAudWhole(vehicle.weeklyRateAud!)}
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-600 shrink-0">
                /week
              </span>
            </div>
          ) : (
            <div
              data-testid="weekly-rate-missing"
              className="flex items-center justify-center rounded-lg bg-slate-50 border border-slate-200/80 px-1.5 py-1.5 min-w-0 min-h-[34px] overflow-hidden text-[10px] sm:text-[11px] font-medium text-slate-500 text-center"
            >
              <span className="truncate">Weekly: Not provided</span>
            </div>
          )}
        </div>

        {/* Vehicle Title (Year + Make + Model) */}
        <Link href={detailHref} className="block">
          <div className="text-sm sm:text-base font-bold leading-snug tracking-tight text-slate-950 hover:text-[#ea580c] transition-colors truncate">
            {displayTitle}
          </div>
        </Link>

        {/* Branch Suburb & State */}
        <div className="mt-1.5 mb-3.5 flex items-center justify-between gap-2 text-xs sm:text-[13px] text-slate-600 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">
              {locationLabel || "Australia"}
            </span>
          </div>
          {showNoHiddenFeesBadge && (
            <span
              data-testid="no-hidden-fees-badge"
              className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 shrink-0 whitespace-nowrap"
            >
              <Check className="h-2.5 w-2.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              No hidden fees
            </span>
          )}
        </div>

        {/* Prominent Orange Check Availability CTA */}
        <Link
          href={availabilityHref}
          className="mt-auto w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white py-2.5 px-4 font-bold text-sm shadow-sm transition-colors group/btn"
        >
          Check Availability
          <ArrowRight className="h-4 w-4 transition-transform group-hover/btn:translate-x-0.5" />
        </Link>
      </div>
    </article>
  );
}
