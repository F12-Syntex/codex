"use client";

import { useLibrary } from "@/components/shell/library-context";
import type { MockItem } from "@/lib/mock-data";
import type { NoteItem } from "@shared/notes/types";

/** One marked passage; a click goes to its place in the book. */
export function HighlightRow({ item, note }: { item: MockItem; note: NoteItem }) {
  const { read } = useLibrary();
  return (
    <button
      type="button"
      disabled={!note.ref}
      onClick={() => note.ref && read(item, { reveal: note.ref })}
      className="focus-ring block w-full rounded-md px-2 py-3 text-left transition-colors duration-150 enabled:hover:bg-fill-tertiary"
    >
      <span className="line-clamp-5 font-book text-lg text-pretty text-label">{note.text}</span>
      {note.note && <span className="mt-1 block text-sm text-label">{note.note}</span>}
      <span className="mt-1.5 block truncate text-xs text-label-secondary">{note.chapterTitle}</span>
    </button>
  );
}
