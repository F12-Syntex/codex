"use client";

/** Reading time left in a few books, at the reader's own pace. */

import * as React from "react";
import type { LibraryProgress } from "@shared/library/types";
import { DEFAULT_WPM } from "@shared/reading-pace";
import { hasRpc } from "@/lib/ai/rpc";
import { formatDuration } from "@/lib/stats/format";
import { knownWords } from "./chapter-words";
import { countChapterWords, readingWpm } from "./useBookOutline";

/** Minutes from `place` (or the start) to the end. */
export function minutesLeft(words: readonly number[], place: LibraryProgress | undefined, wpm: number): number {
  const at = place?.chapter ?? 0;
  const done = place?.totalPages ? Math.min(1, (place.page ?? 0) / place.totalPages) : 0;
  const left = words.slice(at).reduce((sum, w, i) => sum + (i === 0 ? w * (1 - done) : w), 0);
  return Math.round(left / wpm);
}

/** "3 h 1 min". */
export const minutesLabel = (minutes: number): string => formatDuration(Math.max(1, minutes) * 60);

/** Per file path, "3 h 1 min" to go. Books are measured one after another; pictures-only books are left out. */
export function useTimeLeft(filePaths: readonly string[], progress: Record<string, LibraryProgress>): ReadonlyMap<string, string> {
  const [measured, setMeasured] = React.useState<{ words: ReadonlyMap<string, number[]>; wpm: number }>({ words: new Map(), wpm: DEFAULT_WPM });
  const key = filePaths.join("\n");
  React.useEffect(() => {
    if (!key || !hasRpc()) return;
    let alive = true;
    void (async () => {
      const paths = key.split("\n");
      const wpm = await readingWpm();
      const known = paths.flatMap((p) => { const w = knownWords(p); return w ? [[p, w] as const] : []; });
      if (!alive) return;
      setMeasured((m) => ({ wpm, words: new Map([...m.words, ...known]) }));
      for (const p of paths) {
        if (knownWords(p)) continue;
        const words = await countChapterWords(p).catch(() => null);
        if (!alive) return;
        if (words) setMeasured((m) => ({ ...m, words: new Map(m.words).set(p, words) }));
      }
    })();
    return () => { alive = false; };
  }, [key]);
  return React.useMemo(() => {
    const out = new Map<string, string>();
    for (const [p, words] of measured.words) if (words.some((w) => w > 0)) out.set(p, minutesLabel(minutesLeft(words, progress[p], measured.wpm)));
    return out;
  }, [measured, progress]);
}
