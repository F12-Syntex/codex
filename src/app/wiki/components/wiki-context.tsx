"use client";

/** One book's wiki as its pages see it: what may be shown, how chapters are named, and every change. */

import * as React from "react";
import { indexNames, type NameIndex } from "@shared/knowledge/name-links";
import type { Frontier, WikiEdit, WikiEntryListItem, WikiSnapshot } from "@shared/knowledge/types";
import { useLibrary } from "@/components/shell/library-context";
import { knowledge } from "@/lib/knowledge/bridge";
import { useFrontier, useWikiSnapshot } from "@/lib/knowledge/useKnowledge";
import { useBookOutline, type OutlineChapter } from "@/lib/library/useBookOutline";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";

/** An ungated read, for this visit only. */
const SHOW_ALL: Frontier = { chapterIndex: -1, mode: "off" };

export type WikiSection = "story" | "graph" | "hero";

export interface Wiki {
  item: MockItem;
  /** Null while loading. */
  snap: WikiSnapshot | null;
  error: string | null;
  frontier: Frontier | null;
  /** The frontier to pass to entry reads; null uses the book's own. */
  requested: Frontier | null;
  /** Only what has been read is shown. */
  gated: boolean;
  showAll: boolean;
  setShowAll: (v: boolean) => void;
  entries: ReadonlyMap<string, WikiEntryListItem>;
  /** Their names, for finding them in a text. */
  names: NameIndex;
  /** The protagonist, when the wiki knows one. */
  heroId: string | null;
  chapter: (index: number) => OutlineChapter | undefined;
  /** The number the reader shows, or null for a page outside the story. */
  chapterNo: (index: number) => number | null;
  /** "chapter 1", "chapters 1 to 5". */
  chapterSpan: (from: number, to: number) => string;
  openEntry: (id: string) => void;
  openSection: (s: WikiSection) => void;
  /** Open the book at a paragraph. */
  openPassage: (chapterIndex: number, paraId: string) => void;
  /** Make changes, tell what happened and offer to undo them. False when nothing changed. */
  apply: (edits: WikiEdit[], done: string) => Promise<boolean>;
  undo: (undoId: number) => Promise<void>;
}

const Context = React.createContext<Wiki | null>(null);

export function useWiki(): Wiki {
  const w = React.useContext(Context);
  if (!w) throw new Error("useWiki needs a WikiProvider");
  return w;
}

export function WikiProvider({ item, children }: { item: MockItem; children: React.ReactNode }) {
  const { toast, read } = useLibrary();
  const filePath = item.filePath;
  const [showAll, setShowAll] = React.useState(false);
  const requested = showAll ? SHOW_ALL : null;
  const frontier = useFrontier(filePath);
  const { data: snap, error, refresh } = useWikiSnapshot(filePath, requested);
  const { chapters } = useBookOutline(filePath);

  const entries = React.useMemo(() => new Map((snap?.entries ?? []).map((e) => [e.id, e])), [snap]);
  const names = React.useMemo(() => indexNames(entries.values()), [entries]);
  const heroId = snap?.mc?.entityId ?? null;

  const value = React.useMemo<Wiki>(() => {
    const chapter = (i: number) => chapters?.[i];
    const chapterNo = (i: number) => (chapters ? chapters[i]?.number ?? null : i + 1);
    const say = (message: string, more: object = {}) => toast({ id: "wiki", message, ...more });
    const undo = async (undoId: number) => {
      const ok = await knowledge.undoEdit(filePath, undoId).catch(() => false);
      if (!ok) say("Couldn't undo that change", { tone: "danger" });
      refresh();
    };
    return {
      item, snap, error, frontier, requested, showAll, setShowAll, entries, names, heroId, chapter, chapterNo, undo,
      gated: !showAll && frontier?.mode !== "off",
      chapterSpan: (from, to) => {
        const [a, b] = [chapterNo(from) ?? from + 1, chapterNo(to) ?? to + 1];
        return b > a ? `chapters ${a} to ${b}` : `chapter ${a}`;
      },
      openEntry: (entryId) => navigate({ view: "wiki", book: filePath, entryId }),
      openSection: (s) => navigate({ view: "wiki", book: filePath, ...(s === "story" ? {} : { tab: s }) }),
      openPassage: (index, paraId) => {
        const chapterId = chapters?.[index]?.id;
        if (chapterId) read(item, { reveal: { chapterId, paraId } });
      },
      apply: async (edits, done) => {
        const res = await knowledge.applyEdits(filePath, edits).catch(() => null);
        refresh();
        if (!res || res.applied === 0) {
          say("Couldn't save that change", { tone: "danger" });
          return false;
        }
        const ids = res.undoIds ?? [];
        // Newest first, so each step finds the state it left behind.
        const revert = async () => { for (const id of [...ids].reverse()) await undo(id); };
        say(res.failed.length ? `${done}, but part of it didn't work` : done, ids.length ? { action: { label: "Undo", run: () => void revert() } } : {});
        return true;
      },
    };
  }, [item, filePath, snap, error, frontier, requested, showAll, entries, names, heroId, chapters, toast, read, refresh]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
