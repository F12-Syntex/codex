"use client";

import * as React from "react";
import type { Selection } from "@/lib/library/useSelection";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";
import { BookCard, CARD_SPACE } from "./book-card";
import { LazyCell } from "./lazy-cell";

/** Covers that fill the width. `large`: a shelf of its own; else the long list under Home. */
export const coverGrid = (large: boolean) =>
  cn("grid", large ? "grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-x-4.5 gap-y-7" : "grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-4.5 gap-y-6");

export function BookGrid({ items, selection, percentOf, format, large, startIndex = 0, noteOf }: {
  items: MockItem[];
  selection: Selection;
  percentOf: (item: MockItem) => number | null;
  format: boolean;
  large: boolean;
  startIndex?: number;
  noteOf?: (item: MockItem) => string | undefined;
}) {
  return (
    <div className={coverGrid(large)}>
      {items.map((item, i) => (
        <LazyCell key={item.id} index={startIndex + i} placeholder={CARD_SPACE}>
          {() => <BookCard item={item} index={startIndex + i} selection={selection} percent={percentOf(item)} format={format} note={noteOf?.(item)} />}
        </LazyCell>
      ))}
    </div>
  );
}
