"use client";

/** Books as rows: plain list, or taller rows that also say where you are in the book. */

import * as React from "react";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { Selection } from "@/lib/library/useSelection";
import type { MockItem } from "@/lib/mock-data";
import { placeLabel } from "@/lib/reading-progress";
import { cn } from "@/lib/utils";
import { BookItem, ReadButton, SelectMark } from "./book-item";
import { LazyCell } from "./lazy-cell";

interface RowsProps {
  items: MockItem[];
  selection: Selection;
  percentOf: (item: MockItem) => number | null;
  format: boolean;
}

const statusOf = (percent: number | null) => (percent === null ? "" : percent === 100 ? "Finished" : `${Math.round(percent)}% read`);

export function BookList({ items, selection, percentOf, format }: RowsProps) {
  const { overview } = useLibrary();
  return (
    <div className="-mx-2">
      {items.map((item, i) => (
        <LazyCell key={item.id} index={i} placeholder={<div className="h-15" />}>
          {() => {
            const selected = selection.ids.has(item.id);
            return (
              <BookItem item={item} index={i} selection={selection} className={cn("flex h-15 items-center gap-4 px-2 text-base transition-colors duration-150", selected ? "bg-fill-secondary" : "hover:bg-fill-tertiary")}>
                {selection.active && <SelectMark selected={selected} />}
                <Cover src={item.cover} title={item.title} className="w-8 rounded-xs" />
                <span title={item.title} className="min-w-0 flex-2 truncate font-semibold text-label">{item.title}</span>
                <span className="min-w-0 flex-1 truncate text-label-secondary">{item.author}</span>
                <span className="hidden w-32 shrink-0 truncate text-label-secondary xl:block">{overview[item.filePath]?.genres?.[0]}</span>
                {format && <span className="w-12 shrink-0 text-label-secondary">{item.format}</span>}
                <span className="w-20 shrink-0 text-right text-label-secondary tabular-nums">{statusOf(percentOf(item))}</span>
              </BookItem>
            );
          }}
        </LazyCell>
      ))}
    </div>
  );
}

export function BookDetailList({ items, selection, percentOf, format }: RowsProps) {
  const { progress, overview } = useLibrary();
  return (
    <div className="-mx-3 grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-1">
      {items.map((item, i) => (
        <LazyCell key={item.id} index={i} placeholder={<div className="h-33" />}>
          {() => {
            const selected = selection.ids.has(item.id);
            const percent = percentOf(item);
            const place = progress[item.filePath];
            const where = percent === 100 ? "Finished" : percent === null ? "Not started" : (place && placeLabel(place)) ?? statusOf(percent);
            const kinds = overview[item.filePath]?.genres?.slice(0, 2).join(", ");
            return (
              <BookItem item={item} index={i} selection={selection} className={cn("flex h-33 gap-4 rounded-lg p-3 transition-colors duration-150", selected ? "bg-fill-secondary" : "hover:bg-fill-tertiary")}>
                <span className="relative shrink-0">
                  <Cover src={item.cover} title={item.title} className="w-18" />
                  {selection.active ? <SelectMark selected={selected} className="absolute top-1.5 left-1.5" /> : <ReadButton item={item} className="right-1.5 bottom-1.5 size-8" />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span title={item.title} className="line-clamp-2 text-headline text-label">{item.title}</span>
                  <span className="truncate text-xs text-label-secondary">{item.author}</span>
                  <span className="truncate text-xs text-label-secondary">{[kinds, format && item.format].filter(Boolean).join(", ")}</span>
                  <span className="mt-auto text-xs text-label-secondary tabular-nums">{where}</span>
                  {percent !== null && percent < 100 && <ProgressBar value={percent} className="mt-1.5" />}
                </span>
              </BookItem>
            );
          }}
        </LazyCell>
      ))}
    </div>
  );
}
