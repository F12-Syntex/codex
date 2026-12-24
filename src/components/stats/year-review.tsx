"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { NumberTicker } from "@/components/ui/number-ticker";
import type { MockItem } from "@/lib/mock-data";
import { formatDay, formatDuration, MONTHS, MONTHS_LONG, plural, WEEKDAYS, WEEKDAYS_LONG } from "@/lib/stats/format";
import { useYearReview } from "@/lib/stats/useStats";
import { BarChart } from "./bar-chart";
import { BookTotals } from "./book-totals";

function Fact({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-label-secondary">{label}</dt>
      <dd className="font-display text-xl font-semibold text-label">{value}</dd>
    </div>
  );
}

const peakOf = (values: number[]) => values.indexOf(Math.max(...values));

export function YearReviewView({ years, itemsByPath, onOpenItem }: {
  /** Years with reading, newest first; never empty. */
  years: number[];
  itemsByPath: Map<string, MockItem>;
  onOpenItem: (item: MockItem) => void;
}) {
  const [index, setIndex] = React.useState(0);
  const { data, error } = useYearReview(years[Math.min(index, years.length - 1)]);

  if (!data) return error ? <p className="text-sm text-label-secondary">Couldn&apos;t load this year. Try again in a moment.</p> : null;

  const hours = data.seconds / 3600;
  const inHours = hours >= 1;

  return (
    <div className="flex flex-col gap-4">
      <section className="glass grain relative overflow-hidden rounded-2xl p-6">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-brand/25 blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-1">
            <h2 className="mr-2 text-title text-label">Your {data.year} in reading</h2>
            {years.length > 1 && (
              <>
                <Button variant="ghost" size="icon-sm" aria-label="Previous year" disabled={index >= years.length - 1} onClick={() => setIndex(index + 1)}>
                  <ChevronLeft />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Next year" disabled={index === 0} onClick={() => setIndex(index - 1)}>
                  <ChevronRight />
                </Button>
              </>
            )}
          </div>
          <p className="mt-4 flex items-baseline gap-2 text-label">
            <NumberTicker key={data.year} value={Math.floor(inHours ? hours : data.seconds / 60)} className="text-large-title" />
            <span className="text-base text-label-secondary">
              {inHours ? "hours" : "minutes"} of reading over {plural(data.activeDays, "day")}
            </span>
          </p>
          <dl className="mt-6 grid grid-cols-4 gap-4">
            <Fact value={data.books.toLocaleString("en-US")} label="Books read" />
            <Fact value={data.finished.toLocaleString("en-US")} label="Books finished" />
            <Fact value={data.pages.toLocaleString("en-US")} label="Pages" />
            <Fact value={plural(data.longestStreak, "day")} label="Longest streak" />
          </dl>
        </div>
      </section>

      {data.seconds > 0 && (
        <div className="grid grid-cols-[1.6fr_1fr] gap-4">
          <section className="glass rounded-2xl p-5">
            <h2 className="mb-4 text-headline text-label">You read most in {MONTHS_LONG[peakOf(data.months)]}</h2>
            <BarChart values={data.months} labels={MONTHS} label="Reading time by month" />
          </section>
          <section className="glass rounded-2xl p-5">
            <h2 className="mb-4 text-headline text-label">{WEEKDAYS_LONG[peakOf(data.weekdays)]} are your reading days</h2>
            <BarChart values={data.weekdays} labels={WEEKDAYS} label="Reading time by weekday" />
          </section>
        </div>
      )}

      {data.topBooks.length > 0 && (
        <section className="glass rounded-2xl p-5">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 className="text-headline text-label">Most read</h2>
            {data.bestDay && (
              <p className="text-xs text-label-secondary">
                Biggest day: {formatDay(data.bestDay.day, { month: "long", day: "numeric" })}, {formatDuration(data.bestDay.seconds)}
              </p>
            )}
          </div>
          <BookTotals books={data.topBooks} itemsByPath={itemsByPath} onOpenItem={onOpenItem} />
        </section>
      )}
    </div>
  );
}
