"use client";

import { ProgressRing } from "@/components/ui/progress-ring";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";
import { useStatsOverview } from "@/lib/stats/useStats";

/** Today's reading against the daily goal, and the days in a row. Opens Statistics. */
export function GoalCard() {
  const { data } = useStatsOverview();
  if (!data) return null;
  const minutes = Math.floor(data.todaySeconds / 60);
  const left = Math.max(0, data.goalMinutes - minutes);
  const { current } = data.streak;
  return (
    <button
      type="button"
      onClick={() => navigate({ view: "stats" })}
      className="focus-ring flex min-h-28 max-w-66 shrink-0 @max-[620px]:max-w-none @max-[620px]:grow items-center gap-4 rounded-xl bg-fill-tertiary px-4 py-3.5 text-left transition-colors duration-150 hover:bg-fill-secondary"
    >
      <ProgressRing value={minutes / data.goalMinutes} size={74} stroke={7} trackColor="var(--fill)" aria-label={`${minutes} of ${data.goalMinutes} minutes today`}>
        <span className="font-display text-xl font-bold text-label tabular-nums">{minutes}</span>
      </ProgressRing>
      <span className="min-w-0">
        <span className="block text-headline text-label">{left > 0 ? <>{plural(left, "minute")}<br />to go today</> : "Goal reached today"}</span>
        <span className="mt-1 block text-xs text-label-secondary">
          {current > 0 && <>{plural(current, "day")} in a row,<br /></>}
          {current > 0 ? "goal" : "Goal"} {data.goalMinutes} min
        </span>
      </span>
    </button>
  );
}
