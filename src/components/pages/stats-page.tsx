"use client";

import * as React from "react";
import { AlertCircle, Check, Flame } from "@/components/icons";
import { addDays, weekdayOf } from "@shared/stats/compute";
import { GOAL_MAX, GOAL_MIN, STREAK_MIN_SECONDS, type StatsOverview, type StatsRange } from "@shared/stats/types";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NumberStepper } from "@/components/ui/number-stepper";
import { NumberTicker } from "@/components/ui/number-ticker";
import { ProgressRing } from "@/components/ui/progress-ring";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ActivityHeatmap } from "@/components/stats/activity-heatmap";
import { BookTotals } from "@/components/stats/book-totals";
import { YearReviewView } from "@/components/stats/year-review";
import type { MockItem } from "@/lib/mock-data";
import { formatDuration, plural, WEEKDAYS } from "@/lib/stats/format";
import { useBookTotals, useStatsOverview } from "@/lib/stats/useStats";
import { cn } from "@/lib/utils";

type Tab = "overview" | "year";
const COLLAPSED_BOOKS = 6;

interface StatsPageProps {
  /** Every library item, for covers and opening a book. */
  items: MockItem[];
  onOpenItem: (item: MockItem) => void;
}

function GoalCard({ stats, setGoal }: { stats: StatsOverview; setGoal: (minutes: number) => void }) {
  const minutes = Math.floor(stats.todaySeconds / 60);
  const left = stats.goalMinutes - minutes;
  const done = left <= 0;
  return (
    <section className="glass flex items-center gap-5 rounded-2xl p-5">
      <ProgressRing value={minutes / stats.goalMinutes} size={112} stroke={10} aria-label="Today's reading goal">
        <span className="flex flex-col items-center">
          <NumberTicker value={minutes} className="font-display text-2xl font-semibold text-label" />
          <span className="text-2xs text-label-secondary">min today</span>
        </span>
      </ProgressRing>
      <div className="min-w-0">
        <h2 className="flex items-center gap-1.5 text-headline text-label">
          {done && <Check className="size-4 text-success" strokeWidth={2} />}
          {done ? "Daily goal reached" : `${left} min to your daily goal`}
        </h2>
        <p className="mt-0.5 text-sm text-label-secondary">{plural(stats.todayPages, "page")} read today</p>
        <NumberStepper
          className="mt-3"
          label="Daily goal"
          value={stats.goalMinutes}
          min={GOAL_MIN}
          max={GOAL_MAX}
          step={5}
          onValueChange={setGoal}
          format={(v) => `${v} min`}
        />
      </div>
    </section>
  );
}

function StreakCard({ stats }: { stats: StatsOverview }) {
  const { current, best, readToday } = stats.streak;
  const read = new Set(stats.days.filter((d) => d.seconds >= STREAK_MIN_SECONDS).map((d) => d.day));
  const week = Array.from({ length: 7 }, (_, i) => addDays(stats.today, i - 6));
  return (
    <section className="glass flex flex-col justify-between gap-4 rounded-2xl p-5">
      <div className="flex items-center gap-3">
        <Flame className={cn("size-8 shrink-0", readToday ? "text-brand" : "text-label-tertiary")} strokeWidth={1.75} />
        <div>
          <h2 className="flex items-baseline gap-1.5 text-label">
            <NumberTicker value={current} className="font-display text-2xl font-semibold" />
            <span className="text-headline">day streak</span>
          </h2>
          <p className="text-sm text-label-secondary">
            {current > 0 && !readToday ? "Read a minute today to keep it going" : `Your best is ${plural(best, "day")}`}
          </p>
        </div>
      </div>
      <ol aria-label="Last 7 days" className="flex justify-between">
        {week.map((d) => (
          <li key={d} className="flex flex-col items-center gap-1.5">
            <span
              className={cn(
                "grid size-6 place-items-center rounded-full",
                read.has(d) ? "bg-brand text-brand-fg" : "bg-fill-tertiary",
                d === stats.today && !read.has(d) && "ring-1 ring-brand",
              )}
            >
              {read.has(d) && <Check aria-hidden className="size-3" strokeWidth={2} />}
              <span className="sr-only">{read.has(d) ? "Read" : "Not read"}</span>
            </span>
            <span className={cn("text-2xs", d === stats.today ? "text-label" : "text-label-secondary")}>{WEEKDAYS[weekdayOf(d)]}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function BooksCard({ itemsByPath, onOpenItem }: { itemsByPath: Map<string, MockItem>; onOpenItem: (item: MockItem) => void }) {
  const [range, setRange] = React.useState<StatsRange>("month");
  const [expanded, setExpanded] = React.useState(false);
  const { data } = useBookTotals(range);
  const books = data ?? [];
  return (
    <section className="glass rounded-2xl p-5">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="text-headline text-label">Time per book</h2>
        <SegmentedControl<StatsRange>
          size="sm"
          aria-label="Time range"
          value={range}
          onValueChange={setRange}
          options={[
            { value: "week", label: "7 days" },
            { value: "month", label: "30 days" },
            { value: "year", label: "12 months" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      {data && books.length === 0 ? (
        <p className="py-6 text-center text-sm text-label-secondary">No reading in this period.</p>
      ) : (
        <BookTotals books={expanded ? books : books.slice(0, COLLAPSED_BOOKS)} itemsByPath={itemsByPath} onOpenItem={onOpenItem} />
      )}
      {books.length > COLLAPSED_BOOKS && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show fewer" : `Show all ${books.length}`}
        </Button>
      )}
    </section>
  );
}

export function StatsPage({ items, onOpenItem }: StatsPageProps) {
  const { data: stats, error, setGoal } = useStatsOverview();
  const [tab, setTab] = React.useState<Tab>("overview");
  const itemsByPath = React.useMemo(() => new Map(items.map((i) => [i.filePath, i])), [items]);
  const hasYears = !!stats && stats.years.length > 0;
  const total = stats?.days.reduce((n, d) => n + d.seconds, 0) ?? 0;

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="w-full max-w-4xl px-8 pt-6 pb-32">
        <header className="flex items-end justify-between gap-4 pb-6">
          <div>
            <h1 className="text-large-title text-label">Stats</h1>
            <p className="mt-1 text-sm text-label-secondary">
              {total > 0 ? `${formatDuration(total)} of reading so far.` : "Your reading time, day by day."}
            </p>
          </div>
          {hasYears && (
            <SegmentedControl<Tab>
              aria-label="Stats view"
              value={tab}
              onValueChange={setTab}
              options={[
                { value: "overview", label: "Overview" },
                { value: "year", label: "Year in review" },
              ]}
            />
          )}
        </header>

        {!stats && error && (
          <EmptyState icon={<AlertCircle />} title="Couldn't load your stats" description="Open Stats again in a moment." />
        )}

        {stats && (tab === "year" && hasYears ? (
          <YearReviewView years={stats.years} itemsByPath={itemsByPath} onOpenItem={onOpenItem} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <GoalCard stats={stats} setGoal={setGoal} />
              <StreakCard stats={stats} />
            </div>
            <section className="glass rounded-2xl p-5">
              <ActivityHeatmap days={stats.days} today={stats.today} goalMinutes={stats.goalMinutes} />
            </section>
            <BooksCard itemsByPath={itemsByPath} onOpenItem={onOpenItem} />
          </div>
        ))}
      </div>
    </div>
  );
}
