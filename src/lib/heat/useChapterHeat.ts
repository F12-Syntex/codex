"use client";

/** The heat scores of a book, kept up to date while chapters are being scored. */

import * as React from "react";
import type { BookHeat, ChapterHeat } from "@shared/heat/types";
import { onAIEvent } from "@/lib/ai/events";
import { hasRpc } from "@/lib/ai/rpc";
import { onReturn } from "@/lib/shell/reader-session";
import { heatApi } from "./bridge";

/** What a chapter list needs. Changes only when scores do. */
export interface HeatList {
  /** Chapters with a score. */
  count: number;
  /** Last chapter that may have one. */
  readTo: number;
  scoreOf: (chapterIndex: number) => number | null;
  /** Show and change a chapter's score, beside `anchor`. */
  open: (chapterIndex: number, title: string, anchor: HTMLElement) => void;
}

const NONE: BookHeat = { chapters: [], readTo: -1, run: null };

export function useChapterHeat(filePath: string): BookHeat & { byIndex: ReadonlyMap<number, ChapterHeat> } {
  const [state, setState] = React.useState<{ filePath: string; heat: BookHeat }>({ filePath, heat: NONE });
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    const load = () => heatApi.get(filePath).then((heat) => { if (alive) setState({ filePath, heat }); }, () => undefined);
    void load();
    const offEvent = onAIEvent("heat", (e) => { if (e.filePath === filePath) void load(); });
    const offReturn = onReturn(load);
    return () => {
      alive = false;
      offEvent();
      offReturn();
    };
  }, [filePath]);
  const heat = state.filePath === filePath ? state.heat : NONE;
  return React.useMemo(() => ({ ...heat, byIndex: new Map(heat.chapters.map((c) => [c.chapterIndex, c])) }), [heat]);
}
