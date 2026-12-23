"use client";

/** BarChart — reading time by month or weekday. One series, so one colour and no legend; the
 *  tallest bar is labelled and every bar has a tooltip. */

import { motion, useReducedMotion } from "motion/react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDuration } from "@/lib/stats/format";
import { cn } from "@/lib/utils";

export function BarChart({ values, labels, label }: { values: number[]; labels: string[]; label: string }) {
  const reduce = useReducedMotion();
  const max = Math.max(...values);
  const peak = max > 0 ? values.indexOf(max) : -1;
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      {values.map((v, i) => (
        <Tooltip key={labels[i]} delayDuration={0}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`${labels[i]}: ${formatDuration(v)}`}
              className="group/bar focus-ring flex min-w-0 flex-1 cursor-default flex-col items-center rounded-xs"
            >
              <span className="flex h-36 w-full flex-col items-center justify-end border-b border-separator">
                {i === peak && (
                  // Edge labels grow inwards, so they stay inside the chart.
                  <span
                    className={cn(
                      "mb-1 text-2xs whitespace-nowrap tabular-nums text-label",
                      i === 0 && "self-start",
                      i === values.length - 1 && "self-end",
                    )}
                  >
                    {formatDuration(v)}
                  </span>
                )}
                {v > 0 && (
                  <motion.span
                    className="w-full max-w-6 origin-bottom rounded-t-xs bg-brand transition-opacity duration-150 group-hover/bar:opacity-80"
                    // Leaves room above the tallest bar for its label.
                    style={{ height: `${Math.max(2, (v / max) * 84)}%` }}
                    initial={reduce ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ type: "spring", bounce: 0.1, duration: 0.5, delay: i * 0.02 }}
                  />
                )}
              </span>
              <span className={cn("mt-1.5 text-2xs", i === peak ? "text-label" : "text-label-secondary")}>{labels[i]}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent>{labels[i]}: {formatDuration(v)}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
