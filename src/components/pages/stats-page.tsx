"use client";

/** Statistics: the year on top, then today, the week, the most read books and the last 12 months. */

import { ActivityHeatmap } from "@/components/stats/activity-heatmap";
import { MostRead } from "@/components/stats/most-read";
import { StatsHero } from "@/components/stats/stats-hero";
import { Today } from "@/components/stats/today";
import { Week } from "@/components/stats/week";
import { YearReviewView } from "@/components/stats/year-review";
import { Page, PageHeader } from "@/components/shell/page";
import { useStatsOverview } from "@/lib/stats/useStats";

export function StatsPage() {
  const { data: stats, error, setGoal } = useStatsOverview();
  if (!stats) {
    return (
      <Page>
        <PageHeader title="Statistics" note={error ? "Couldn't load your reading. It tries again in a minute." : undefined} />
      </Page>
    );
  }
  return (
    <Page className="@container">
      <StatsHero year={Number(stats.today.slice(0, 4))} />
      <div className="mt-7 flex flex-col gap-10">
        <div className="grid gap-x-14 gap-y-9 @3xl:grid-cols-[300px_minmax(0,1fr)]">
          <Today stats={stats} setGoal={setGoal} />
          <Week stats={stats} />
        </div>
        <MostRead />
        <ActivityHeatmap days={stats.days} today={stats.today} goalMinutes={stats.goalMinutes} />
        {stats.years.length > 0 && <YearReviewView years={stats.years} />}
      </div>
    </Page>
  );
}
