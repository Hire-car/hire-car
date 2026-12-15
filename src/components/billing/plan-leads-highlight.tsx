import { Sparkles, Star } from "lucide-react";

interface PlanLeadsHighlightProps {
  planCode: string;
  leadsPerMonth: number;
  asListItem?: boolean;
  compact?: boolean;
  testId?: string;
}

/**
 * Shared leads allowance highlight badge used on both `/pricing` and `/vendor/billing`.
 * Renders nothing when `leadsPerMonth <= 0` (e.g., Starter).
 */
export function PlanLeadsHighlight({
  planCode,
  leadsPerMonth,
  asListItem = false,
  compact = false,
  testId,
}: PlanLeadsHighlightProps) {
  if (leadsPerMonth <= 0) return null;

  const isPro = planCode === "pro";
  const classes = `flex items-center ${
    compact ? "gap-2 rounded-lg px-2.5 py-1.5" : "gap-3 rounded-xl px-3 py-2"
  } border text-sm font-bold ${
    isPro
      ? "border-blue-200/80 bg-blue-50 text-blue-700"
      : "border-orange-200/80 bg-orange-50 text-orange-700"
  }`;

  const content = (
    <>
      <span
        className={`flex ${compact ? "h-5 w-5" : "h-6 w-6"} shrink-0 items-center justify-center rounded-full ${
          isPro ? "bg-blue-100 text-blue-600" : "bg-orange-100 text-orange-600"
        }`}
      >
        {isPro ? (
          <Star className={`${compact ? "h-3 w-3" : "h-3.5 w-3.5"} fill-current`} />
        ) : (
          <Sparkles className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
        )}
      </span>
      {leadsPerMonth} leads / month
    </>
  );

  if (asListItem) {
    return (
      <li data-testid={testId} className={classes}>
        {content}
      </li>
    );
  }

  return (
    <div data-testid={testId} className={classes}>
      {content}
    </div>
  );
}
