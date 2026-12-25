"use client";

/** One year looked back on: totals, months, weekdays and the books it went to. */

import * as React from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { formatDay, formatDuration, MONTHS, plural, WEEKDAYS } from "@/lib/stats/format";
import { useYearReview } from "@/lib/stats/useStats";
import { Bars } from "./bars";
import { BookTotals } from "./book-totals";

function Fact({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-label-secondary">{label}</dt>
      <dd className="text-lg font-semibold text-label tabular-nums">{value}</dd>
    </div>
  );
}

/** `years`: years with reading, newest first; never empty. */
export function YearReviewView({ years }: { years: number[] }) {
  const [index, setIndex] = React.useState(0);
  const year = years[Math.min(index, years.length - 1)];
  const { data, error } = useYearReview(year);
  return (
    <section aria-labelledby="stats-year">
      <div className="flex items-center justify-between gap-4">
        <h2 id="stats-year" className="text-title text-label">{year} in review</h2>
        {years.length > 1 && (
          <div className="flex gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Earlier year" disabled={index >= years.length - 1} onClick={() => setIndex(index + 1)}><ChevronLeft /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Later year" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronRight /></Button>
          </div>
        )}
      </div>
      {!data && error && <p className="mt-3 text-base text-label-secondary">Couldn&apos;t load this year. It tries again in a minute.</p>}
      {data && (
        <>
          <dl className="mt-4 flex flex-wrap gap-x-9 gap-y-4">
            <Fact value={formatDuration(data.seconds)} label="Read" />
            <Fact value={plural(data.activeDays, "day")} label="With reading" />
            <Fact value={plural(data.books, "book")} label="Opened" />
            <Fact value={plural(data.finished, "book")} label="Finished" />
            <Fact value={data.pages.toLocaleString("en-US")} label="Pages" />
            <Fact value={plural(data.longestStreak, "day")} label="Longest streak" />
            {data.bestDay && <Fact value={formatDuration(data.bestDay.seconds)} label={`Longest day, ${formatDay(data.bestDay.day, { month: "long", day: "numeric" })}`} />}
          </dl>
          {data.seconds > 0 && (
            <div className="mt-7 grid gap-x-14 gap-y-8 @3xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div>
                <h3 className="text-headline text-label">By month</h3>
                <Bars compact height={120} bars={data.months.map((seconds, i) => ({ label: MONTHS[i], seconds }))} label={`Reading time in ${year} by month`} />
              </div>
              <div>
                <h3 className="text-headline text-label">By weekday</h3>
                <Bars compact height={120} bars={data.weekdays.map((seconds, i) => ({ label: WEEKDAYS[i], seconds }))} label={`Reading time in ${year} by weekday`} />
              </div>
            </div>
          )}
          {data.topBooks.length > 0 && (
            <div className="mt-7">
              <h3 className="mb-1 text-headline text-label">Books of the year</h3>
              <BookTotals books={data.topBooks} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
