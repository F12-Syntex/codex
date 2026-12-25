"use client";

import { Check } from "@/components/icons";
import { HeatMark } from "@/components/heat/heat-mark";
import { useLibrary } from "@/components/shell/library-context";
import { isContentsTitle } from "@/lib/chapter-labels";
import type { OutlineChapter } from "@/lib/library/useBookOutline";
import type { HeatList } from "@/lib/heat/useChapterHeat";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

/** Every chapter: read, where you are, how long it takes. A click opens the book there. */
export function BookChapters({ item, chapters, at, finished, heat }: {
  item: MockItem;
  chapters: OutlineChapter[];
  /** The chapter you are in; null when the book wasn't opened yet. */
  at: number | null;
  finished: boolean;
  /** Null when chapters get no heat score in this book. */
  heat: HeatList | null;
}) {
  const { read } = useLibrary();
  return (
    <ol className="-mx-2">
      {chapters.filter((c) => !isContentsTitle(c.title)).map((c) => {
        const here = !finished && c.index === at;
        const done = finished || (at !== null && c.index < at);
        return (
          <li key={c.index} className="group/row flex items-center rounded-md transition-colors duration-150 hover:bg-fill-tertiary">
            <button
              type="button"
              aria-current={here || undefined}
              onClick={() => read(item, here || !c.paraId ? {} : { reveal: { chapterId: c.id, paraId: c.paraId } })}
              className="focus-ring grid min-h-10.5 min-w-0 flex-1 grid-cols-[24px_minmax(0,1fr)_auto_64px] items-center gap-x-3.5 rounded-md px-2 py-1.5 text-left text-base"
            >
              <span className="grid place-items-center text-label-secondary tabular-nums">{done ? <Check aria-hidden className="size-4" /> : c.number}</span>
              <span className={cn("truncate font-medium", here ? "font-semibold text-brand" : "text-label")}>{c.title}</span>
              <span className="text-sm text-label-secondary">{here ? "You are here" : done ? "Read" : ""}</span>
              <span className="text-right text-sm text-label-secondary tabular-nums">{c.minutes} min</span>
            </button>
            {heat && (
              <span className="flex w-18 shrink-0 justify-end pr-1">
                {c.index <= heat.readTo && <HeatMark score={heat.scoreOf(c.index)} chapter={c.title} onOpen={(el) => heat.open(c.index, c.title, el)} />}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
