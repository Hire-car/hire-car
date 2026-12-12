"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PriceModeFilter } from "@/lib/search/filter-engine";

export const DAILY_PRICE_MAX = 2000;
export const WEEKLY_PRICE_MAX = 10000;

interface PriceRangeControlProps {
  priceMode?: PriceModeFilter;
  minPrice?: number;
  maxPrice?: number;
  maxCeiling?: number;
  step?: number;
  onCommit: (nextMin: number | undefined, nextMax: number | undefined) => void;
  minInputId?: string;
  maxInputId?: string;
  compact?: boolean;
  showHelperText?: boolean;
}

/**
 * Shared commit-on-drag-end + debounced dual price slider & numeric AUD inputs.
 * Keeps 60fps local thumb dragging completely decoupled from URL/API commits.
 */
export function PriceRangeControl({
  priceMode = "daily",
  minPrice,
  maxPrice,
  maxCeiling: maxCeilingProp,
  step: stepProp,
  onCommit,
  minInputId = "filter-price-min",
  maxInputId = "filter-price-max",
  compact = false,
  showHelperText = true,
}: PriceRangeControlProps) {
  const maxCeiling = maxCeilingProp ?? (priceMode === "weekly" ? WEEKLY_PRICE_MAX : DAILY_PRICE_MAX);
  const sliderStep = stepProp ?? (priceMode === "weekly" ? 25 : 5);
  const committedMin = Math.max(0, Math.min(minPrice ?? 0, maxCeiling));
  const committedMax = Math.max(
    committedMin,
    Math.min(maxPrice ?? maxCeiling, maxCeiling),
  );

  const [liveRange, setLiveRange] = useState<{
    mode: PriceModeFilter;
    baseMin: number;
    baseMax: number;
    min: number;
    max: number;
  } | null>(null);

  const activeLiveRange =
    liveRange &&
    liveRange.mode === priceMode &&
    liveRange.baseMin === committedMin &&
    liveRange.baseMax === committedMax
      ? liveRange
      : null;

  const displayMin = activeLiveRange
    ? Math.max(0, Math.min(activeLiveRange.min, maxCeiling))
    : committedMin;
  const displayMax = activeLiveRange
    ? Math.max(displayMin, Math.min(activeLiveRange.max, maxCeiling))
    : committedMax;

  const [draftInputs, setDraftInputs] = useState<{
    baseMin: number;
    baseMax: number;
    mode: PriceModeFilter;
    min: string | null;
    max: string | null;
  } | null>(null);

  const activeDraft =
    draftInputs &&
    draftInputs.mode === priceMode &&
    draftInputs.baseMin === committedMin &&
    draftInputs.baseMax === committedMax
      ? draftInputs
      : null;

  const minInput = activeDraft?.min ?? String(displayMin);
  const maxInput = activeDraft?.max ?? String(displayMax);

  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRangeRef = useRef<{ mode: PriceModeFilter; min: number; max: number } | null>(null);

  const clearPendingCommit = useCallback(() => {
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPendingCommit();
    pendingRangeRef.current = null;
  }, [committedMin, committedMax, priceMode, clearPendingCommit]);

  useEffect(() => {
    return () => {
      clearPendingCommit();
    };
  }, [clearPendingCommit]);

  const commitPriceRange = useCallback(
    (nextMin: number, nextMax: number) => {
      clearPendingCommit();
      pendingRangeRef.current = null;
      const safeMin = Math.max(0, Math.min(Math.floor(nextMin), maxCeiling));
      const safeMax = Math.max(safeMin, Math.min(Math.floor(nextMax), maxCeiling));
      setLiveRange(null);
      setDraftInputs(null);
      if (safeMin === committedMin && safeMax === committedMax) {
        return;
      }
      onCommit(
        safeMin > 0 ? safeMin : undefined,
        safeMax < maxCeiling ? safeMax : undefined,
      );
    },
    [clearPendingCommit, committedMax, committedMin, maxCeiling, onCommit],
  );

  const schedulePriceCommit = useCallback(
    (nextMin: number, nextMax: number, delayMs = 280) => {
      const safeMin = Math.max(0, Math.min(Math.floor(nextMin), maxCeiling));
      const safeMax = Math.max(safeMin, Math.min(Math.floor(nextMax), maxCeiling));
      const nextRange = {
        mode: priceMode,
        baseMin: committedMin,
        baseMax: committedMax,
        min: safeMin,
        max: safeMax,
      };
      setLiveRange(nextRange);
      pendingRangeRef.current = { mode: priceMode, min: safeMin, max: safeMax };
      clearPendingCommit();
      commitTimerRef.current = setTimeout(() => {
        commitTimerRef.current = null;
        const pending = pendingRangeRef.current;
        if (pending && pending.mode === priceMode) {
          commitPriceRange(pending.min, pending.max);
        }
      }, delayMs);
    },
    [clearPendingCommit, commitPriceRange, committedMax, committedMin, maxCeiling, priceMode],
  );

  const flushPendingCommit = useCallback(() => {
    clearPendingCommit();
    const pending = pendingRangeRef.current;
    if (pending && pending.mode === priceMode) {
      commitPriceRange(pending.min, pending.max);
    }
  }, [clearPendingCommit, commitPriceRange, priceMode]);

  const minPercent = maxCeiling > 0 ? Math.round((displayMin / maxCeiling) * 100) : 0;
  const maxPercent = maxCeiling > 0 ? Math.round((displayMax / maxCeiling) * 100) : 100;

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3.5"}>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label
            htmlFor={minInputId}
            className="block text-[11px] font-medium text-slate-500 mb-1"
          >
            Min ($/{priceMode === "weekly" ? "week" : "day"})
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
              $
            </span>
            <input
              id={minInputId}
              type="number"
              min={0}
              max={displayMax}
              step={sliderStep}
              value={minInput}
              onBlur={() => {
                setDraftInputs(null);
                flushPendingCommit();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  flushPendingCommit();
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setDraftInputs({
                  mode: priceMode,
                  baseMin: committedMin,
                  baseMax: committedMax,
                  min: raw,
                  max: activeDraft?.max ?? null,
                });
                if (raw === "") {
                  schedulePriceCommit(0, displayMax, 300);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= 0) {
                  schedulePriceCommit(Math.min(parsed, displayMax), displayMax, 300);
                }
              }}
              className="w-full rounded-lg border border-slate-200 bg-white pl-6 pr-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
            />
          </div>
        </div>
        <div>
          <label
            htmlFor={maxInputId}
            className="block text-[11px] font-medium text-slate-500 mb-1"
          >
            Max ($/{priceMode === "weekly" ? "week" : "day"})
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
              $
            </span>
            <input
              id={maxInputId}
              type="number"
              min={displayMin}
              max={maxCeiling}
              step={sliderStep}
              value={maxInput}
              onBlur={() => {
                setDraftInputs(null);
                flushPendingCommit();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  flushPendingCommit();
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setDraftInputs({
                  mode: priceMode,
                  baseMin: committedMin,
                  baseMax: committedMax,
                  min: activeDraft?.min ?? null,
                  max: raw,
                });
                if (raw === "") {
                  schedulePriceCommit(displayMin, maxCeiling, 300);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= 0) {
                  schedulePriceCommit(displayMin, Math.max(parsed, displayMin), 300);
                }
              }}
              className="w-full rounded-lg border border-slate-200 bg-white pl-6 pr-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
            />
          </div>
        </div>
      </div>

      {/* Dual-Ended Synchronised Range Slider */}
      <div className="relative h-6 flex items-center pt-1">
        <div className="relative h-1.5 w-full rounded-full bg-slate-200">
          <div
            className="absolute h-full rounded-full bg-[#ea580c]"
            style={{
              left: `${minPercent}%`,
              width: `${Math.max(0, maxPercent - minPercent)}%`,
            }}
          />
        </div>
        <input
          type="range"
          aria-label={`Minimum ${priceMode} price`}
          min={0}
          max={maxCeiling}
          step={sliderStep}
          value={displayMin}
          onChange={(e) => {
            const nextMin = Math.min(Number(e.target.value), displayMax);
            setDraftInputs(null);
            schedulePriceCommit(nextMin, displayMax);
          }}
          onPointerUp={flushPendingCommit}
          onMouseUp={flushPendingCommit}
          onTouchEnd={flushPendingCommit}
          onKeyUp={flushPendingCommit}
          onBlur={flushPendingCommit}
          className="pointer-events-none absolute inset-x-0 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#ea580c] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#ea580c] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
        />
        <input
          type="range"
          aria-label={`Maximum ${priceMode} price`}
          min={0}
          max={maxCeiling}
          step={sliderStep}
          value={displayMax}
          onChange={(e) => {
            const nextMax = Math.max(Number(e.target.value), displayMin);
            setDraftInputs(null);
            schedulePriceCommit(displayMin, nextMax);
          }}
          onPointerUp={flushPendingCommit}
          onMouseUp={flushPendingCommit}
          onTouchEnd={flushPendingCommit}
          onKeyUp={flushPendingCommit}
          onBlur={flushPendingCommit}
          className="pointer-events-none absolute inset-x-0 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#ea580c] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#ea580c] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
        />
      </div>

      {showHelperText && (
        <p className="text-[11px] text-slate-400">
          AUD · {priceMode === "weekly" ? "Uses actual stored weekly rates" : "Daily rental rates"}
        </p>
      )}
    </div>
  );
}
