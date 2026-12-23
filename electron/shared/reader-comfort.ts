/**
 * Reading comfort: text presets, the reading ruler's line maths and English hyphenation.
 *
 * PURE: no `electron`, Node or DOM imports (imported by the renderer through `@shared/*`).
 */

import { DEFAULT_READER_FONT, READER_FONTS } from "./reader-fonts";

// ── Text settings ───────────────────────────────────────────────────────────

export type TextAlign = "left" | "justify";
/** "indent": a first-line indent, like a printed book. "none": paragraphs told apart by space. */
export type ParaIndent = "indent" | "none";

/** The part of the reader settings a preset sets. */
export interface TextStyleSettings {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  paraSpacing: number;
  maxTextWidth: number;
  /** em added between letters. */
  letterSpacing: number;
  /** em added between words. */
  wordSpacing: number;
  textAlign: TextAlign;
  hyphenate: boolean;
  paraIndent: ParaIndent;
}

export type TextPresetId = "compact" | "comfortable" | "easy";

const EASY_FONT = READER_FONTS.find((f) => f.name === "Inter") ?? DEFAULT_READER_FONT;

export interface TextPreset {
  id: TextPresetId;
  label: string;
  hint: string;
  /** Without a typeface the reader's own choice stays. */
  style: Omit<TextStyleSettings, "fontFamily"> & { fontFamily?: string };
}

export const TEXT_PRESETS: readonly TextPreset[] = [
  {
    id: "compact", label: "Compact", hint: "Smaller text, more on a page",
    style: {
      fontSize: 16, lineHeight: 1.5, paraSpacing: 4, maxTextWidth: 640,
      letterSpacing: 0, wordSpacing: 0, textAlign: "justify", hyphenate: true, paraIndent: "indent",
    },
  },
  {
    id: "comfortable", label: "Comfortable", hint: "The Codex default",
    style: {
      fontSize: 18, lineHeight: 1.8, paraSpacing: 16, maxTextWidth: 680,
      letterSpacing: 0, wordSpacing: 0, textAlign: "left", hyphenate: false, paraIndent: "indent",
    },
  },
  {
    // Follows common dyslexia style advice (plain sans-serif, wide letter, word and line gaps,
    // left aligned, no hyphens). No bundled face is made for dyslexia, so it doesn't claim one.
    id: "easy", label: "Easy read", hint: "Plain sans-serif with wide letter, word and line gaps",
    style: {
      fontFamily: EASY_FONT.stack,
      fontSize: 20, lineHeight: 2, paraSpacing: 24, maxTextWidth: 760,
      letterSpacing: 0.06, wordSpacing: 0.2, textAlign: "left", hyphenate: false, paraIndent: "none",
    },
  },
];

/** The preset `s` matches exactly, if any. */
export function matchingPreset(s: TextStyleSettings): TextPresetId | null {
  for (const p of TEXT_PRESETS) {
    const keys = Object.keys(p.style) as (keyof TextStyleSettings)[];
    if (keys.every((k) => p.style[k] === s[k])) return p.id;
  }
  return null;
}

/** Settings to apply for a preset. Leaving "Easy read" gives the typeface it brought back. */
export function applyPreset(id: TextPresetId, current: TextStyleSettings): TextStyleSettings {
  const preset = TEXT_PRESETS.find((p) => p.id === id);
  if (!preset) return current;
  const leavingEasy = matchingPreset(current) === "easy" && id !== "easy";
  const fontFamily = preset.style.fontFamily ?? (leavingEasy ? DEFAULT_READER_FONT.stack : current.fontFamily);
  return { ...preset.style, fontFamily };
}

// ── Reading ruler ───────────────────────────────────────────────────────────

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** One line of text on the page. */
export interface TextLine {
  column: number;
  top: number;
  bottom: number;
}

/**
 * Text fragments (one box per line per text node) → lines, in reading order. Boxes that share
 * most of their height in a column are one line; a box taller than `tallerThan` (a drop cap, a
 * picture) counts only where no line of text overlaps it.
 */
export function linesOf(boxes: Box[], columnPitch: number, columnGap: number, tallerThan: number): TextLine[] {
  const columnOf = (b: Box) => Math.max(0, Math.floor((b.left + columnGap / 2) / columnPitch));
  const lines: TextLine[] = [];
  const text = boxes.filter((b) => b.bottom - b.top <= tallerThan);
  for (const b of text) {
    const column = columnOf(b);
    const host = lines.find((l) => {
      if (l.column !== column) return false;
      const shared = Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top);
      return shared > Math.min(l.bottom - l.top, b.bottom - b.top) / 2;
    });
    if (host) {
      host.top = Math.min(host.top, b.top);
      host.bottom = Math.max(host.bottom, b.bottom);
    } else {
      lines.push({ column, top: b.top, bottom: b.bottom });
    }
  }
  for (const b of boxes) {
    if (b.bottom - b.top <= tallerThan) continue;
    const column = columnOf(b);
    if (!lines.some((l) => l.column === column && l.top < b.bottom && l.bottom > b.top)) lines.push({ column, top: b.top, bottom: b.bottom });
  }
  return lines.sort((a, b) => a.column - b.column || a.top - b.top);
}

