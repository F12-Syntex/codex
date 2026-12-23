"use client";

/** BookTotals — books ranked by reading time, each with a bar relative to the first. */

import * as React from "react";
import type { BookTotal } from "@shared/stats/types";
import type { MockItem } from "@/lib/mock-data";
import { formatDuration, plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";

export interface BookTotalsProps {
  books: BookTotal[];
  itemsByPath: Map<string, MockItem>;
  onOpenItem: (item: MockItem) => void;
}

export function BookTotals({ books, itemsByPath, onOpenItem }: BookTotalsProps) {
  const max = books[0]?.seconds ?? 0;
  return (
    <ol className="-mx-2 flex flex-col">
      {books.map((b) => {
        const item = itemsByPath.get(b.filePath);
        const row = (
          <>
            <span
              aria-hidden
              className="hairline h-11 w-8 shrink-0 overflow-hidden rounded-xs bg-fill-secondary bg-cover bg-center"
              style={item?.cover ? undefined : item ? { background: item.gradient } : undefined}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- local cover data */}
              {item?.cover && <img src={item.cover} alt="" loading="lazy" className="size-full object-cover" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-4">
                <span className="truncate text-headline text-label">{item?.title || b.title || "Untitled"}</span>
                <span className="shrink-0 text-sm tabular-nums text-label">{formatDuration(b.seconds)}</span>
              </span>
              <span className="mt-1.5 flex items-center gap-4">
                <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill-tertiary">
                  <span className="block h-full rounded-full bg-brand" style={{ width: `${max ? Math.max(1, (b.seconds / max) * 100) : 0}%` }} />
                </span>
                <span className="shrink-0 text-xs tabular-nums text-label-secondary">
                  {plural(b.days, "day")}, {plural(b.pages, "page")}
                </span>
              </span>
            </span>
          </>
        );
        const cls = "flex w-full items-center gap-3 rounded-md px-2 py-2 text-left";
        return (
          <li key={b.filePath}>
            {item ? (
              <button type="button" onClick={() => onOpenItem(item)} className={cn(cls, "focus-ring transition-colors duration-150 hover:bg-fill-quaternary")}>
                {row}
              </button>
            ) : (
              // Removed from the library: its time still counts, but there is nothing to open.
              <div className={cls}>{row}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
