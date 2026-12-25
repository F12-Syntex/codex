"use client";

/** Today against the daily goal, the streak, and what else today brought. */

import { Minus, Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { GOAL_MAX, GOAL_MIN, type StatsOverview } from "@shared/stats/types";
import { formatDuration, plural } from "@/lib/stats/format";

const GOAL_STEP = 5;

function Fact({ title, note }: { title: string; note: string }) {
  return (
    <div className="border-t border-separator py-2.5">
      <p className="text-headline text-label">{title}</p>
      <p className="text-xs text-label-secondary">{note}</p>
    </div>
  );
}

function GoalButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function Today({ stats, setGoal }: { stats: StatsOverview; setGoal: (minutes: number) => void }) {
  const goal = stats.goalMinutes;
  const minutes = Math.floor(stats.todaySeconds / 60);
  const { current, best, readToday } = stats.streak;
  const step = (by: number) => setGoal(Math.min(GOAL_MAX, Math.max(GOAL_MIN, goal + by)));
  return (
    <section aria-labelledby="stats-today">
      <h2 id="stats-today" className="text-title text-label">Today</h2>
      <p className="mt-2.5 font-display text-large-title text-label tabular-nums">{formatDuration(stats.todaySeconds)}</p>
      <div
        role="progressbar"
        aria-label="Today's reading goal"
        aria-valuenow={Math.min(minutes, goal)}
        aria-valuemin={0}
        aria-valuemax={goal}
        className="mt-3 h-2 overflow-hidden rounded-full bg-fill"
      >
        <div className="h-full bg-brand transition-[width] duration-200 ease-apple" style={{ width: `${Math.min(100, (stats.todaySeconds / 60 / goal) * 100)}%` }} />
      </div>
      <div className="flex h-12 items-center">
        <p className="flex-1 text-base text-label-secondary" aria-live="polite">
          {minutes >= goal ? `${goal} minute goal reached` : `of a ${goal} minute goal`}
        </p>
        <GoalButton label="Lower the goal" disabled={goal <= GOAL_MIN} onClick={() => step(-GOAL_STEP)}><Minus /></GoalButton>
        <GoalButton label="Raise the goal" disabled={goal >= GOAL_MAX} onClick={() => step(GOAL_STEP)}><Plus /></GoalButton>
      </div>
      <Fact
        title={current > 0 ? `${plural(current, "day")} in a row` : "No streak yet"}
        note={current > 0 && !readToday ? "Read a minute today to keep it going" : best > 0 ? `Your longest is ${best}` : "Read a minute a day to start one"}
      />
      <Fact title={plural(stats.todayPages, "page")} note="Turned today" />
    </section>
  );
}
