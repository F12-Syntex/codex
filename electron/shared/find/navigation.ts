/**
 * Moving around inside a book: back/forward history and the "Go to" box (find stream).
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import type { ParaId } from "../pipeline/types";

// ── History ─────────────────────────────────────────────────────────────────

export interface Place {
  chapterIndex: number;
  /** First paragraph on the page; null on pages that aren't paragraphs (the contents page). */
  paraId: ParaId | null;
  /** The page, valid while the chapter still has `totalPages` pages. */
  page: number;
  totalPages: number;
  /** Only being looked at: the saved reading place is somewhere else. */
  held?: boolean;
}

export interface NavHistory {
  back: readonly Place[];
  forward: readonly Place[];
}

export const EMPTY_HISTORY: NavHistory = { back: [], forward: [] };
const MAX_PLACES = 100;

export function samePlace(a: Place | undefined, b: Place | undefined): boolean {
  if (!a || !b || a.chapterIndex !== b.chapterIndex) return false;
  return a.totalPages === b.totalPages ? a.page === b.page : a.paraId === b.paraId;
}

/** A repeat replaces the last entry: whether the place is being read or only looked at may have changed. */
const push = (list: readonly Place[], p: Place) => [...(samePlace(list[list.length - 1], p) ? list.slice(0, -1) : list), p].slice(-MAX_PLACES);

/** About to jump away from `from`. Like a browser, this drops the forward list. */
export function recordJump(h: NavHistory, from: Place): NavHistory {
  return { back: push(h.back, from), forward: [] };
}

function step(from: readonly Place[], onto: readonly Place[], here: Place) {
  const rest = from.slice();
  let to = rest.pop();
  while (to && samePlace(to, here)) to = rest.pop(); // nothing would move
  return to ? { to, rest, onto: push(onto, here) } : null;
}

export function goBack(h: NavHistory, here: Place): { history: NavHistory; to: Place } | null {
  const s = step(h.back, h.forward, here);
  return s && { to: s.to, history: { back: s.rest, forward: s.onto } };
}

export function goForward(h: NavHistory, here: Place): { history: NavHistory; to: Place } | null {
  const s = step(h.forward, h.back, here);
  return s && { to: s.to, history: { back: s.onto, forward: s.rest } };
}

// ── Go to ───────────────────────────────────────────────────────────────────

export interface GoToChapter {
  title: string;
  /** The number the reader shows for it; null for unnumbered pages. */
  number: number | null;
}

export type GoToTarget =
  | { kind: "chapter"; chapterIndex: number }
  /** `within` is how far into the chapter (0–1), `percent` how far into the book. */
  | { kind: "percent"; chapterIndex: number; within: number; percent: number };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, "\"").toLowerCase().replace(/\s+/g, " ").trim();

/** Inverse of `bookProgress` (src/lib/reading-progress.ts). */
export function atPercent(percent: number, totalChapters: number): GoToTarget | null {
  if (!(totalChapters > 0) || !(percent >= 0) || percent > 100) return null;
  const pos = (percent / 100) * totalChapters;
  const chapterIndex = Math.min(totalChapters - 1, Math.floor(pos + 1e-9));
  return { kind: "percent", chapterIndex, within: Math.min(1, Math.max(0, pos - chapterIndex)), percent };
}

/**
 * What the typed text could mean, best first: a chapter number ("12", "ch 12"), a place in the book
 * ("40%"), or a chapter title (accents ignored; words in any order).
 */
export function goToTargets(query: string, chapters: readonly GoToChapter[], limit = 8): GoToTarget[] {
  const q = fold(query);
  if (!q) return [];
  const out: GoToTarget[] = [];

  const pct = /^(\d{1,3}(?:[.,]\d+)?)\s*(?:%|percent)$/.exec(q);
  if (pct) {
    const t = atPercent(Number(pct[1].replace(",", ".")), chapters.length);
    return t ? [t] : [];
  }

  const num = /^(chapter|chap\.?|ch\.?|c|#)?\s*(\d{1,6})$/.exec(q);
  if (num) {
    const n = Number(num[2]);
    const i = chapters.findIndex((c) => c.number === n);
    if (i >= 0) out.push({ kind: "chapter", chapterIndex: i });
    if (!num[1]) {
      const t = atPercent(n, chapters.length);
      if (t) out.push(t);
    }
  }

  const words = q.split(" ");
  const scored: { i: number; score: number }[] = [];
  chapters.forEach((c, i) => {
    if (out.some((t) => t.kind === "chapter" && t.chapterIndex === i)) return;
    const title = fold(c.title);
    let score = 0;
    if (title === q) score = 4;
    else if (title.startsWith(q)) score = 3;
    else if (new RegExp(`(^|[^\\p{L}\\p{N}])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(title)) score = 2;
    else if (words.every((w) => title.includes(w))) score = 1;
    if (score > 0) scored.push({ i, score });
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  for (const s of scored) {
    if (out.length >= limit) break;
    out.push({ kind: "chapter", chapterIndex: s.i });
  }
  return out;
}

/** Index of the paragraph `within` (0–1) of the way through a chapter's text. */
export function paraAtFraction(paras: readonly { text: string }[], within: number): number {
  const total = paras.reduce((n, p) => n + p.text.length + 1, 0);
  let at = 0;
  for (let i = 0; i < paras.length; i++) {
    at += paras[i].text.length + 1;
    if (at > within * total) return i;
  }
  return Math.max(0, paras.length - 1);
}
