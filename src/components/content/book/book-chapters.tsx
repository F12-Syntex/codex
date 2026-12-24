"use client";

import { Check } from "@/components/icons";
import { useLibrary } from "@/components/shell/library-context";
import type { OutlineChapter } from "@/lib/library/useBookOutline";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

/** The contents page would list this same list. */
const CONTENTS = /^\s*(table\s+of\s+)?contents\s*$/i;

/** Every chapter: read, where you are, how long it takes. A click opens the book there. */
export function BookChapters({ item, chapters, at, finished }: {
  item: MockItem;
  chapters: OutlineChapter[];
  /** The chapter you are in; null when the book wasn't opened yet. */
  at: number | null;
  finished: boolean;
}) {
  const { read } = useLibrary();
  return (
    <ol className="-mx-2">
      {chapters.filter((c) => !CONTENTS.test(c.title)).map((c) => {
        const here = !finished && c.index === at;
        const done = finished || (at !== null && c.index < at);
        return (
          <li key={c.index}>
            <button
              type="button"
              aria-current={here || undefined}
              onClick={() => read(item, here || !c.paraId ? {} : { reveal: { chapterId: c.id, paraId: c.paraId } })}
              className="focus-ring grid min-h-10.5 w-full grid-cols-[24px_minmax(0,1fr)_auto_64px] items-center gap-x-3.5 rounded-md px-2 py-1.5 text-left text-base transition-colors duration-150 hover:bg-fill-tertiary"
            >
              <span className="grid place-items-center text-label-secondary tabular-nums">{done ? <Check aria-hidden className="size-4" /> : c.number}</span>
              <span className={cn("truncate font-medium", here ? "font-semibold text-brand" : "text-label")}>{c.title}</span>
              <span className="text-sm text-label-secondary">{here ? "You are here" : done ? "Read" : ""}</span>
              <span className="text-right text-sm text-label-secondary tabular-nums">{c.minutes} min</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
