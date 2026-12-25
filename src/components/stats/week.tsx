"use client";

import { addDays, weekdayOf } from "@shared/stats/compute";
import type { StatsOverview } from "@shared/stats/types";
import { WEEKDAYS } from "@/lib/stats/format";
import { Bars } from "./bars";

/** The last seven days in minutes, against the daily goal. */
export function Week({ stats }: { stats: StatsOverview }) {
  const byDay = new Map(stats.days.map((d) => [d.day, d.seconds]));
  const bars = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(stats.today, i - 6);
    const current = i === 6;
    return { label: current ? "Today" : WEEKDAYS[weekdayOf(day)], seconds: current ? stats.todaySeconds : byDay.get(day) ?? 0, current };
  });
  return (
    <section aria-labelledby="stats-week" className="min-w-0">
      <h2 id="stats-week" className="text-title text-label">This week</h2>
      <div className="mt-3">
        <Bars bars={bars} label="Minutes read on each of the last 7 days" goalSeconds={stats.goalMinutes * 60} />
      </div>
    </section>
  );
}
