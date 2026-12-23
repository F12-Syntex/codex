"use client";

/**
 * useHighlights — the reader's own coloured highlights (`annotations` rows of kind "highlight").
 * They are drawn by the text pipeline (`highlightAnnotations` → `buildChapter`), so they show in
 * every variant of the chapter. A selection across paragraphs is one row per paragraph sharing a
 * `groupId`; colour changes and removal act on the whole group.
 */

import { useCallback, useEffect, useState } from "react";
import type { Annotation, AnnotationPatch, BookAnnotation, ChapterId } from "@shared/pipeline/types";
import type { HighlightColor } from "@shared/notes/types";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";
import type { SelectedSegment } from "../lib/highlight-selection";

export interface Highlights {
  items: BookAnnotation[];
  /** Highlight the selected segments. Selecting exactly an existing highlight recolours it. */
  add: (chapterId: ChapterId, segments: SelectedSegment[], color: HighlightColor) => Promise<void>;
  update: (ids: number[], patch: AnnotationPatch) => Promise<void>;
  /** Deletes the rows and returns them, for `restore`. */
  remove: (ids: number[]) => Promise<BookAnnotation[]>;
  restore: (rows: BookAnnotation[]) => Promise<void>;
}

const load = async (filePath: string) => (await book.annotations(filePath)).filter((a) => a.kind === "highlight");

export function useHighlights(filePath: string): Highlights {
  const [items, setItems] = useState<BookAnnotation[]>([]);

  useEffect(() => {
    if (!filePath || !hasRpc()) return;
    let alive = true;
    const refresh = () => {
      load(filePath)
        .then((list) => alive && setItems((cur) => (JSON.stringify(cur) === JSON.stringify(list) ? cur : list)))
        .catch((err) => console.warn("[reader] loading highlights failed", err));
    };
    refresh();
    // The Quotes window can change them: catch up when the reader is used again.
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      window.removeEventListener("focus", refresh);
    };
  }, [filePath]);

  const update = useCallback(async (ids: number[], patch: AnnotationPatch) => {
    const rows = await book.updateAnnotations(ids, patch);
    const byId = new Map(rows.map((r) => [r.id, r]));
    setItems((cur) => cur.map((a) => byId.get(a.id) ?? a));
  }, []);

  const add = useCallback(async (chapterId: ChapterId, segments: SelectedSegment[], color: HighlightColor) => {
    if (segments.length === 0) return;
    const same = segments.length === 1
      ? items.find((a) => a.chapterId === chapterId && a.paraId === segments[0].paraId && a.quote === segments[0].text && a.startOffset === segments[0].start)
      : undefined;
    if (same) {
      await update(same.groupId ? items.filter((a) => a.groupId === same.groupId).map((a) => a.id) : [same.id], { color });
      return;
    }
    const groupId = segments.length > 1 ? crypto.randomUUID() : undefined;
    const rows = await Promise.all(segments.map((s) => book.addAnnotation({
      filePath, chapterId, paraId: s.paraId, kind: "highlight", quote: s.text, startOffset: s.start, color, ...(groupId ? { groupId } : {}),
    })));
    setItems((cur) => [...cur, ...rows]);
  }, [filePath, items, update]);

  const remove = useCallback(async (ids: number[]) => {
    const rows = items.filter((a) => ids.includes(a.id));
    await Promise.all(ids.map((id) => book.deleteAnnotation(id)));
    setItems((cur) => cur.filter((a) => !ids.includes(a.id)));
    return rows;
  }, [items]);

  const restore = useCallback(async (rows: BookAnnotation[]) => {
    const back = await Promise.all(rows.map((a) => book.addAnnotation({
      filePath: a.filePath, chapterId: a.chapterId, paraId: a.paraId, kind: "highlight", text: a.text, quote: a.quote,
      color: a.color, startOffset: a.startOffset, groupId: a.groupId, createdAt: a.createdAt,
    })));
    setItems((cur) => [...cur, ...back]);
  }, []);

  return { items, add, update, remove, restore };
}

/** Pipeline input for one chapter: `base` (saved quotes) plus the coloured highlights. */
export function highlightAnnotations(base: Annotation[], items: BookAnnotation[], chapterId: ChapterId | null): Annotation[] {
  const own = items.filter((a) => a.chapterId === chapterId);
  if (own.length === 0) return base;
  return [...base, ...own.map((a): Annotation => ({
    kind: "highlight", paraId: a.paraId, quote: a.quote, id: `h${a.id}`, tone: a.color ?? "yellow",
    ...(a.startOffset !== undefined ? { near: a.startOffset } : {}),
    ...(a.text.trim() ? { noted: true } : {}),
  }))];
}
