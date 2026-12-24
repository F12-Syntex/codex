"use client";

import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import type { ShelfBook } from "@/lib/library/useShelves";
import type { NextInSeries } from "@shared/library/home";
import { ItemMenu } from "../item-menu";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

/** The volume after one you finished. */
export function NextInSeriesRows({ rows, books, finishedIn }: {
  rows: NextInSeries[];
  books: ReadonlyMap<string, ShelfBook>;
  /** The volume with this number in this series. */
  finishedIn: (series: string, number: number) => ShelfBook | undefined;
}) {
  const { showBook } = useLibrary();
  if (rows.length === 0) return null;
  return (
    <section aria-label="Next in series" className="-mx-2 mt-7">
      {rows.map((row) => {
        const item = books.get(row.filePath)?.item;
        if (!item) return null;
        const before = finishedIn(row.series, row.finishedNumber);
        const when = before?.facts.finishedAt;
        return (
          <ItemMenu key={row.filePath} item={item}>
            <button type="button" onClick={() => showBook(item)} className="focus-ring flex w-full items-center gap-3.5 rounded-md p-2 text-left transition-colors duration-150 hover:bg-fill-tertiary">
              <Cover src={item.cover} title={item.title} className="w-10 rounded-xs" />
              <span className="min-w-0">
                <span className="block truncate text-headline text-label">{item.title}</span>
                <span className="block text-xs text-label-secondary">
                  Next in {row.series}. You finished {before?.item.title ?? `volume ${row.finishedNumber}`}{when ? ` on ${day(when)}` : ""}.
                </span>
              </span>
            </button>
          </ItemMenu>
        );
      })}
    </section>
  );
}
