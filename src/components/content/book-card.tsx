"use client";

/** A book as its cover, with title and author under it. */

import * as React from "react";
import { Check } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";
import { BookItem, ReadButton, SelectMark } from "./book-item";
import type { Selection } from "@/lib/library/useSelection";

/** "The Lantern Quarter Vol. 2": the volume stays readable when the name is cut short. */
function splitVolume(title: string): { name: string; volume: string | null } {
  const m = /^(.{12,}?)[\s,:-]+((?:vol(?:ume|\.)?|v|book|part|#)?\s*\d{1,3}(?:\.\d)?)$/i.exec(title.trim());
  return m ? { name: m[1], volume: m[2] } : { name: title, volume: null };
}

/** Same height as a card, for books far outside the view. */
export const CARD_SPACE = <div><div className="aspect-2/3" /><div className="mt-2.5 h-9.5" /></div>;

export const BookCard = React.memo(function BookCard({ item, index, selection, percent, format, note }: {
  item: MockItem;
  index: number;
  selection: Selection;
  /** 0 to 100; null when it was never opened. */
  percent: number | null;
  /** Show the file type. */
  format?: boolean;
  /** Instead of the author, e.g. "Volume 3". */
  note?: string;
}) {
  const { name, volume } = splitVolume(item.title);
  const selected = selection.ids.has(item.id);
  return (
    <BookItem item={item} index={index} selection={selection}>
      <div className="relative">
        <Cover
          src={item.cover}
          title={item.title}
          className={cn("w-full transition-[filter] duration-150", !selection.active && "group-hover/book:brightness-[.72]", selected && "outline-2 outline-offset-2 outline-brand")}
        />
        {selection.active ? (
          <SelectMark selected={selected} className="absolute top-2 left-2" />
        ) : (
          <ReadButton item={item} className="right-2 bottom-2 size-9" />
        )}
        {format && <span className="absolute bottom-2 left-2 rounded-xs bg-popover px-1.5 text-2xs font-semibold text-label">{item.format}</span>}
      </div>
      <p title={item.title} className="mt-2.5 flex gap-1 text-headline text-label">
        <span className="truncate">{name}</span>
        {volume && <span className="shrink-0">{volume}</span>}
      </p>
      <p className="flex items-center gap-2 text-xs text-label-secondary">
        <span className="min-w-0 flex-1 truncate">{note ?? item.author}</span>
        {percent === 100 ? <Check aria-label="Finished" className="size-3.5 shrink-0" /> : percent !== null && <span className="shrink-0 tabular-nums">{Math.round(percent)}%</span>}
      </p>
    </BookItem>
  );
});
