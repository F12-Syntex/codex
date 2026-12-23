"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { sectionIndexOf } from "@shared/comic/layout";
import type { ComicSection } from "@shared/comic/types";
import type { ReaderBookmark } from "../lib/types";

export interface ComicBookmark { id: number; page: number }

const NONE: ReaderBookmark[] = [];

/** Page bookmarks, kept in the library's bookmarks table as section + page within it. */
export function useComicBookmarks(filePath: string, sections: ComicSection[]) {
  const [rows, setRows] = useState<ReaderBookmark[]>(NONE);

  // Only once the comic is open: opening converts bookmarks saved by earlier versions.
  const opened = sections.length > 0;
  useEffect(() => {
    if (!opened) return;
    window.electronAPI?.getBookmarks(filePath)
      .then((list) => setRows(Array.isArray(list) ? list.filter(Boolean) : NONE))
      .catch(() => setRows(NONE));
  }, [filePath, opened]);

  const bookmarks = useMemo<ComicBookmark[]>(
    () => rows
      .flatMap((r) => (sections[r.chapterIndex] ? [{ id: r.id, page: sections[r.chapterIndex].start + r.paragraphIndex }] : []))
      .sort((a, b) => a.page - b.page),
    [rows, sections],
  );

  const remove = useCallback((id: number) => {
    void window.electronAPI?.deleteBookmark(id).then(() => setRows((prev) => prev.filter((r) => r.id !== id))).catch(() => undefined);
  }, []);

  /** Adds a bookmark on the first page shown, or removes the ones on screen. */
  const toggle = useCallback((shown: number[]) => {
    const here = bookmarks.filter((b) => shown.includes(b.page));
    if (here.length) { here.forEach((b) => remove(b.id)); return; }
    const page = shown[0] ?? 0;
    const s = sectionIndexOf(sections, page);
    void window.electronAPI?.addBookmark(filePath, s, page - (sections[s]?.start ?? 0), `Page ${page + 1}`)
      .then((row) => { if (row) setRows((prev) => [...prev, row]); })
      .catch(() => undefined);
  }, [bookmarks, sections, filePath, remove]);

  return { bookmarks, toggle, remove };
}
