"use client";

/**
 * useReadingPosition — restores and saves where the reader is (`readProgress:<file>`).
 *
 * The saved JSON keeps the older fields (`chapter`, `page`, `totalChapters`: the library, the
 * frontier seed and the assistant read them) and adds the paragraph on top of the page
 * (`chapterId`, `paraId`, `offset`), so the book reopens on the same words whatever the font or
 * window size is now. Data saved before that falls back to the page number.
 *
 * Looking something up (a citation, a bookmark, a search hit) is not moving the bookmark: after
 * `holdSaving` the saved place stays until the reader reads on from the passage (`resumeSaving`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookContentV2, ChapterId, ParaId, RenderedChapter } from "@shared/pipeline/types";
import { resolveAnchor } from "@shared/pipeline/build";
import { isContentsTitle, type ChapterLabels } from "@/lib/chapter-labels";
import type { PageAnchor, PageInfo, PositionControl } from "./usePageAnchor";

interface SavedPosition {
  chapter: number;
  page: number;
  totalChapters: number;
  /** Pages in the chapter, for library progress. */
  totalPages?: number;
  /** The chapter's number as shown, and how many are numbered (`LibraryProgress`). */
  number?: number | null;
  numbered?: number;
  chapterId?: ChapterId;
  paraId?: ParaId;
  offset?: number;
  /** The place is the top of the chapter. Scrolling, page 0 can be further down. */
  atStart?: boolean;
  /** Length of the paragraph the offset was taken in. */
  length?: number;
}

interface UseReadingPositionOptions {
  filePath: string;
  book: BookContentV2 | null;
  chapter: RenderedChapter | null;
  chapterId: string | null;
  currentChapter: number;
  currentPage: number;
  /** Undefined until the chapter is laid out. */
  totalPages?: number;
  chapterLabels: ChapterLabels;
  /** Open somewhere else (a citation) instead of the saved position. */
  skipRestore: boolean;
  onSkipRestore: () => void;
  onRestore: (chapterIndex: number, page: number) => void;
  /** Opened for the first time, and the first page only lists the chapters. */
  onSkipContents: () => void;
  onReflow: (page: number) => void;
}

const samePoint = (a: PageInfo["start"], b: PageInfo["start"]) => a?.paraId === b?.paraId && a?.offset === b?.offset;

export function useReadingPosition({
  filePath, book, chapter, chapterId, currentChapter, currentPage, totalPages, chapterLabels, skipRestore, onSkipRestore, onRestore, onSkipContents, onReflow,
}: UseReadingPositionOptions): {
  /** For `TextContent`. */
  control: PositionControl;
  /** What the page shows; null until it is laid out. */
  pageInfo: PageInfo | null;
  /** False until the saved position was looked up: nothing before that counts as reading. */
  restored: boolean;
  /** Saving is on hold: the page on screen is not the saved place. */
  held: boolean;
  holdSaving: () => void;
  resumeSaving: () => void;
} {
  const anchorRef = useRef<PageAnchor | null>(null);
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [restored, setRestored] = useState(false);
  const key = `readProgress:${filePath}`;
  const chapters = book?.chapters;

  // ── Restore, once per book ────────────────────────────────────────────────
  const startedRef = useRef(false);
  useEffect(() => {
    if (!chapters || !filePath || startedRef.current) return;
    startedRef.current = true;
    if (skipRestore) {
      onSkipRestore();
      setRestored(true);
      return;
    }
    const load = window.electronAPI?.getSetting(key) ?? Promise.resolve(null);
    load
      .then((raw) => {
        if (!raw) {
          // A book opened for the first time starts at the story: the sleeve already lists the chapters.
          if (chapters.length > 1 && isContentsTitle(chapters[0].title)) onSkipContents();
          return;
        }
        const p = JSON.parse(raw) as Partial<SavedPosition>;
        const byId = p.chapterId ? chapters.findIndex((c) => c.id === p.chapterId) : -1;
        const index = byId >= 0 ? byId : Math.max(0, Math.min(Number(p.chapter) || 0, chapters.length - 1));
        const page = Math.max(0, Math.floor(Number(p.page) || 0));
        if (byId >= 0 && p.chapterId && p.paraId) {
          anchorRef.current = { chapterId: p.chapterId, paraId: p.paraId, offset: Math.max(0, Number(p.offset) || 0), length: Number(p.length) || undefined, page, atStart: p.atStart ?? page === 0 };
        }
        onRestore(index, page);
        setRestored(true); // in the same render as the page, before anything replaces the anchor
      })
      .catch(() => { /* corrupt data: start at the beginning */ })
      .finally(() => setRestored(true));
  // Runs once, when the book is there.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters, filePath]);

  // ── Save ──────────────────────────────────────────────────────────────────
  const write = useMemo(() => () => {
    if (!chapters) return;
    const id = chapters[currentChapter]?.id;
    const a = anchorRef.current;
    const saved: SavedPosition = { chapter: currentChapter, page: currentPage, totalChapters: chapters.length, ...(totalPages !== undefined && { totalPages }) };
    const numbered = Object.keys(chapterLabels).length;
    if (numbered > 0) Object.assign(saved, { number: chapterLabels[currentChapter] ?? null, numbered });
    if (id && a?.chapterId === id) Object.assign(saved, { chapterId: id, paraId: a.paraId, offset: a.offset, length: a.length, atStart: a.atStart });
    void window.electronAPI?.setSetting(key, JSON.stringify(saved));
  }, [chapters, currentChapter, currentPage, totalPages, chapterLabels, key]);

  const [held, setHeld] = useState(false);
  const flushRef = useRef<(() => void) | null>(null);
  const holdSaving = useCallback(() => {
    flushRef.current?.(); // a page turned a moment ago still counts
    setHeld(true);
  }, []);
  const resumeSaving = useCallback(() => setHeld(false), []);

  // Closing the book right after a page turn must not lose it. Declared before the effect below,
  // whose own cleanup drops the pending save.
  useEffect(() => () => flushRef.current?.(), []);

  useEffect(() => {
    if (!restored || held) return;
    let done = false;
    const flush = () => {
      if (done) return;
      done = true;
      write();
    };
    flushRef.current = flush;
    const t = setTimeout(flush, 500);
    // The same when the whole window goes.
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(t);
      flushRef.current = null;
      window.removeEventListener("pagehide", flush);
    };
  }, [restored, held, write, info]);

  // ── For the page ──────────────────────────────────────────────────────────
  const resolve = useCallback((paraId: string) => (chapter ? resolveAnchor(chapter, paraId) : -1), [chapter]);
  const onPageInfo = useCallback((next: PageInfo) => {
    setInfo((cur) => (
      cur && cur.chapterId === next.chapterId && cur.page === next.page && samePoint(cur.start, next.start) && samePoint(cur.end, next.end)
        ? cur
        : next
    ));
  }, []);
  const control = useMemo<PositionControl>(() => ({ anchorRef, restored, resolve, onReflow, onPageInfo }), [restored, resolve, onReflow, onPageInfo]);

  return { control, pageInfo: info && info.chapterId === chapterId ? info : null, restored, held, holdSaving, resumeSaving };
}
