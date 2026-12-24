"use client";

/** The book's bookmarks, in the sleeve. */

import { X } from "@/components/icons";
import { fmtCh, type ChapterLabels } from "@/lib/chapter-labels";
import type { ReaderBookmark } from "../../lib/types";

export function BookmarkList({ bookmarks, labels, onOpen, onRemove }: {
  bookmarks: ReaderBookmark[];
  labels: ChapterLabels;
  onOpen: (b: ReaderBookmark) => void;
  onRemove: (id: number) => void;
}) {
  if (bookmarks.length === 0) {
    return <p className="px-5 pt-2 text-sm text-balance text-label-secondary">No bookmarks yet. Press Ctrl+B, or use the bookmark in the bar, to mark a page.</p>;
  }
  return (
    <ul aria-label="Bookmarks" className="px-2 pb-3">
      {bookmarks.map((b) => {
        const no = fmtCh(b.chapterIndex, labels);
        return (
          <li key={b.id} className="group relative rounded-md hover:bg-book-hover">
            <button
              type="button"
              onClick={() => onOpen(b)}
              className="flex min-h-11 w-full flex-col justify-center rounded-md py-1.5 pr-10 pl-3 text-left -outline-offset-2 focus-visible:outline-2 focus-visible:outline-label"
            >
              <span className="block w-full truncate text-sm font-medium text-label">{b.label}</span>
              {no !== null && <span className="text-xs text-label-secondary">Chapter {no}</span>}
            </button>
            <button
              type="button"
              aria-label={`Remove the bookmark in ${b.label}`}
              title="Remove"
              onClick={() => onRemove(b.id)}
              className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-sm text-label opacity-0 outline-label transition-opacity duration-150 group-hover:opacity-100 hover:bg-book-active focus-visible:opacity-100 focus-visible:outline-2"
            >
              <X className="size-4" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
