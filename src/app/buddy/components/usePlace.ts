"use client";

/** How far a book has been read: in words, and the text the reader last had on the page. */

import * as React from "react";
import type { ParaRef } from "@shared/pipeline/types";
import { useLibrary } from "@/components/shell/library-context";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";
import { useFrontier } from "@/lib/knowledge/useKnowledge";
import { useBookOutline } from "@/lib/library/useBookOutline";

/** About a page of text. */
const PAGE_CHARS = 1600;

export interface Place {
  /** "chapter 5", "page 3 of chapter 5"; undefined when nothing limits the answers or nothing was read. */
  upTo: string | undefined;
  /** 0-based last finished chapter, -1 before that. */
  finished: number;
  /** 0-based chapter being read. */
  chapterIndex: number;
  chapterName: (index: number) => string;
  /** The passage that ends where the reader is. */
  passage: { ref: ParaRef; text: string } | null;
}

export function usePlace(filePath: string): Place {
  const { progress } = useLibrary();
  const frontier = useFrontier(filePath);
  const { chapters } = useBookOutline(filePath);
  const saved = progress[filePath];
  const finished = frontier?.chapterIndex ?? -1;
  const paraId = frontier?.paraId;
  const reading = paraId ? finished + 1 : Math.max(0, saved?.chapter ?? finished);

  const chapterId = chapters?.[reading]?.id;
  const [passage, setPassage] = React.useState<Place["passage"]>(null);
  React.useEffect(() => {
    if (!chapterId || !hasRpc()) return;
    let alive = true;
    book.content(filePath).then((content) => {
      const paras = content.chapters[reading]?.paras ?? [];
      // Without a paragraph the chapter was finished: its last page is the page.
      const at = paraId ? paras.findIndex((p) => p.id === paraId) : finished >= reading ? paras.length - 1 : -1;
      if (!alive) return;
      if (at < 0) return setPassage(null);
      let from = at;
      let length = paras[at].text.length;
      while (from > 0 && length + paras[from - 1].text.length < PAGE_CHARS) length += paras[--from].text.length;
      const text = paras.slice(from, at + 1).map((p) => p.text).join("\n\n").trim();
      setPassage(text ? { ref: { filePath, chapterId, paraId: paras[from].id }, text } : null);
    }, () => alive && setPassage(null));
    return () => { alive = false; };
  }, [filePath, chapterId, reading, paraId, finished]);

  const chapterName = React.useCallback((i: number) => {
    const n = chapters?.[i]?.number;
    return n ? `Chapter ${n}` : chapters?.[i]?.title ?? `Chapter ${i + 1}`;
  }, [chapters]);

  const place = (): string | undefined => {
    // Until the chapters are known a position is not a chapter number (covers and contents pages count too).
    if (!chapters || !frontier || frontier.mode === "off") return undefined;
    if (paraId) {
      const page = saved?.chapter === reading && saved.page !== undefined ? `page ${saved.page + 1} of ` : "";
      return `${page}${lower(chapterName(reading))}`;
    }
    return finished >= 0 ? lower(chapterName(finished)) : undefined;
  };
  // A contents page or a cover isn't a finished chapter to talk about.
  const story = !chapters || chapters.slice(0, finished + 1).some((c) => c.number !== null);
  return { upTo: story || paraId ? place() : undefined, finished: story ? finished : -1, chapterIndex: reading, chapterName, passage };
}

/** "Chapter 5" reads as "chapter 5" mid-sentence; other titles keep their capitals. */
const lower = (s: string) => s.replace(/^Chapter (?=\d)/, "chapter ");
