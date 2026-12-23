/**
 * Prepares a rendered chapter for full-cast reading: finds its lines, cuts it into requests for
 * the `chapter.speakers` task, and combines the answers with what the page says outright.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { tokenizeVisible } from "../pipeline/speech";
import type { ParaId, RenderedPara } from "../pipeline/types";
import { attributeByTags, quotesOf, speakerBadges, splitDialogue } from "./dialogue";
import type { DialogueSpan, LineSpeaker, RosterEntry, SpeakersInput, SpeakersOutput } from "./types";

export interface CastPara {
  id: ParaId;
  /** Index in the rendered chapter. */
  index: number;
  /** What the page shows (names as displayed); attribution reads this. */
  text: string;
  spans: DialogueSpan[];
  badges: { at: number; name: string }[];
  /** What is spoken; pronunciation replacements can make it differ from `text`. */
  speech: string;
  /** Spans of `speech`, or null when its lines don't match the page's. */
  speechSpans: DialogueSpan[] | null;
}

export function prepareCastParas(paras: readonly RenderedPara[]): CastPara[] {
  const out: CastPara[] = [];
  paras.forEach((p, index) => {
    if (p.hidden || !p.speech) return;
    const { text } = tokenizeVisible(p.html);
    const spans = splitDialogue(text);
    const speechSpans = splitDialogue(p.speech.text);
    const aligned = quotesOf(speechSpans).length === quotesOf(spans).length;
    out.push({ id: p.id, index, text, spans, badges: speakerBadges(p.html), speech: p.speech.text, speechSpans: aligned ? speechSpans : null });
  });
  return out;
}

export const CHUNK_CHARS = 8000;
export const CHUNK_QUOTES = 80;

/** Consecutive paragraphs per request; stretches without a single quoted line are left out. */
export function chunkCastParas(paras: readonly CastPara[]): CastPara[][] {
  const chunks: CastPara[][] = [];
  let cur: CastPara[] = [];
  let chars = 0;
  let quotes = 0;
  const flush = () => {
    if (quotes > 0) chunks.push(cur);
    cur = [];
    chars = quotes = 0;
  };
  for (const p of paras) {
    const q = quotesOf(p.spans).length;
    if (cur.length > 0 && (chars + p.text.length > CHUNK_CHARS || quotes + q > CHUNK_QUOTES)) flush();
    cur.push(p);
    chars += p.text.length;
    quotes += q;
  }
  flush();
  return chunks;
}

export function toSpeakersParas(chunk: readonly CastPara[]): SpeakersInput["paras"] {
  return chunk.map((p) => ({ id: p.id, text: p.text, quotes: quotesOf(p.spans).map((s): [number, number] => [s.start, s.end]) }));
}

/** Speaker of every line: the AI's answer, else what the page says outright. */
export function resolveLines(paras: readonly CastPara[], ai: SpeakersOutput["lines"], roster: readonly RosterEntry[]): Map<ParaId, LineSpeaker[]> {
  const tags = attributeByTags(paras, roster);
  return new Map(paras.map((p, i) => [p.id, tags[i].map((tag, k) => {
    // An answer for another version of the paragraph only counts if it has the same lines.
    const a = ai[p.id]?.length === tags[i].length ? ai[p.id][k] : undefined;
    return a === null ? null : a || tag;
  })]));
}
