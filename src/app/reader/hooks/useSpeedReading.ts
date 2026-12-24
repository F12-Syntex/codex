"use client";

/** The speed reader's state: the chapter cut into phrases, and the phrase the page marks. */

import { useCallback, useMemo, useState } from "react";
import type { RenderedChapter } from "@shared/pipeline/types";
import { chunkParagraphs } from "@/lib/speed-reader-engine";

const NOWHERE = { para: -1, text: "", offset: 0 };

export function useSpeedReading(chapter: RenderedChapter | null, truncateAfter: number | null, extraParagraphs: string[]) {
  const [active, setActive] = useState(false);
  const [at, setAt] = useState(NOWHERE);

  // The same rendered text as the page (names and word replacements applied).
  const chunks = useMemo(() => {
    if (!active || !chapter) return [];
    const html = chapter.paras.map((p, i) => (p.hidden || (truncateAfter !== null && i > truncateAfter) ? "" : p.html));
    return chunkParagraphs([...html, ...extraParagraphs]);
  }, [active, chapter, truncateAfter, extraParagraphs]);

  const start = useCallback(() => setActive(true), []);
  const stop = useCallback(() => {
    setActive(false);
    setAt(NOWHERE);
  }, []);
  const onChunk = useCallback((para: number, text: string, offset: number) => setAt({ para, text, offset }), []);
  return { active, at, chunks, start, stop, onChunk };
}
