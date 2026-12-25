"use client";

/** Top of All books: the book you left, today's goal, what you are reading and what comes next. */

import * as React from "react";
import { useLibrary } from "@/components/shell/library-context";
import { libraryAI } from "@/lib/library/bridge";
import { useShelvesContext, type ShelfBook } from "@/lib/library/useShelves";
import { hasRpc } from "@/lib/ai/rpc";
import { buildHome, type SeriesRef } from "@shared/library/home";
import { GoalCard } from "./goal-card";
import { KeepReading } from "./keep-reading";
import { LastTimeCard } from "./last-time-card";
import { NextInSeriesRows } from "./next-in-series";

const NEXT_ROWS = 3;
const NO_BOOKS: ReadonlyMap<string, ShelfBook> = new Map();

/** Accepted series, and for books in none, volumes recognised by title or file name (not the dismissed ones). */
function useSeriesOf(bookCount: number): (filePath: string) => SeriesRef | undefined {
  const { overview } = useLibrary();
  const [detected, setDetected] = React.useState<ReadonlyMap<string, SeriesRef>>(new Map());
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    libraryAI.detectSeries().then(
      (groups) => alive && setDetected(new Map(groups.flatMap((g) => g.volumes.map((v) => [v.filePath, { name: g.name, number: v.number }] as const)))),
      (e) => console.error("[home] could not detect series", e),
    );
    return () => { alive = false; };
  }, [bookCount, overview]);
  return React.useCallback((fp) => overview[fp]?.series ?? detected.get(fp), [overview, detected]);
}

export function HomeIntro() {
  const { progress, byPath, ctx } = useLibrary();
  const shelves = useShelvesContext();
  const facts = shelves?.facts;
  const books = shelves?.books ?? NO_BOOKS;
  const seriesOf = useSeriesOf(facts?.length ?? 0);
  const rows = React.useMemo(() => buildHome(facts ?? [], seriesOf), [facts, seriesOf]);

  const reading = rows.continueReading.flatMap((fp) => byPath.get(fp) ?? []);
  const last = reading.find((i) => progress[i.filePath] && ctx.lastRead(i));
  const lastReadAt = last && ctx.lastRead(last);
  return (
    <div className="@container mb-9">
      <div className="flex flex-wrap gap-3.5">
        {last && lastReadAt && <LastTimeCard key={`${last.filePath}:${lastReadAt}`} item={last} lastReadAt={lastReadAt} />}
        <GoalCard />
      </div>
      {reading.length > 0 && <KeepReading items={reading} />}
      <NextInSeriesRows
        rows={rows.nextInSeries.slice(0, NEXT_ROWS)}
        books={books}
        finishedIn={(name, number) => [...books.values()].find((b) => { const s = seriesOf(b.item.filePath); return b.facts.shelf === "finished" && s?.name === name && s.number === number; })}
      />
    </div>
  );
}
