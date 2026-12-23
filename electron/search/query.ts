/**
 * Query parsing, FTS5 expressions and highlighted snippets for text search. Pure.
 *
 * Words are ANDed, "quoted words" match as a phrase, and the last word also matches as a prefix
 * while it is being typed. Matching ignores case and accents, like the index's tokenizer.
 */

import type { SnippetPart } from "../shared/search/types";

/** Tokens that must appear next to each other. A plain word is a phrase of one token. */
export interface Phrase {
  tokens: string[];
  /** The last token may continue ("light" finds "lighthouse"). */
  prefix: boolean;
}

const MAX_PHRASES = 12;
const MIN_PREFIX = 3;
const WORD = /[\p{L}\p{N}]+/gu;
/** Scripts written without spaces: the tokenizer makes one token per run, so scan instead. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * Lower-cased, accents removed, with the same length as the input so offsets carry over.
 * Like the index's tokenizer, only Latin letters lose their marks: й, が and 한 are letters of their own.
 */
export function fold(text: string): string {
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase();
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const base = c < "\x80" ? c : c.normalize("NFD")[0];
    out += (/[a-z]/i.test(base) ? base : c).toLowerCase()[0];
  }
  return out;
}

export function isUnspaced(query: string): boolean {
  return UNSPACED.test(query);
}

export function parseQuery(raw: string): Phrase[] {
  const query = raw.normalize("NFC").slice(0, 300);
  const out: Phrase[] = [];
  const seen = new Set<string>();
  // Closed quotes are phrases; an unclosed quote (still typing) runs to the end.
  for (const m of query.matchAll(/["“”]([^"“”]*)(["“”]|$)|[^\s"“”]+/gu)) {
    const quoted = m[1] !== undefined;
    const tokens = fold(quoted ? m[1] : m[0]).match(WORD) ?? [];
    if (tokens.length === 0) continue;
    const atEnd = m.index + m[0].length === query.length;
    const typing = atEnd && (!quoted || m[2] === "");
    const prefix = typing && tokens[tokens.length - 1].length >= MIN_PREFIX;
    const key = tokens.join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ tokens, prefix });
    if (out.length >= MAX_PHRASES) break;
  }
  return out;
}

/** Tokens are letters and digits only, so quoting is enough to make them literal. */
export function ftsPhrase(p: Phrase): string {
  return `"${p.tokens.join(" ")}"${p.prefix ? " *" : ""}`;
}

export function ftsQuery(phrases: readonly Phrase[], op: "AND" | "OR"): string {
  return phrases.map(ftsPhrase).join(` ${op} `);
}

const SEP = "[^\\p{L}\\p{N}]+";

/** Matches any of the phrases in folded text. `loose` drops word boundaries (unspaced scripts). */
export function phraseRegex(phrases: readonly Phrase[], loose = false): RegExp {
  // Longest first, so a phrase wins over its own words.
  const alts = [...phrases]
    .sort((a, b) => b.tokens.join(" ").length - a.tokens.join(" ").length)
    .map((p) => p.tokens.join(SEP) + (loose ? "" : p.prefix ? "[\\p{L}\\p{N}]*" : "(?![\\p{L}\\p{N}])"));
  return new RegExp(`${loose ? "" : "(?<![\\p{L}\\p{N}])"}(?:${alts.join("|")})`, "gu");
}

/** About `width` characters of `text` around the densest matches, split into plain and hit parts. */
export function snippetOf(text: string, re: RegExp, width = 220): SnippetPart[] {
  const hits: [number, number][] = [];
  for (const m of fold(text).matchAll(re)) {
    if (m[0].length === 0) continue;
    const last = hits[hits.length - 1];
    // Neighbouring words read as one highlight.
    if (last && /^\s+$/.test(text.slice(last[1], m.index))) last[1] = m.index + m[0].length;
    else hits.push([m.index, m.index + m[0].length]);
    if (hits.length >= 200) break;
  }
  let start = 0;
  let end = text.length;
  if (text.length > width) {
    // The window that starts at the match with the most matches after it.
    let best = 0;
    let bestN = 0;
    for (let i = 0; i < hits.length; i++) {
      let n = 0;
      while (i + n < hits.length && hits[i + n][1] <= hits[i][0] + width * 0.7) n++;
      if (n > bestN) [best, bestN] = [i, n];
    }
    const at = hits.length ? hits[best][0] : 0;
    start = Math.max(0, Math.min(text.length - width, at - Math.floor(width * 0.3)));
    end = Math.min(text.length, start + width);
    // Prefer whole words at the edges.
    if (start > 0) {
      const sp = text.indexOf(" ", start);
      if (sp !== -1 && sp < at) start = sp + 1;
    }
    if (end < text.length) {
      const sp = text.lastIndexOf(" ", end);
      if (sp > at + (hits.length ? hits[best][1] - at : 0)) end = sp;
    }
  }
  const parts: SnippetPart[] = [];
  const plain = (s: string) => {
    if (!s) return;
    const last = parts[parts.length - 1];
    if (last && !last.hit) last.text += s;
    else parts.push({ text: s });
  };
  if (start > 0) plain("…");
  let pos = start;
  for (const [a, b] of hits) {
    if (a < pos || b > end) continue;
    plain(text.slice(pos, a));
    parts.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  plain(text.slice(pos, end));
  if (end < text.length) plain("…");
  return parts;
}
