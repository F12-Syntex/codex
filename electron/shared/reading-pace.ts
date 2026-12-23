/**
 * Reading pace: how fast this reader turns pages, and what that says about the time left.
 *
 * PURE: no `electron`, Node or DOM imports (imported by the renderer through `@shared/*`).
 * A sample is one page the reader read and turned: words on it and time spent on it. Pages left
 * open while away and pages flipped past never count.
 */

export interface PaceSample {
  words: number;
  ms: number;
}

/** Silent reading of prose, used until there is enough of the reader's own data. */
export const DEFAULT_WPM = 230;
/** Slower than this is an idle gap, faster is flipping through. */
export const MIN_READING_WPM = 50;
export const MAX_READING_WPM = 800;
/** Pages with fewer words (chapter openings, pictures) say little about pace. */
export const MIN_SAMPLE_WORDS = 25;
/** Own pace is used from this many pages and words on. */
export const MIN_SAMPLES = 5;
export const MIN_TOTAL_WORDS = 600;
/** Only recent pages count, so the pace follows the reader. */
export const MAX_SAMPLES = 40;

export function isReadingSample({ words, ms }: PaceSample): boolean {
  if (!Number.isFinite(words) || !Number.isFinite(ms) || words < MIN_SAMPLE_WORDS || ms <= 0) return false;
  const wpm = words / (ms / 60_000);
  return wpm >= MIN_READING_WPM && wpm <= MAX_READING_WPM;
}

/** Appends a page turn; returns the same array when the sample doesn't count. */
export function addPaceSample(samples: PaceSample[], sample: PaceSample): PaceSample[] {
  if (!isReadingSample(sample)) return samples;
  return [...samples, { words: Math.round(sample.words), ms: Math.round(sample.ms) }].slice(-MAX_SAMPLES);
}

export interface Pace {
  wpm: number;
  /** False while the default is used. */
  measured: boolean;
}

/** Word-weighted median, so one distracted page can't drag the pace. */
export function estimatePace(samples: PaceSample[]): Pace {
  const total = samples.reduce((n, s) => n + s.words, 0);
  if (samples.length < MIN_SAMPLES || total < MIN_TOTAL_WORDS) return { wpm: DEFAULT_WPM, measured: false };
  const sorted = samples.map((s) => ({ wpm: s.words / (s.ms / 60_000), words: s.words })).sort((a, b) => a.wpm - b.wpm);
  let seen = 0;
  for (const s of sorted) {
    seen += s.words;
    if (seen >= total / 2) return { wpm: Math.round(s.wpm), measured: true };
  }
  return { wpm: DEFAULT_WPM, measured: false };
}

export function serializePace(samples: PaceSample[]): string {
  return JSON.stringify({ v: 1, samples: samples.map((s) => [s.words, s.ms]) });
}

export function parsePace(raw: string | null | undefined): PaceSample[] {
  if (!raw) return [];
  try {
    const list = (JSON.parse(raw) as { samples?: unknown }).samples;
    if (!Array.isArray(list)) return [];
    return list
      .filter((x): x is [number, number] => Array.isArray(x) && typeof x[0] === "number" && typeof x[1] === "number")
      .map(([words, ms]) => ({ words, ms }))
      .filter(isReadingSample)
      .slice(-MAX_SAMPLES);
  } catch {
    return [];
  }
}

const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || (c >= 0x2000 && c <= 0x200a) || c === 0x3000;
/** Kana and Han: written without spaces. */
const isCjk = (c: number) => (c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x9fff);

/** Words in `text`, without allocating. Two Han/kana characters read like about one word. */
export function countWords(text: string): number {
  let words = 0;
  let cjk = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (isCjk(c)) {
      cjk++;
      inWord = false;
    } else if (isSpace(c)) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      // A dash on its own is not a word.
      const next = text.charCodeAt(i + 1);
      if ((c === 0x2014 || c === 0x2013 || c === 45) && (Number.isNaN(next) || isSpace(next))) continue;
      words++;
    }
  }
  return words + Math.round(cjk / 2);
}

/** A place in a chapter: paragraph index and how far into it (0–1). */
export interface WordPoint {
  index: number;
  frac: number;
}

/** Words before `point`; `null` = the chapter's end. `counts` are words per paragraph. */
export function wordsBefore(counts: number[], point: WordPoint | null): number {
  let n = 0;
  const end = point ? Math.min(point.index, counts.length) : counts.length;
  for (let i = 0; i < end; i++) n += counts[i];
  if (point && point.index < counts.length) n += counts[point.index] * Math.min(1, Math.max(0, point.frac));
  return n;
}

/** "Under a minute", "12 min", "3 h 20 min". Long times are rounded to 5 minutes. */
export function formatMinutes(minutes: number): string {
  if (!(minutes >= 1)) return "Under a minute";
  if (minutes < 60) return `${Math.round(minutes) === 60 ? "1 h" : `${Math.round(minutes)} min`}`;
  const rounded = Math.round(minutes / 5) * 5;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// ── Auto page turn ──────────────────────────────────────────────────────────

export const AUTO_TURN_MIN_WPM = 80;
export const AUTO_TURN_MAX_WPM = 600;
/** Never faster than this, however few words the page has. */
export const AUTO_TURN_MIN_MS = 4_000;
/** A page with a picture and no words. */
export const AUTO_TURN_PICTURE_MS = 12_000;

/** How long a page stays up at `wpm`. */
export function autoTurnMs(words: number, wpm: number): number {
  if (!(words > 0)) return AUTO_TURN_PICTURE_MS;
  const speed = Math.min(AUTO_TURN_MAX_WPM, Math.max(AUTO_TURN_MIN_WPM, wpm || DEFAULT_WPM));
  return Math.max(AUTO_TURN_MIN_MS, Math.round((words / speed) * 60_000));
}
