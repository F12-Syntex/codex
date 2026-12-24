"use client";

/**
 * StarRating — five stars in half steps: hover previews, click commits, clicking the current
 * rating clears it. One slider for the keyboard (arrows ±½, Home clears, End = 5).
 * Adapted from 21st.dev "Star rating" (xevrion ui-lab, MIT, id 52975): the clip-path half fill and
 * gapless hit area, re-cut to Codex tokens without the word labels.
 */

import * as React from "react";
import { Star } from "@/components/icons";
import { cn } from "@/lib/utils";

const MAX = 5;

const STEP: Record<string, number> = {
  ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5, PageUp: 1, PageDown: -1, Home: -MAX, End: MAX,
};

export interface StarRatingProps {
  /** 0 (or undefined): not rated. */
  value?: number;
  /** null: cleared. */
  onValueChange: (value: number | null) => void;
  /** false: the lowest value is half a star (e.g. inside a rule). */
  clearable?: boolean;
  label?: string;
  size?: "sm" | "md";
  className?: string;
}

export function StarRating({ value = 0, onValueChange, clearable = true, label = "Rating", size = "md", className }: StarRatingProps) {
  const [hover, setHover] = React.useState<number | null>(null);
  const shown = hover ?? value;
  const star = size === "sm" ? "size-4" : "size-5";

  const valueAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const raw = ((e.clientX - box.left) / box.width) * MAX;
    return Math.min(MAX, Math.max(0.5, Math.ceil(raw * 2) / 2));
  };
  const commit = (next: number) => {
    const v = Math.min(MAX, Math.max(clearable ? 0 : 0.5, next));
    if (v !== value) onValueChange(v === 0 ? null : v);
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={clearable ? 0 : 0.5}
      aria-valuemax={MAX}
      aria-valuenow={value}
      aria-valuetext={value > 0 ? `${value} of ${MAX} stars` : "Not rated"}
      title={value > 0 && clearable ? "Click the same star again to clear" : undefined}
      onPointerMove={(e) => setHover(valueAt(e))}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => {
        const next = valueAt(e);
        commit(clearable && next === value ? 0 : next);
        setHover(null);
      }}
      onKeyDown={(e) => {
        const step = STEP[e.key];
        if (step === undefined) return;
        e.preventDefault();
        setHover(null);
        commit(value + step);
      }}
      className={cn("focus-ring inline-flex w-fit shrink-0 cursor-pointer rounded-md", className)}
    >
      {Array.from({ length: MAX }, (_, i) => {
        const fill = Math.min(1, Math.max(0, shown - i));
        return (
          // Padding instead of gaps: no dead zone between stars.
          <span key={i} className="p-0.5">
            <span className={cn("relative block", star)}>
              <Star aria-hidden className={cn(star, "text-label-tertiary")} strokeWidth={1.5} />
              <Star
                aria-hidden
                className={cn(
                  star,
                  "absolute inset-0 fill-warning text-warning transition-[clip-path,opacity] duration-150 ease-apple motion-reduce:transition-none",
                  hover !== null && hover !== value && "opacity-70",
                )}
                style={{ clipPath: `inset(0 ${(1 - fill) * 100}% 0 0)` }}
                strokeWidth={1.5}
              />
            </span>
          </span>
        );
      })}
    </div>
  );
}

export default StarRating;
