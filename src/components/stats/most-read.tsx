"use client";

import * as React from "react";
import type { StatsRange } from "@shared/stats/types";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useBookTotals } from "@/lib/stats/useStats";
import { BookTotals } from "./book-totals";

const COLLAPSED = 6;

const RANGES: { value: StatsRange; label: string }[] = [
  { value: "week", label: "7 days" },
  { value: "month", label: "30 days" },
  { value: "year", label: "12 months" },
  { value: "all", label: "All time" },
];

export function MostRead() {
  const [range, setRange] = React.useState<StatsRange>("month");
  const [expanded, setExpanded] = React.useState(false);
  const { data, error } = useBookTotals(range);
  const books = data ?? [];
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h2 className="text-title text-label">Most read</h2>
        <SegmentedControl<StatsRange> aria-label="Time range" value={range} onValueChange={setRange} options={RANGES} />
      </div>
      <div className="mt-3">
        {data && books.length === 0 && <p className="py-3 text-base text-label-secondary">You didn&apos;t read in this period.</p>}
        {!data && error && <p className="py-3 text-base text-label-secondary">Couldn&apos;t load this list. It tries again in a minute.</p>}
        <BookTotals books={expanded ? books : books.slice(0, COLLAPSED)} />
      </div>
      {books.length > COLLAPSED && (
        <Button variant="ghost" size="sm" className="-ml-3.5 mt-1" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show fewer" : `Show all ${books.length}`}
        </Button>
      )}
    </section>
  );
}
