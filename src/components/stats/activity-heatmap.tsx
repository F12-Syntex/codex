"use client";

/**
 * ActivityHeatmap — the last year, one square per day, shaded against the daily goal.
 * Pointer or arrow keys pick a day; its details show in the caption, so 370 squares need no
 * tooltips of their own.
 * Layout adapted from 21st.dev "Activity Heatmap" (kuratlielia, id 35054).
 */

import * as React from "react";
import { addDays, weekdayOf } from "@shared/stats/compute";
import type { DayKey, DayTotal } from "@shared/stats/types";
import { formatDay, formatDuration, MONTHS, plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";

const WEEKS = 53;
const LEVELS = ["bg-fill-tertiary", "bg-brand/25", "bg-brand/50", "bg-brand/75", "bg-brand"] as const;
const LEVEL_LABELS = ["No reading", "Under half your goal", "Half your goal", "Goal reached", "Twice your goal"];

function levelOf(seconds: number, goalMinutes: number): number {
  if (seconds <= 0) return 0;
  const share = seconds / (goalMinutes * 60);
  return share >= 2 ? 4 : share >= 1 ? 3 : share >= 0.5 ? 2 : 1;
}

export function ActivityHeatmap({ days, today, goalMinutes }: { days: DayTotal[]; today: DayKey; goalMinutes: number }) {
  const [active, setActive] = React.useState<DayKey | null>(null);
  const byDay = React.useMemo(() => new Map(days.map((d) => [d.day, d])), [days]);
  const start = addDays(today, -weekdayOf(today) - (WEEKS - 1) * 7);
  const weeks = React.useMemo(
    () => Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d))),
    [start],
  );

  const inRange = days.filter((d) => d.day >= start && d.day <= today && d.seconds > 0);
  const total = inRange.reduce((n, d) => n + d.seconds, 0);
  const shown = active ? byDay.get(active) : undefined;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    if (!(e.key in step)) return;
    e.preventDefault();
    const next = active ? addDays(active, step[e.key]) : today;
    if (next >= start && next <= today) setActive(next);
  };

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-headline text-label">Last 12 months</h2>
        <p aria-live="polite" className="text-xs tabular-nums text-label-secondary">
          {active
            ? `${formatDay(active, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}: ${
                shown ? `${formatDuration(shown.seconds)}, ${plural(shown.pages, "page")}` : "no reading"
              }`
            : `${formatDuration(total)} over ${plural(inRange.length, "day")}`}
        </p>
      </div>

      <div className="mt-4 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5">
        <span />
        <div aria-hidden className="grid text-2xs text-label-secondary" style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}>
          {weeks.map((week, w) => {
            // Label the week holding the 1st; the last columns have no room for a label.
            const first = week.find((d) => d.endsWith("-01"));
            return (
              <span key={week[0]} className="w-0 whitespace-nowrap">
                {first && w < WEEKS - 2 ? MONTHS[Number(first.slice(5, 7)) - 1] : ""}
              </span>
            );
          })}
        </div>
        <div aria-hidden className="grid grid-rows-7 text-2xs text-label-secondary">
          {["Mon", "", "Wed", "", "Fri", "", ""].map((d, i) => (
            <span key={i} className="flex h-0 min-h-full items-center">{d}</span>
          ))}
        </div>
        <div
          role="group"
          tabIndex={0}
          aria-label={`Reading by day: ${formatDuration(total)} over ${plural(inRange.length, "day")}. Use the arrow keys to read each day.`}
          onKeyDown={onKeyDown}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setActive((a) => a ?? today); }}
          onBlur={() => setActive(null)}
          onPointerOver={(e) => setActive((e.target as HTMLElement).dataset.day ?? null)}
          onPointerLeave={() => setActive(null)}
          className="focus-ring grid grid-flow-col grid-rows-7 rounded-xs"
          style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
        >
          {weeks.flat().map((d) =>
            d > today ? (
              <span key={d} />
            ) : (
              // The padding is part of the hit target, so the pointer never falls between squares.
              <span key={d} data-day={d} className="aspect-square p-px">
                <span
                  className={cn(
                    "pointer-events-none block size-full rounded-xs",
                    LEVELS[levelOf(byDay.get(d)?.seconds ?? 0, goalMinutes)],
                    d === active && "ring-1 ring-label",
                  )}
                />
              </span>
            ),
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end gap-1 text-2xs text-label-secondary">
        <span className="mr-1">Less</span>
        {LEVELS.map((cls, i) => (
          <span key={cls} title={LEVEL_LABELS[i]} className={cn("size-3 rounded-xs", cls)} />
        ))}
        <span className="ml-1">More</span>
      </div>
    </div>
  );
}
