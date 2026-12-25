"use client";

/**
 * The sleeve: the book beside its text, in the colour of its cover. The way back, finding words,
 * the chapters and the bookmarks. It is a column of the page, so putting it away widens the text.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, PanelLeft } from "@/components/icons";
import { useHeatEditor } from "@/components/heat/heat-editor";
import { Cover } from "@/components/shell/cover";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { bookPlane, useBookColor } from "@/lib/shell/book-color";
import type { ChapterLabels } from "@/lib/chapter-labels";
import { cn } from "@/lib/utils";
import type { BookNavigation } from "../../hooks/useBookNavigation";
import type { ReaderBookmark } from "../../lib/types";
import { stopNavKeys } from "../chrome";
import { FindResults } from "../navigate/FindResults";
import { BookmarkList } from "./BookmarkList";
import { ChapterList } from "./ChapterList";
import { BarButton } from "./bits";

export interface SleeveProps {
  filePath: string;
  title: string;
  author: string;
  cover: string;
  nav: BookNavigation;
  chapterCount: number;
  chapterLabels: ChapterLabels;
  chapterMinutes: number[] | null;
  currentChapter: number;
  /** Last finished chapter (-1 = none). */
  readUpTo: number;
  bookmarks: ReaderBookmark[];
  onBack: () => void;
  onHide: () => void;
  onSelectChapter: (index: number) => void;
  onOpenBookmark: (b: ReaderBookmark) => void;
  onRemoveBookmark: (id: number) => void;
}

export function Sleeve({
  filePath, title, author, cover, nav, chapterCount, chapterLabels, chapterMinutes, currentChapter, readUpTo, bookmarks,
  onBack, onHide, onSelectChapter, onOpenBookmark, onRemoveBookmark,
}: SleeveProps) {
  const color = useBookColor(cover);
  const plane = bookPlane(color);
  const { heat, editor } = useHeatEditor(filePath);
  const [tab, setTab] = useState<"chapters" | "bookmarks">("chapters");
  const field = useRef<HTMLInputElement>(null);
  // The list of a long book has over a thousand rows: it must not render again with the reader.
  const choose = useRef(onSelectChapter);
  useEffect(() => { choose.current = onSelectChapter; });
  const selectChapter = useCallback((i: number) => choose.current(i), []);
  const { find, findOpen, findFocus, closeFind, openFind } = nav;

  // Ctrl+F, also when the sleeve opened for it.
  useEffect(() => {
    if (findFocus === 0) return;
    field.current?.focus();
    field.current?.select();
  }, [findFocus]);

  const onFieldKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      field.current?.blur();
      closeFind();
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      find.step(e.shiftKey ? -1 : 1);
    }
  };

  return (
    <aside aria-label="This book" onKeyDown={stopNavKeys} data-book={plane["data-book"]} style={plane.style} className="book-plane flex h-full animate-fade-in w-68 shrink-0 flex-col text-label transition-colors duration-200">
      <div className="flex shrink-0 items-center justify-between pt-3.5 pr-3 pl-3">
        <Button variant="ghost" onClick={onBack} className="gap-1 rounded-md pr-3 pl-1.5 text-label">
          <ChevronLeft />
          Back to book
        </Button>
        <BarButton label="Hide contents" onClick={onHide} className="text-label"><PanelLeft /></BarButton>
      </div>

      <div className="flex shrink-0 items-end gap-3.5 px-5 pt-2.5 pb-3.5">
        <Cover src={cover} title={title} className="w-22" />
        <div className="min-w-0 flex-1">
          <h1 title={title} className="line-clamp-4 font-display text-lg leading-5.5 font-bold tracking-tight wrap-break-word">{title}</h1>
          {author && <p title={author} className="mt-0.5 line-clamp-2 text-sm font-medium">{author}</p>}
        </div>
      </div>

      {nav.searchable && (
        <div className="shrink-0 px-5 pb-2" role="search" onKeyDownCapture={onFieldKey} onFocus={() => { if (!findOpen) openFind(); }}>
          <SearchField ref={field} value={find.query} onChange={find.setQuery} placeholder="Find in this book" inputClassName="placeholder:text-label-secondary" />
        </div>
      )}

      {findOpen ? (
        <>
          <FindResults find={find} titleOf={nav.titleOf} />
          <div className="shrink-0 px-5 py-3"><Button variant="secondary" size="sm" className="w-full" onClick={closeFind}>Back to the chapters</Button></div>
        </>
      ) : (
        <>
          <div className="flex shrink-0 items-center border-b border-separator pr-5 pl-3.5">
            {(["chapters", "bookmarks"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => setTab(t)}
                className={cn("relative h-9.5 shrink-0 rounded-sm px-1.5 text-sm whitespace-nowrap -outline-offset-2 outline-label transition-colors duration-150 focus-visible:outline-2", tab === t ? "font-semibold text-label after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:bg-label" : "font-medium text-label-secondary hover:text-label")}
              >
                {t === "chapters" ? "Chapters" : "Bookmarks"}{" "}
                {t === "bookmarks" && bookmarks.length > 0 && <span className="text-xs tabular-nums">{bookmarks.length}</span>}
              </button>
            ))}
            <Button variant="secondary" size="xs" onClick={nav.openGoTo} title="Go to a chapter or percentage (Ctrl+G)" className="ml-auto px-2">Go to</Button>
          </div>
          <div data-sleeve-scroll className="min-h-0 flex-1 overflow-y-auto bg-inherit pt-2">
            {tab === "chapters" ? (
              <ChapterList count={chapterCount} titleOf={nav.titleOf} labels={chapterLabels} minutes={chapterMinutes} current={currentChapter} readUpTo={readUpTo} heat={heat} onSelect={selectChapter} />
            ) : (
              <BookmarkList bookmarks={bookmarks} labels={chapterLabels} onOpen={onOpenBookmark} onRemove={onRemoveBookmark} />
            )}
          </div>
        </>
      )}
      {editor}
    </aside>
  );
}
