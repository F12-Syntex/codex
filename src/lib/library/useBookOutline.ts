"use client";

/** The chapters of a book with their names, numbers and reading time, for lists outside the reader. */

import * as React from "react";
import type { BookContentV2 } from "@shared/pipeline/types";
import { countWords, DEFAULT_WPM, estimatePace, parsePace } from "@shared/reading-pace";
import { useChapterTitles } from "@/lib/ai/chapters";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";
import { buildChapterLabels, fmtCh } from "@/lib/chapter-labels";
import { rememberWords } from "./chapter-words";

export interface OutlineChapter {
  index: number;
  id: string;
  /** First paragraph, to open the chapter at. */
  paraId: string;
  title: string;
  /** Number shown to the reader; null for covers, contents pages and other front matter. */
  number: number | null;
  words: number;
  /** At the reader's own pace, at least 1. */
  minutes: number;
}

const KEEP = 6;
const loaded = new Map<string, Promise<Omit<OutlineChapter, "minutes">[]>>();

function build(content: BookContentV2): Omit<OutlineChapter, "minutes">[] {
  if (content.isImageBook) return [];
  const labels = buildChapterLabels(content.toc ?? []);
  return content.chapters.map((c, index) => ({
    index, id: c.id, paraId: c.paras[0]?.id ?? "", title: c.title || `Chapter ${index + 1}`, number: fmtCh(index, labels),
    words: c.paras.reduce((n, p) => n + countWords(p.text), 0),
  }));
}

function load(filePath: string) {
  let job = loaded.get(filePath);
  if (!job) {
    job = book.content(filePath).then(build);
    job.then((list) => rememberWords(filePath, list.map((c) => c.words)), () => loaded.delete(filePath));
    loaded.set(filePath, job);
    if (loaded.size > KEEP) loaded.delete(loaded.keys().next().value!);
  }
  return job;
}

/** Counts a book's words per chapter (kept by `chapter-words`). */
export const countChapterWords = (filePath: string): Promise<number[]> => load(filePath).then((l) => l.map((c) => c.words));

/** Words a minute, from the reader's own page turns (kept by `useReadingPace`). */
export async function readingWpm(): Promise<number> {
  const raw = await window.electronAPI?.getSetting("readerPace").catch(() => null);
  return estimatePace(parsePace(raw)).wpm || DEFAULT_WPM;
}

export function useBookOutline(filePath: string | null | undefined): { chapters: OutlineChapter[] | null; failed: boolean } {
  const [state, setState] = React.useState<{ filePath: string; chapters: OutlineChapter[] | null } | null>(null);
  const titles = useChapterTitles(filePath);
  React.useEffect(() => {
    if (!filePath || !hasRpc()) return;
    let alive = true;
    Promise.all([load(filePath), readingWpm()]).then(
      ([list, wpm]) => {
        if (alive) setState({ filePath, chapters: list.map((c) => ({ ...c, minutes: Math.max(1, Math.round(c.words / wpm)) })) });
      },
      () => alive && setState({ filePath, chapters: null }),
    );
    return () => { alive = false; };
  }, [filePath]);
  const mine = state && state.filePath === filePath ? state : null;
  const chapters = React.useMemo(
    () => mine?.chapters?.map((c) => (titles[c.index] ? { ...c, title: titles[c.index] } : c)) ?? null,
    [mine, titles],
  );
  return { chapters, failed: !!mine && !mine.chapters };
}
