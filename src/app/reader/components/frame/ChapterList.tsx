"use client";

/** The book's chapters in the sleeve: read ones step back with a tick, the open one is
 *  marked, and the rest show the minutes they take at your pace. A chapter with a heat score shows
 *  that in place of the tick. */

import { memo, useEffect, useMemo, useRef } from "react";
import { Check } from "@/components/icons";
import { HeatMark } from "@/components/heat/heat-mark";
import type { HeatList } from "@/lib/heat/useChapterHeat";
import { fmtCh, type ChapterLabels } from "@/lib/chapter-labels";
import { cn } from "@/lib/utils";
import { formatMinutes } from "@shared/reading-pace";
import { bareTitle, visibleChapterNo } from "../../lib/chapter-number";

export const ChapterList = memo(function ChapterList({ count, titleOf, labels, minutes, current, readUpTo, heat, onSelect }: {
  count: number;
  titleOf: (index: number) => string;
  labels: ChapterLabels;
  /** Minutes per chapter; null while the book is still being counted. */
  minutes: number[] | null;
  current: number;
  /** Last finished chapter (-1 = none). */
  readUpTo: number;
  heat: HeatList;
  onSelect: (index: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const rows = useMemo(() => Array.from({ length: count }, (_, i) => {
    const full = titleOf(i);
    const title = bareTitle(full);
    return { full, title, no: visibleChapterNo(title, fmtCh(i, labels)) };
  }), [count, titleOf, labels]);

  // Keep the open chapter in view, without moving a list that already shows it.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>("[aria-current]");
    const view = row?.closest<HTMLElement>("[data-sleeve-scroll]");
    if (!row || !view) return;
    const r = row.getBoundingClientRect();
    const v = view.getBoundingClientRect();
    if (r.top < v.top || r.bottom > v.bottom) view.scrollTop += r.top - v.top - v.height / 2 + r.height / 2;
  }, [current, count]);

  return (
    <ol ref={list} aria-label="Chapters" className="px-2 pb-3">
      {rows.map(({ full, title, no }, i) => (
        <Row
          key={i}
          index={i}
          full={full}
          title={title}
          no={no}
          digits={count < 100 ? "w-5.5" : count < 1000 ? "w-7" : "w-9"}
          on={i === current}
          read={i <= readUpTo && i !== current}
          minutes={minutes?.[i]}
          score={i <= readUpTo ? heat.scoreOf(i) : null}
          onHeat={heat.open}
          onSelect={onSelect}
        />
      ))}
    </ol>
  );
});

/** Its own component, so moving on a chapter renders two rows and not all of them. */
const Row = memo(function Row({ index, full, title, no, digits, on, read, minutes: min, score, onHeat, onSelect }: {
  index: number;
  full: string;
  title: string;
  no: string | number | null;
  /** Width of the number column. */
  digits: string;
  on: boolean;
  read: boolean;
  minutes: number | undefined;
  /** Heat score; null while it has none. */
  score: number | null;
  onHeat: HeatList["open"];
  onSelect: (index: number) => void;
}) {
  return (
    <li className="relative [contain-intrinsic-size:auto_2.25rem] [content-visibility:auto]">
      <button
        type="button"
        aria-current={on || undefined}
        title={full}
        onClick={() => onSelect(index)}
        className={cn(
          "relative flex h-9 w-full items-center gap-2 rounded-md pr-2.5 pl-2.5 text-left text-sm -outline-offset-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-label",
          score !== null && "pr-16",
          on ? "bg-book-active font-bold text-label before:absolute before:inset-y-2 before:left-0 before:w-0.75 before:rounded-full before:bg-label"
            : read ? "font-normal text-label-secondary hover:bg-book-hover hover:text-label"
            : "font-semibold text-label hover:bg-book-hover",
        )}
      >
        <span className={cn("shrink-0 text-center font-medium tabular-nums", digits, !on && "text-label-secondary")}>{no}</span>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {score !== null ? <span className="sr-only">Read</span> : read ? <><Check aria-hidden className="size-4 shrink-0" /><span className="sr-only">Read</span></>
          : min !== undefined && min >= 0.5 && <span className="shrink-0 font-medium tabular-nums">{min < 60 ? `${Math.round(min) || 1} min` : formatMinutes(min)}</span>}
      </button>
      {score !== null && <HeatMark score={score} chapter={title} onOpen={(el) => onHeat(index, title, el)} className="absolute inset-y-1 right-1.5 text-label" />}
    </li>
  );
});
