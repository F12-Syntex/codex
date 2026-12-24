"use client";

/**
 * useReadingPace — words on the page and time left, paced by the reader's own page turns
 * (`@shared/reading-pace`). Only a page the reader turned forward by hand counts, with the time
 * the window was in front and no panel was open.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookContentV2, RenderedChapter } from "@shared/pipeline/types";
import {
  addPaceSample, countWords, estimatePace, formatMinutes, parsePace, serializePace, wordsBefore, type PaceSample,
} from "@shared/reading-pace";
import type { PageInfo } from "./usePageAnchor";

const PACE_KEY = "readerPace";

export interface TimeLeft {
  /** "12 min left"; the tool bar adds "in chapter". */
  chapter: string;
  /** "3 h 20 min left in book"; null while the book is still being counted. */
  book: string | null;
  /** Where the numbers come from. */
  pace: string;
}

interface UseReadingPaceOptions {
  book: BookContentV2 | null;
  chapter: RenderedChapter | null;
  currentChapter: number;
  pageInfo: PageInfo | null;
  /** Something else has the reader's attention: this page won't be timed. */
  distracted: boolean;
}

/** Words of every chapter, counted a few chapters at a time while the window is idle. */
function useChapterWords(book: BookContentV2 | null): number[] | null {
  const [counts, setCounts] = useState<{ book: BookContentV2; words: number[] } | null>(null);
  useEffect(() => {
    if (!book || book.isImageBook) return;
    const words: number[] = [];
    let handle = 0;
    const step = (deadline: IdleDeadline) => {
      do {
        const ch = book.chapters[words.length];
        if (!ch) break;
        words.push(ch.paras.reduce((n, p) => n + countWords(p.text), 0));
      } while (deadline.timeRemaining() > 4);
      if (words.length < book.chapters.length) handle = requestIdleCallback(step);
      else setCounts({ book, words });
    };
    handle = requestIdleCallback(step, { timeout: 3000 });
    return () => cancelIdleCallback(handle);
  }, [book]);
  return counts && counts.book === book ? counts.words : null;
}

export function useReadingPace({ book, chapter, currentChapter, pageInfo, distracted }: UseReadingPaceOptions): {
  /** Words on the page; null until it is laid out. */
  pageWords: number | null;
  timeLeft: TimeLeft | null;
  /** Minutes each chapter takes at this pace; null while the book is still being counted. */
  chapterMinutes: number[] | null;
  /** Call right before a page the reader read is turned. */
  recordTurn: () => void;
} {
  const [samples, setSamples] = useState<PaceSample[]>([]);
  useEffect(() => {
    let alive = true;
    window.electronAPI?.getSetting(PACE_KEY)
      .then((raw) => { if (alive) setSamples((cur) => (cur.length ? cur : parsePace(raw))); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const chapterWords = useChapterWords(book);
  const paraWords = useMemo(() => chapter?.paras.map((p) => (p.hidden ? 0 : countWords(p.text))) ?? null, [chapter]);

  const span = useMemo(() => {
    if (!paraWords || !pageInfo) return null;
    const total = wordsBefore(paraWords, null);
    const end = pageInfo.end ? wordsBefore(paraWords, pageInfo.end) : total;
    const start = pageInfo.start ? wordsBefore(paraWords, pageInfo.start) : end;
    return { onPage: Math.max(0, end - start), left: Math.max(0, total - start) };
  }, [paraWords, pageInfo]);

  // ── Time on this page (window in front only) ──────────────────────────────
  const visit = useRef<{ spent: number; since: number | null; spoiled: boolean }>({ spent: 0, since: null, spoiled: true });
  useEffect(() => {
    const active = () => document.hasFocus() && !document.hidden;
    // A page that changed under the reader (new font, window size) can't be timed.
    visit.current = { spent: 0, since: active() ? performance.now() : null, spoiled: !pageInfo || pageInfo.cause === "reflow" };
    const sync = () => {
      const v = visit.current;
      if (active() === (v.since !== null)) return;
      if (v.since !== null) {
        v.spent += performance.now() - v.since;
        v.since = null;
      } else {
        v.since = performance.now();
      }
    };
    window.addEventListener("focus", sync);
    window.addEventListener("blur", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [pageInfo]);
  useEffect(() => {
    if (distracted) visit.current.spoiled = true;
  }, [distracted, pageInfo]);

  const onPage = span?.onPage ?? 0;
  const recordTurn = useCallback(() => {
    const v = visit.current;
    if (v.spoiled) return;
    v.spoiled = true;
    const ms = v.spent + (v.since !== null ? performance.now() - v.since : 0);
    setSamples((cur) => {
      const next = addPaceSample(cur, { words: onPage, ms });
      if (next !== cur) void window.electronAPI?.setSetting(PACE_KEY, serializePace(next));
      return next;
    });
  }, [onPage]);

  const timeLeft = useMemo<TimeLeft | null>(() => {
    if (!span || !paraWords) return null;
    const { wpm, measured } = estimatePace(samples);
    const later = chapterWords?.slice(currentChapter + 1).reduce((n, w) => n + w, 0);
    return {
      chapter: `${formatMinutes(span.left / wpm)} left`,
      book: later === undefined ? null : `${formatMinutes((span.left + later) / wpm)} left in book`,
      pace: measured ? `At your pace, ${wpm} words a minute` : `At ${wpm} words a minute until Codex knows your pace`,
    };
  }, [span, paraWords, samples, chapterWords, currentChapter]);

  const chapterMinutes = useMemo(() => {
    const { wpm } = estimatePace(samples);
    return chapterWords?.map((n) => n / wpm) ?? null;
  }, [chapterWords, samples]);

  return { pageWords: span ? span.onPage : null, timeLeft, chapterMinutes, recordTurn };
}
