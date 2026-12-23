/**
 * Literal text matcher for "Find in book" (find stream).
 *
 * PURE: no `electron`, Node or DOM imports. Used by main (whole-book scan, `book/find.ts`) and by
 * the page (highlighting the matches in view), so both always agree on what a match is.
 *
 * The query is compiled to one regular expression over the ORIGINAL text, so no folded copy of the
 * book is needed and offsets need no mapping back. Each query character becomes a class of
 * the characters that count as the same:
 *   - accents are ignored both ways (cafe = café = cafe + combining accent)
 *   - straight, curly and prime quotes match each other; so do hyphens and dashes, "..." and "…"
 *   - any run of whitespace matches any other, including line breaks and no-break spaces
 *   - soft hyphens and zero-width characters inside words are skipped
 */

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
}

export interface TextRange {
  start: number;
  end: number;
}

export interface Matcher {
  /** Next match at or after `from`, or null. */
  next(text: string, from?: number): TextRange | null;
  /** All matches, left to right, never overlapping. */
  all(text: string, limit?: number): TextRange[];
}

export const MAX_QUERY_LENGTH = 200;

const COMBINING = /[\u0300-\u036f]/g;
/** Invisible characters that may sit between any two characters of a word. */
const SKIP = "[\\u0300-\\u036f\\u00ad\\u200b-\\u200d\\u2060\\ufeff]*";
const SINGLE_QUOTES = "'\u2018\u2019\u201a\u201b\u02bc\u02b9\u2032`\u00b4\uff07";
const DOUBLE_QUOTES = "\"\u201c\u201d\u201e\u201f\u2033\uff02";
const DASHES = "-\u2010\u2011\u2012\u2013\u2014\u2015\u2212";

/** Letters whose base isn't found by Unicode decomposition. */
const EXTRA: Record<string, string> = { ø: "o", ł: "l", đ: "d", ħ: "h", ŧ: "t", ı: "i", ŀ: "l", ʻ: "'" };

const baseOf = (ch: string): string => EXTRA[ch.toLowerCase()] ?? ch.normalize("NFD").replace(COMBINING, "");

/** base letter (lowercase) → every precomposed Latin/Greek letter with that base. */
let variants: Map<string, string[]> | null = null;
function variantsOf(base: string): string[] {
  if (!variants) {
    variants = new Map();
    for (const [from, to] of [[0xc0, 0x24f], [0x370, 0x3ff], [0x1e00, 0x1fff]]) {
      for (let c = from; c <= to; c++) {
        const ch = String.fromCharCode(c);
        const b = baseOf(ch).toLowerCase();
        if (b.length !== 1 || b === ch) continue;
        const l = variants.get(b);
        if (l) l.push(ch);
        else variants.set(b, [ch]);
      }
    }
  }
  return variants.get(base) ?? [];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
const isUpper = (s: string) => s !== s.toLowerCase();

function classOf(ch: string, matchCase: boolean): string {
  if (SINGLE_QUOTES.includes(ch)) return `[${escapeRe(SINGLE_QUOTES)}]`;
  if (DOUBLE_QUOTES.includes(ch)) return `[${escapeRe(DOUBLE_QUOTES)}]`;
  if (DASHES.includes(ch)) return `[${escapeRe(DASHES)}]`;
  const folded = baseOf(ch);
  const base = folded.length === 1 ? folded : ch;
  const upper = isUpper(ch);
  const set = new Set([base, ch, ...variantsOf(base.toLowerCase())]);
  const out = new Set<string>();
  for (const c of set) {
    if (matchCase) {
      if (isUpper(c) === upper) out.add(c);
      continue;
    }
    for (const v of [c, c.toLowerCase(), c.toUpperCase()]) if (v.length === c.length) out.add(v);
  }
  const list = Array.from(out);
  if (list.length === 1) return escapeRe(list[0]);
  // Astral characters can't go in a class without the `u` flag.
  return list.every((c) => c.length === 1) ? `[${list.map(escapeRe).join("")}]` : `(?:${list.map(escapeRe).join("|")})`;
}

const WORD = /[\p{L}\p{M}\p{N}_]/u;

/** Is there a word character right before / right after offset `at`? */
function wordCharAt(text: string, at: number, dir: -1 | 1): boolean {
  let i = dir < 0 ? at - 1 : at;
  if (i < 0 || i >= text.length) return false;
  const c = text.charCodeAt(i);
  if (dir < 0 && c >= 0xdc00 && c <= 0xdfff && i > 0) i--;
  return WORD.test(String.fromCodePoint(text.codePointAt(i)!));
}

/** Null when the query is empty (or only invisible characters). */
export function compileFind(query: string, opts: FindOptions): Matcher | null {
  const q = query.slice(0, MAX_QUERY_LENGTH).normalize("NFC").replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "").replace(/\u2026/g, "...").trim();
  if (!q) return null;
  let src = "";
  const parts = q.split(/(\s+|\.{3})/).filter(Boolean);
  parts.forEach((part, k) => {
    if (/^\s/.test(part)) { src += "\\s+"; return; }
    if (part === "...") { src += "(?:\u2026|\\.\\s?\\.\\s?\\.)"; return; }
    const chars = Array.from(part);
    chars.forEach((ch, i) => {
      src += classOf(ch, opts.matchCase) + (k < parts.length - 1 || i < chars.length - 1 ? SKIP : "[\\u0300-\\u036f]*");
    });
  });
  const re = new RegExp(src, "g");
  // A query that starts or ends with punctuation has no word edge on that side to respect.
  const first = WORD.test(Array.from(q)[0]);
  const last = WORD.test(Array.from(q).pop()!);

  const next = (text: string, from = 0): TextRange | null => {
    re.lastIndex = from;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const start = m.index;
      const end = start + m[0].length;
      if (opts.wholeWord && ((first && wordCharAt(text, start, -1)) || (last && wordCharAt(text, end, 1)))) {
        re.lastIndex = start + 1;
        continue;
      }
      return { start, end };
    }
    return null;
  };
  return {
    next,
    all: (text, limit = Infinity) => {
      const out: TextRange[] = [];
      for (let r = next(text); r && out.length < limit; r = next(text, r.end)) out.push(r);
      return out;
    },
  };
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

/** The match with a little of the text around it, cut at word edges, on one line. */
export function snippetOf(text: string, r: TextRange, before = 36, after = 90): Snippet {
  let from = Math.max(0, r.start - before);
  if (from > 0) {
    const sp = text.slice(from, r.start).search(/\s/);
    if (sp >= 0) from += sp + 1;
  }
  let to = Math.min(text.length, r.end + after);
  if (to < text.length) {
    const cut = text.slice(r.end, to).replace(/\S+$/, "");
    if (cut.trim()) to = r.end + cut.length;
  }
  const line = (s: string) => s.replace(/\s+/g, " ");
  return {
    before: (from > 0 ? "…" : "") + line(text.slice(from, r.start)).trimStart(),
    match: line(text.slice(r.start, r.end)),
    after: line(text.slice(r.end, to)).trimEnd() + (to < text.length ? "…" : ""),
  };
}
