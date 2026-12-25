"use client";

/** Books ranked by reading time in two columns, each with a bar relative to the first. */

import type { BookTotal } from "@shared/stats/types";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { formatDuration, plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";

export function BookTotals({ books }: { books: BookTotal[] }) {
  const { byPath, showBook } = useLibrary();
  const max = books[0]?.seconds ?? 0;
  return (
    <ol
      className="-mx-3 grid gap-x-8 @3xl:grid-flow-col @3xl:grid-cols-2"
      // Ranks run down the first column, then down the second.
      style={{ gridTemplateRows: `repeat(${Math.ceil(books.length / 2)}, auto)` }}
    >
      {books.map((b, i) => {
        const item = byPath.get(b.filePath);
        const title = item?.title || b.title || "Untitled";
        const row = (
          <>
            <span className="w-4 shrink-0 text-center text-base text-label-secondary tabular-nums">{i + 1}</span>
            <Cover src={item?.cover ?? ""} title={title} className="w-10 rounded-xs" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-headline text-label">{title}</span>
              <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-fill">
                <span className="block h-full bg-label-tertiary" style={{ width: `${max ? Math.max(1, (b.seconds / max) * 100) : 0}%` }} />
              </span>
            </span>
            <span className="shrink-0 text-right text-sm text-label-secondary tabular-nums" title={`${plural(b.days, "day")}, ${plural(b.pages, "page")}`}>
              {formatDuration(b.seconds)}
              <span className="block text-xs">{plural(b.pages, "page")}</span>
            </span>
          </>
        );
        const cls = "flex h-19 w-full items-center gap-3.5 rounded-md px-3 text-left";
        return (
          <li key={b.filePath} className="min-w-0">
            {item
              ? <button type="button" onClick={() => showBook(item)} className={cn(cls, "focus-ring transition-colors duration-150 hover:bg-fill-secondary")}>{row}</button>
              // Removed from the library: its time still counts, but there is nothing to open.
              : <div className={cls}>{row}</div>}
          </li>
        );
      })}
    </ol>
  );
}
