/**
 * Command palette matching and ranking (Ctrl+K). A query is split into words; every word must match
 * some field of an entry, and better kinds of match always beat worse ones:
 * whole text > start of text > start of a word > inside a word > initials > typo > scattered letters.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

export type MatchRange = [start: number, end: number];

export interface FieldMatch {
  score: number;
  /** Matched character ranges in the original text, sorted and merged (for highlighting). */
  ranges: MatchRange[];
}

export interface RankField {
  text: string;
  /** Relative importance, 0–1 (title 1, author 0.8…). */
  weight?: number;
}

export interface Ranked<T> {
  item: T;
  score: number;
  /** Matched ranges per field, in the order of `fields(item)`. */
  ranges: MatchRange[][];
}

const SCORE = { exact: 1000, prefix: 850, word: 650, inside: 420, initials: 360, typo: 260, scattered: 120 } as const;

/** Lower-cases and strips accents, one output character per input character so indexes line up. */
export function fold(text: string): string {
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase();
  let out = "";
  for (let i = 0; i < text.length; i++) out += text[i].normalize("NFD")[0].toLowerCase()[0] ?? text[i];
  return out;
}

const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

function wordStarts(folded: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < folded.length; i++) if (isWordChar(folded[i]) && !isWordChar(folded[i - 1])) out.push(i);
  return out;
}

/** True when `a` and `b` differ by at most one insertion, deletion, substitution or swap. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const ra = a.slice(i);
  const rb = b.slice(i);
  return (
    ra.slice(1) === rb.slice(1) ||
    ra.slice(1) === rb ||
    ra === rb.slice(1) ||
    (ra.length > 1 && ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2))
  );
}

/** Best match of one already-folded word in one already-folded text, or null. */
function matchWord(q: string, text: string): FieldMatch | null {
  if (!q || !text) return null;
  if (q === text) return { score: SCORE.exact, ranges: [[0, text.length]] };
  // Shorter texts win ties: "Dune" before "Dune Messiah".
  const brevity = 40 * (1 - Math.min(text.length, 120) / 120);
  const starts = wordStarts(text);

  let inside = -1;
  for (let at = text.indexOf(q); at !== -1; at = text.indexOf(q, at + 1)) {
    if (at === 0) return { score: SCORE.prefix + brevity, ranges: [[0, q.length]] };
    if (!isWordChar(text[at - 1])) {
      const whole = !isWordChar(text[at + q.length]) ? 30 : 0;
      return { score: SCORE.word + whole + brevity - Math.min(at, 60) / 4, ranges: [[at, at + q.length]] };
    }
    if (inside === -1) inside = at;
  }
  if (inside !== -1) return { score: SCORE.inside + brevity - Math.min(inside, 60) / 4, ranges: [[inside, inside + q.length]] };
  if (q.length < 2) return null;

  // Initials: "lotr" → "Lord of the Rings".
  for (let s = 0; s + q.length <= starts.length; s++) {
    let k = 0;
    while (k < q.length && text[starts[s + k]] === q[k]) k++;
    if (k === q.length) {
      return { score: SCORE.initials + brevity - s * 5, ranges: starts.slice(s, s + k).map((p): MatchRange => [p, p + 1]) };
    }
  }

  // One typo in a word (or in the start of a longer word).
  if (q.length >= 4) {
    for (const s of starts) {
      let e = s;
      while (e < text.length && isWordChar(text[e])) e++;
      for (const len of [q.length, q.length + 1, q.length - 1]) {
        const end = Math.min(s + len, e);
        if (end - s >= q.length - 1 && withinOneEdit(q, text.slice(s, end))) {
          return { score: SCORE.typo + brevity + (end === e ? 20 : 0), ranges: [[s, end]] };
        }
      }
    }
  }

  // Letters in order, starting at a word and staying close together ("hrypt" → "Harry Potter").
  if (q.length >= 3) {
    let best: FieldMatch | null = null;
    for (const s of starts) {
      if (text[s] !== q[0]) continue;
      const hits = [s];
      let from = s + 1;
      for (let k = 1; k < q.length; k++) {
        const at = text.indexOf(q[k], from);
        if (at === -1) break;
        hits.push(at);
        from = at + 1;
      }
      const span = hits[hits.length - 1] - s + 1;
      if (hits.length !== q.length || span > q.length * 3) continue;
      const score = SCORE.scattered * (q.length / span) + brevity;
      if (!best || score > best.score) best = { score, ranges: hits.map((p): MatchRange => [p, p + 1]) };
    }
    return best;
  }
  return null;
}

/** Sorts and merges overlapping or touching ranges. */
export function mergeRanges(ranges: readonly MatchRange[]): MatchRange[] {
  const out: MatchRange[] = [];
  for (const [s, e] of [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** Splits a query into folded words. */
export function queryWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/** Scores `fields` against the query, or null when some word matches nowhere. */
export function matchFields(query: string, fields: readonly RankField[]): { score: number; ranges: MatchRange[][] } | null {
  const words = queryWords(query);
  if (words.length === 0) return { score: 0, ranges: fields.map(() => []) };
  const folded = fields.map((f) => fold(f.text));
  const ranges: MatchRange[][] = fields.map(() => []);

  // The whole phrase in one field beats the same words scattered over several.
  let phrase = 0;
  if (words.length > 1) {
    const joined = words.join(" ");
    fields.forEach((f, i) => {
      const m = folded[i].includes(joined) ? matchWord(joined, folded[i]) : null;
      if (m && m.score * (f.weight ?? 1) > phrase) phrase = m.score * (f.weight ?? 1);
    });
  }

  let total = 0;
  for (const w of words) {
    let bestField = -1;
    let bestScore = 0;
    let bestRanges: MatchRange[] = [];
    fields.forEach((f, i) => {
      const m = matchWord(w, folded[i]);
      const score = m ? m.score * (f.weight ?? 1) : 0;
      if (m && score > bestScore) [bestField, bestScore, bestRanges] = [i, score, m.ranges];
    });
    if (bestField === -1) return null;
    total += bestScore;
    ranges[bestField].push(...bestRanges);
  }
  return { score: total / words.length + phrase * 0.5, ranges: ranges.map(mergeRanges) };
}

/**
 * Filters and orders `items` for a query, best first. `boost` (0–60) nudges near-ties, e.g. recently
 * read books; it can't lift a scattered match over a real one. Equal scores keep the input order.
 */
export function rank<T>(
  query: string,
  items: readonly T[],
  fields: (item: T) => readonly RankField[],
  opts: { boost?: (item: T) => number; limit?: number } = {},
): Ranked<T>[] {
  const out: Ranked<T>[] = [];
  for (const item of items) {
    const m = matchFields(query, fields(item));
    if (!m) continue;
    const boost = opts.boost ? Math.max(0, Math.min(60, opts.boost(item))) : 0;
    out.push({ item, score: m.score + boost, ranges: m.ranges });
  }
  out.sort((a, b) => b.score - a.score);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** 60 for a book read right now, fading to 0 over 30 days. */
export function recencyBoost(lastReadAt: number | undefined, now: number): number {
  if (!lastReadAt) return 0;
  return 60 * Math.max(0, 1 - Math.max(0, now - lastReadAt) / (30 * 86_400_000));
}
