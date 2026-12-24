"use client";

/** Bars of reading time, each with its value above and its name below; one can be picked out in the
 *  accent, and a dashed line can mark the goal. */

import { motion, useReducedMotion } from "motion/react";
import { formatDuration } from "@/lib/stats/format";
import { cn } from "@/lib/utils";

export interface Bar { label: string; seconds: number; current?: boolean }

export function Bars({ bars, label, goalSeconds, height = 176, compact = false }: {
  bars: Bar[];
  label: string;
  goalSeconds?: number;
  /** Tallest bar, px. */
  height?: number;
  /** Many bars: only the tallest shows its value, the others tell on hover. */
  compact?: boolean;
}) {
  const reduce = useReducedMotion();
  const longest = Math.max(0, ...bars.map((b) => b.seconds));
  // The goal line stays inside the chart on slow weeks.
  const max = Math.max(longest, goalSeconds ?? 0, 1);
  return (
    <div className="relative">
      <ol aria-label={label} className={cn("flex", compact ? "gap-1.5" : "gap-3.5")}>
        {bars.map((b, i) => {
          const strong = b.current ?? (compact && b.seconds === longest && longest > 0);
          return (
            <li key={b.label} title={`${b.label}: ${formatDuration(b.seconds)}`} className="group flex min-w-0 flex-1 flex-col">
              <span className="flex flex-col items-center justify-end" style={{ height: height + 28 }}>
                <span className={cn(
                  // On the page's own colour and in front, so the goal line never strikes a number through.
                  "relative z-10 mb-1.5 bg-canvas px-1 text-sm leading-none font-semibold whitespace-nowrap text-label tabular-nums",
                  compact && !strong && "opacity-0 group-hover:opacity-100",
                )}>
                  {compact ? formatDuration(b.seconds) : Math.floor(b.seconds / 60)}
                  {!compact && <span className="sr-only"> minutes</span>}
                </span>
                <motion.span
                  className={cn("block w-full origin-bottom rounded-t-xs", strong ? "bg-brand" : "bg-fill")}
                  style={{ height: b.seconds > 0 ? Math.max(3, (b.seconds / max) * height) : 0 }}
                  initial={reduce ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1], delay: i * 0.015 }}
                />
              </span>
              <span className="mt-2 text-center text-sm text-label-secondary">{b.label}</span>
            </li>
          );
        })}
      </ol>
      {goalSeconds !== undefined && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-label-tertiary"
          style={{ top: 28 + height - (goalSeconds / max) * height }}
        />
      )}
    </div>
  );
}