/** Index of the line nearest to a point (-1 without lines). Prefers the point's own column. */
export function lineAt(lines: TextLine[], column: number, y: number): number {
  let best = -1;
  let bestDist = Infinity;
  const inColumn = lines.some((l) => l.column === column);
  lines.forEach((l, i) => {
    if (inColumn && l.column !== column) return;
    const d = y < l.top ? l.top - y : y > l.bottom ? y - l.bottom : 0;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

/** The band around line `index`: `count` lines of its column, each `lineHeight` tall. */
export function rulerBand(lines: TextLine[], index: number, count: number, lineHeight: number): { column: number; top: number; bottom: number } | null {
  const line = lines[index];
  if (!line) return null;
  let first = index;
  let last = index;
  // Grow downwards first: the eye reads on.
  for (let left = count - 1, down = true; left > 0; down = !down) {
    const canDown = lines[last + 1]?.column === line.column;
    const canUp = lines[first - 1]?.column === line.column;
    if (!canDown && !canUp) break;
    if ((down && canDown) || !canUp) last++;
    else first--;
    left--;
  }
  const pad = (l: TextLine) => Math.max(0, (lineHeight - (l.bottom - l.top)) / 2);
  return { column: line.column, top: lines[first].top - pad(lines[first]), bottom: lines[last].bottom + pad(lines[last]) };
}

// ── Hyphenation ─────────────────────────────────────────────────────────────

const VOWEL = /[aeiouy]/;
/** Consonant pairs that sound as one, or begin a syllable together: never split. */
const PAIRS = new Set([
  "th", "ch", "sh", "ph", "wh", "gh", "ck", "qu", "kn", "wr", "gn",
  "bl", "br", "cl", "cr", "dr", "dw", "fl", "fr", "gl", "gr", "pl", "pr", "sc", "sk", "sl", "sm", "sn", "sp", "st", "sw", "tr", "tw",
]);
/** "whis-per", "mas-ter": between two vowels an s goes with the syllable before it. */
const S_PAIR = /^s[cklmnptw]$/;
const PREFIXES = ["under", "super", "inter", "trans", "every", "over", "some", "fore", "with", "dis", "mis", "out", "un"];
const SUFFIXES = ["tion", "sion", "ment", "ness", "less", "ship", "hood", "ward", "wards", "ture", "ful", "ly"];

/**
 * Break points of a lower-case English word: a small set of safe rules (affixes, and between two
 * consonants that belong to different syllables), not a dictionary. When unsure it leaves the
 * word whole. At least 2 letters stay before a break and 3 after (2 for "-ly").
 */
export function hyphenPoints(word: string): number[] {
  if (word.length < 6 || !/^[a-z]+$/.test(word)) return [];
  const points = new Set<number>();
  let from = 0;
  let to = word.length;
  const stemHasVowel = (a: number, b: number) => VOWEL.test(word.slice(a, b));

  const prefix = PREFIXES.find((p) => word.startsWith(p) && word.length - p.length >= 3 && stemHasVowel(p.length, word.length));
  // "under", not "un-der"; "uni-", "unc-le" are words where "un" is no prefix.
  if (prefix && !(prefix === "un" && /^un(i|cl|de|t)/.test(word)) && !(prefix === "with" && !/^with(in|out|d|h|st)/.test(word))) {
    points.add(prefix.length);
    from = prefix.length;
  }
  const suffix = SUFFIXES.find((s) => word.endsWith(s) && !word.endsWith("fly") && word.length - s.length >= 3 && stemHasVowel(from, word.length - s.length));
  if (suffix) {
    to = word.length - suffix.length;
    points.add(to);
  } else if (word.endsWith("ing") && stemHasVowel(from, word.length - 3)) {
    let cut = word.length - 3;
    const [a, b] = [word[cut - 2], word[cut - 1]];
    if (word.endsWith("thing") && !/(brea|clo|soo|ba|loa|bir|ear)thing$/.test(word) && stemHasVowel(from, word.length - 5)) cut -= 2;
    else if (a === b && !"lsfz".includes(a)) cut -= 1;
    points.add(cut);
    to = Math.min(to, cut);
  }

  // The ending of "walked" and "chance" is silent (and "trust-ed" is too short to break).
  let voiced = to;
  if (to === word.length) {
    if (word.endsWith("ed") && !/[^aeiouy]red$/.test(word)) voiced = word.length - 2;
    else if (/[^l]es?$/.test(word)) voiced = word.length - (word.endsWith("s") ? 2 : 1);
  }
  for (let i = from + 1; i < to - 2; i++) {
    if (!VOWEL.test(word[i - 1]) || VOWEL.test(word[i])) continue;
    let end = i;
    while (end < to && !VOWEL.test(word[end])) end++;
    const run = word.slice(i, end);
    const tail = word.slice(end - 2, end);
    if (run.length < 2 || !stemHasVowel(end, voiced)) continue;
    // "han-dle", "lit-tle": consonant + le at the end is a syllable of its own.
    const le = end === word.length - 1 && word.endsWith("le") && run.length >= 2;
    if (run.length === 2 && !le) {
      if (!PAIRS.has(run) || S_PAIR.test(run)) points.add(i + 1);
    } else if (le) {
      if (run !== "ckl" && run !== "gl") points.add(end - 2);
    } else if (PAIRS.has(tail) && tail !== "ck") {
      points.add(end - 2);
    } else if (run.length === 3 && (PAIRS.has(run.slice(0, 2)) || run.startsWith("ng"))) {
      points.add(i + 2);
    }
  }
  return [...points].filter((p) => p >= 2 && word.length - p >= (word.endsWith("ly") && p === word.length - 2 ? 2 : 3)).sort((a, b) => a - b);
}

/** Zero-width break marker. Its hyphen is CSS generated content, so the paragraph's text (word
 *  positions, search, copying, read aloud) is exactly what it was. */
export const HYPHEN_MARK = '<i class="hy"></i>';

const hyphenCache = new Map<string, string>();

/** Adds break markers inside the long words of a paragraph's html. Tags and entities untouched;
 *  capitalised words (names, sentence starts) stay whole. */
export function hyphenateHtml(html: string): string {
  return html.replace(/<[^>]*>|&[^;\s]+;|[\p{L}\p{M}\d'’]+/gu, (token) => {
    if (token.length < 6 || token[0] === "<" || token[0] === "&") return token;
    const known = hyphenCache.get(token);
    if (known !== undefined) return known;
    let out = "";
    let at = 0;
    for (const p of hyphenPoints(token)) {
      out += token.slice(at, p) + HYPHEN_MARK;
      at = p;
    }
    out += token.slice(at);
    if (hyphenCache.size > 20_000) hyphenCache.clear();
    hyphenCache.set(token, out);
    return out;
  });
}

// ── Scrolling pages ───────────────────────────────────────────────────────────
//
// A scrolled chapter still has page numbers (progress, "3 of 9", auto turn), so everything that
// thinks in pages keeps working. A page is one screenful minus the overlap a page key keeps.

export interface ScrollMetrics {
  /** Furthest the chapter scrolls, in px. */
  max: number;
  /** Distance a page key scrolls. */
  stride: number;
}

export function scrollPages({ max, stride }: ScrollMetrics): number {
  return max <= 2 || stride <= 0 ? 1 : 1 + Math.ceil((max - 2) / stride);
}

/** The page a scroll offset is on. The very bottom is always the last page. */
export function scrollPageAt(top: number, m: ScrollMetrics): number {
  const last = scrollPages(m) - 1;
  return m.max - top <= 2 ? last : Math.max(0, Math.min(last - 1, Math.floor((top + 1) / m.stride)));
}

/**
 * Scrolling on past the end of a chapter opens the next one, but the tail of the flick that got
 * there must not: it takes a pause, then a deliberate pull.
 */
export class OverscrollGate {
  private last = -Infinity;
  private armed = false;
  private pulled = 0;

  constructor(private pauseMs = 180, private pull = 160) {}

  /** `atEdge`: there is nothing left to scroll in the direction of `delta`. True = turn. */
  push(delta: number, atEdge: boolean, now: number): boolean {
    const paused = now - this.last > this.pauseMs;
    this.last = now;
    if (!atEdge) {
      this.armed = false;
      return false;
    }
    if (paused && !this.armed) {
      this.armed = true;
      this.pulled = 0;
    }
    if (!this.armed) return false;
    this.pulled = Math.sign(delta) === Math.sign(this.pulled) ? this.pulled + delta : delta;
    if (Math.abs(this.pulled) < this.pull) return false;
    this.armed = false;
    this.pulled = 0;
    return true;
  }
}
