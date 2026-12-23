"use client";

/**
 * State of the Find panel: query → `book:find` in main (whole book) → grouped results, the selected
 * match, and recent searches. Highlighting on the page is `useFindHighlights`, below.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compileFind } from "@shared/find/matcher";
import type { FindGroup, FindHit, FindResult } from "@shared/find/types";
import { book as bookRpc } from "@/lib/book/bridge";
import { contentOf, domText } from "../lib/dom-text";

export interface FoundAt {
  group: FindGroup;
  hit: FindHit;
}

const DEBOUNCE_MS = 110;
const MAX_RECENT = 8;

interface Options {
  filePath: string;
  open: boolean;
  /** Last paragraph on the open page (what counts as seen besides the reading position). */
  here: { chapterIndex: number; first: number; last: number };
  onJump: (at: FoundAt) => void;
}

export function useFindInBook({ filePath, open, here, onJump }: Options) {
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  /** The latest answer and the question it answers; `result: null` = the search failed. */
  const [answer, setAnswer] = useState<{ to: string; result: FindResult | null } | null>(null);
  /** The query for which the reader asked to see matches further ahead. */
  const [aheadFor, setAheadFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ of: string; chapterIndex: number; k: number } | null>(null);
  const [recent, setRecent] = useState<string[]>([]);

  // Closing the panel hides what's ahead again.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setAheadFor(null);
  }

  const hereRef = useRef(here);
  useEffect(() => { hereRef.current = here; });

  const key = JSON.stringify([query.trim(), matchCase, wholeWord]);
  const includeAhead = aheadFor === query.trim();
  const question = `${key}${includeAhead}`;
  const asking = open && query.trim() !== "";
  // While a new search runs, the previous results stay up (dimmed).
  const result = asking ? answer?.result ?? null : null;
  const searching = asking && answer?.to !== question;
  const failed = !searching && !!answer && !answer.result;
  // A different search starts from the top again; showing what's ahead keeps the selection.
  const active = selected?.of === key ? selected : null;
  const request = useCallback((chapterIndex?: number) => bookRpc.find(filePath, {
    query, matchCase, wholeWord, includeAhead, chapterIndex,
    here: { chapterIndex: hereRef.current.chapterIndex, paraIndex: hereRef.current.last },
  }), [filePath, query, matchCase, wholeWord, includeAhead]);

  // Live results. Main drops a running search as soon as a newer one arrives.
  useEffect(() => {
    if (!asking) return;
    let live = true;
    const t = setTimeout(() => {
      request().then(
        (r) => { if (live && !r.cancelled) setAnswer({ to: question, result: r }); },
        () => { if (live) setAnswer({ to: question, result: null }); },
      );
    }, DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [asking, question, request]);

  // ── Recent searches (per book) ──
  const recentKey = `findRecent:${filePath}`;
  useEffect(() => {
    let live = true;
    void window.electronAPI?.getSetting(recentKey).then((raw) => {
      if (!live || !raw) return;
      try {
        const list: unknown = JSON.parse(raw);
        if (Array.isArray(list)) setRecent(list.filter((x): x is string => typeof x === "string").slice(0, MAX_RECENT));
      } catch { /* ignore a corrupt list */ }
    });
    return () => { live = false; };
  }, [recentKey]);
  const saveRecent = useCallback((list: string[]) => {
    setRecent(list);
    void window.electronAPI?.setSetting(recentKey, JSON.stringify(list));
  }, [recentKey]);
  const remember = useCallback(() => {
    const q = query.trim();
    if (!q || recent[0] === q) return;
    saveRecent([q, ...recent.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT));
  }, [query, recent, saveRecent]);

  // ── Moving between matches ──
  /** Matches of a chapter whose text wasn't in the first response. */
  const loadGroup = useCallback(async (chapterIndex: number): Promise<FindGroup | null> => {
    const r = await request(chapterIndex).catch(() => null);
    const g = r?.groups[0];
    if (!g) return null;
    setAnswer((cur) => (cur?.result && cur.to === question
      ? { ...cur, result: { ...cur.result, groups: cur.result.groups.map((x) => (x.chapterIndex === chapterIndex ? g : x)) } }
      : cur));
    return g;
  }, [request, question]);

  const select = useCallback(async (chapterIndex: number, k: number) => {
    let group = result?.groups.find((g) => g.chapterIndex === chapterIndex) ?? null;
    if (group && group.hits.length === 0) group = await loadGroup(chapterIndex);
    const at = k < 0 ? (group?.hits.length ?? 0) - 1 : k;
    const hit = group?.hits[at];
    if (!group || !hit) return;
    setSelected({ of: key, chapterIndex, k: at });
    remember();
    onJump({ group, hit });
  }, [key, result, loadGroup, remember, onJump]);

  const step = useCallback((dir: 1 | -1) => {
    const groups = result?.groups ?? [];
    if (groups.length === 0) return;
    if (!active) {
      // Start from the open page: the first match on it or after it (going back: the last before it).
      const { chapterIndex, first } = hereRef.current;
      const before = (g: FindGroup, h: FindHit) => g.chapterIndex < chapterIndex || (g.chapterIndex === chapterIndex && h.paraIndex < first);
      if (dir > 0) {
        for (const g of groups) {
          if (g.chapterIndex < chapterIndex) continue;
          const k = g.hits.length === 0 ? 0 : g.hits.findIndex((h) => !before(g, h));
          if (k >= 0) { void select(g.chapterIndex, k); return; }
        }
        void select(groups[0].chapterIndex, 0);
      } else {
        for (const g of [...groups].reverse()) {
          if (g.chapterIndex > chapterIndex) continue;
          const k = g.hits.length === 0 ? -1 : g.hits.findLastIndex((h) => before(g, h));
          if (k >= 0 || g.hits.length === 0) { void select(g.chapterIndex, k); return; }
        }
        void select(groups[groups.length - 1].chapterIndex, -1);
      }
      return;
    }
    const gi = groups.findIndex((g) => g.chapterIndex === active.chapterIndex);
    const g = groups[gi];
    if (!g) return;
    const k = active.k + dir;
    if (k >= 0 && k < g.count) { void select(g.chapterIndex, k); return; }
    const n = groups[(gi + dir + groups.length) % groups.length];
    void select(n.chapterIndex, dir > 0 ? 0 : -1);
  }, [result, active, select]);

  /** 1-based position of the selected match among all of them. */
  const position = useMemo(() => {
    if (!active || !result) return 0;
    let n = 0;
    for (const g of result.groups) {
      if (g.chapterIndex === active.chapterIndex) return n + active.k + 1;
      n += g.count;
    }
    return 0;
  }, [active, result]);

  const matcher = useMemo(() => (open ? compileFind(query, { matchCase, wholeWord }) : null), [open, query, matchCase, wholeWord]);
  const activeHit = active ? result?.groups.find((g) => g.chapterIndex === active.chapterIndex)?.hits[active.k] ?? null : null;

  return {
    query, setQuery, matchCase, setMatchCase, wholeWord, setWholeWord,
    result, failed, searching, active, activeHit, position, matcher,
    select, step, loadGroup,
    showAhead: () => setAheadFor(query.trim()),
    recent, clearRecent: () => saveRecent([]),
  };
}

export type FindState = ReturnType<typeof useFindInBook>;

/**
 * Highlights every match on the page and the selected one, with the CSS Custom Highlight API: the
 * text's DOM isn't touched, so nothing re-paginates and read-aloud word positions stay valid.
 */
export function useFindHighlights(
  rootRef: React.RefObject<HTMLElement | null>,
  matcher: FindState["matcher"],
  active: { paraId: string; nth: number } | null,
) {
  const paraId = active?.paraId;
  const nth = active?.nth;
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !matcher || typeof CSS === "undefined" || !CSS.highlights) return;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const all = new Highlight();
      const current = new Highlight();
      current.priority = 1;
      for (const el of root.querySelectorAll<HTMLElement>("[data-para-id]")) {
        const d = domText(contentOf(el));
        const ranges = matcher.all(d.text);
        // A rewritten paragraph may hold fewer matches than the original: use its last one.
        const at = el.dataset.paraId === paraId && nth !== undefined ? Math.min(nth, ranges.length - 1) : -1;
        ranges.forEach((r, i) => {
          const range = d.range(r.start, r.end);
          if (range) (i === at ? current : all).add(range);
        });
      }
      CSS.highlights.set("codex-find", all);
      CSS.highlights.set("codex-find-current", current);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    paint();
    // The page re-renders on chapter changes, entity updates, text size…: repaint what's there.
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
      CSS.highlights.delete("codex-find");
      CSS.highlights.delete("codex-find-current");
    };
  }, [rootRef, matcher, paraId, nth]);
}
