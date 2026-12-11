import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export interface VehicleDetailPricingProps {
  pricePerDayAud: number | null | undefined;
  offerPriceAud?: number | null;
  offerLabel?: string | null;
  weeklyRateAud?: number | null;
  instantBook?: boolean;
}

/**
 * Renders the vehicle detail pricing summary with Daily on the left and
 * Weekly on the right on a single responsive horizontal row.
 */
export function VehicleDetailPricing({
  pricePerDayAud,
  offerPriceAud,
  offerLabel,
  weeklyRateAud,
  instantBook,
}: VehicleDetailPricingProps) {
  const dailyRate = typeof pricePerDayAud === "number" && pricePerDayAud > 0 ? pricePerDayAud : null;
  const normalizedOffer =
    typeof offerPriceAud === "number" && offerPriceAud > 0 ? offerPriceAud : null;
  const hasDiscount = dailyRate !== null && normalizedOffer !== null && normalizedOffer < dailyRate;
  const normalizedWeekly =
    typeof weeklyRateAud === "number" && Number.isFinite(weeklyRateAud) && weeklyRateAud > 0
      ? Math.round(weeklyRateAud)
      : null;

  return (
    <Card variant="elevated">
      <CardContent className="p-4 sm:p-5">
        <div
          data-testid="detail-pricing-row"
          className="grid grid-cols-2 items-center gap-3"
        >
          {/* Daily rate (left) */}
          <div data-testid="detail-daily-rate" className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Daily
            </p>
            {dailyRate === null ? (
              <p className="mt-1 text-sm font-semibold text-muted-foreground">Not provided</p>
            ) : hasDiscount ? (
              <div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                  <span
                    data-testid="detail-daily-original"
                    className="text-sm font-semibold text-muted-foreground line-through tabular-nums"
                  >
                    ${dailyRate}
                  </span>
                  <span
                    data-testid="detail-daily-offer"
                    className="text-2xl font-black text-[#ea580c] leading-none tabular-nums"
                  >
                    ${normalizedOffer}
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground">AUD /day</span>
                </div>
                <Badge
                  variant="outline"
                  className="mt-1.5 border-orange-200 bg-orange-50 text-[#ea580c] font-bold text-[11px]"
                >
                  {offerLabel || `Save $${dailyRate - normalizedOffer}/day`}
                </Badge>
              </div>
            ) : (
              <div className="mt-0.5 flex flex-wrap items-baseline gap-1">
                <span className="text-2xl font-black text-foreground leading-none tabular-nums">
                  ${dailyRate}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">AUD /day</span>
              </div>
            )}
          </div>

          {/* Weekly rate (right) */}
          <div className="min-w-0 border-l border-border/70 pl-3 text-right">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Weekly
            </p>
            {normalizedWeekly !== null ? (
              <div
                data-testid="detail-weekly-rate"
                className="mt-0.5 flex flex-wrap items-baseline justify-end gap-1"
              >
                <span className="text-2xl font-black text-slate-900 leading-none tabular-nums">
                  ${normalizedWeekly}
                </span>
                <span className="text-xs font-semibold text-[#ea580c]">AUD /wk</span>
              </div>
            ) : (
              <p
                data-testid="detail-weekly-rate-missing"
                className="mt-1 text-xs font-medium text-muted-foreground"
              >
                Weekly — Not provided
              </p>
            )}
          </div>
        </div>

        {instantBook && (
          <div className="mt-3 pt-2.5 border-t border-border/60 flex justify-center">
            <Badge variant="success" className="w-fit">
              Instant Book Available
            </Badge>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
