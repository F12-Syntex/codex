/**
 * Map text the reader selected on the page (display variant: lexicon applied, maybe a Concise /
 * Polish rewrite) back to the SOURCE paragraph, so AI inputs reason about the book as written
 * (AI_AUDIT §4.5: AI inputs never see display transforms; QA-P2-8). Pure.
 */

import type { Lexicon } from "./types";
import { locateQuote, locateQuoteFuzzy } from "./annotate";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Undo display word replacements (to → from), best effort: case is not restored. */
export function unapplyLexiconText(text: string, lexicon: Lexicon | null | undefined): string {
  let out = text;
  for (const e of lexicon?.entries ?? []) {
    if (e.scope === "speech" || !e.to || !e.from) continue;
    const re = e.match === "exact" ? new RegExp(escapeRe(e.to), "g") : new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(e.to)}(?![\\p{L}\\p{N}])`, "giu");
    out = out.replace(re, e.from);
  }
  return out;
}

export interface SourceSelection {
  /** The selection's text as written in the source paragraph. */
  text: string;
  start: number;
  end: number;
}

/**
 * Where `displayText` (selected on the page) is in `sourceText`: exact match, then the text with
 * word replacements undone, then the best word-overlap span (a rewritten variant). Null if the
 * selection can't be located (callers keep the display text as a hint).
 */
export function locateInSource(sourceText: string, displayText: string, lexicon?: Lexicon | null): SourceSelection | null {
  if (!sourceText || !displayText.trim()) return null;
  const candidates = [displayText];
  const undone = unapplyLexiconText(displayText, lexicon);
  if (undone !== displayText) candidates.push(undone);
  for (const c of candidates) {
    const loc = locateQuote(sourceText, c);
    if (loc) return { ...loc, text: sourceText.slice(loc.start, loc.end) };
  }
  for (const c of candidates) {
    const loc = locateQuoteFuzzy(sourceText, c);
    if (loc) return { ...loc, text: sourceText.slice(loc.start, loc.end) };
  }
  return null;
}

/**
 * What to keep of text the reader marked in a reworded paragraph: the author's own words, so a
 * saved quote or highlight never puts the rewording in the author's mouth. Null when the text is
 * already the book's (keep it as selected) or its place can't be found.
 */
export function authorWords(sourceText: string, displayText: string, lexicon?: Lexicon | null): SourceSelection | null {
  const loc = locateInSource(sourceText, displayText, lexicon);
  if (!loc) return null;
  const same = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const shown = same(displayText);
  return same(loc.text) === shown || same(loc.text) === same(unapplyLexiconText(displayText, lexicon)) ? null : wholeSentences(sourceText, displayText, loc);
}

/** The author's text behind a paragraph on the page: all of it where the page shows several source
 *  paragraphs as one (a game card, a merge by AI formatting). Undefined for an unknown paragraph. */
export function sourceTextOf(source: readonly { id: string; text: string }[], covers: readonly string[]): string | undefined {
  const texts = source.filter((p) => covers.includes(p.id)).map((p) => p.text);
  return texts.length > 0 ? texts.join("\n") : undefined;
}

/** The match runs from shared word to shared word. Where whole sentences were marked, take in the
 *  few words before it that open the author's sentence, and the punctuation that closes it. */
function wholeSentences(source: string, shown: string, loc: SourceSelection): SourceSelection {
  let { start, end } = loc;
  const t = shown.trim();
  if (/^[“"‘'([]?\p{Lu}/u.test(t)) {
    const opening = /(?:^|[.!?…]["”’')\]]*\s+)([^.!?…]{0,40})$/u.exec(source.slice(0, start));
    if (opening) start -= opening[1].length;
  }
  if (/[.!?…]["”’')\]]*$/u.test(t)) end += /^[.!?…]*["”’')\]]*/u.exec(source.slice(end))![0].length;
  return { text: source.slice(start, end), start, end };
}

/**
 * The same place in another wording of a paragraph: `offset` characters into a text of `from`
 * characters, carried over to one of `to`. Unknown `from` (saved by an older version) keeps it.
 */
export function scaleOffset(offset: number, from: number | undefined, to: number): number {
  if (!from || from === to || to <= 0) return offset;
  return Math.min(to - 1, Math.round((offset / from) * to));
}
