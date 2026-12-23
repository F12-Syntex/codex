/**
 * Text layout for share cards: wrap to a width, and pick the largest type size that fits.
 *
 * PURE: no DOM; the caller passes a text measurer (a canvas in the app, a fake one in tests).
 */

export type Measure = (text: string) => number;

/** Split one over-long word (a URL, CJK text) so that no line is ever wider than `maxWidth`. */
function breakWord(word: string, maxWidth: number, measure: Measure): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of word) {
    if (cur && measure(cur + ch) > maxWidth) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** Greedy wrap. Newlines in `text` start a new line; blank lines are kept once. */
export function wrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").trim().split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= maxWidth) { line = next; continue; }
      if (line) lines.push(line);
      if (measure(word) <= maxWidth) { line = word; continue; }
      const pieces = breakWord(word, maxWidth, measure);
      lines.push(...pieces.slice(0, -1));
      line = pieces[pieces.length - 1] ?? "";
    }
    if (line) lines.push(line);
  }
  return lines;
}

export interface FitOptions {
  width: number;
  height: number;
  /** Type sizes to try, largest first. */
  sizes: readonly number[];
  lineHeight: number;
  measureAt: (size: number) => Measure;
}

export interface FitResult { size: number; lines: string[]; truncated: boolean }

/** The largest size whose wrapped text fits the box; at the smallest size the text is cut with "…". */
export function fitText(text: string, o: FitOptions): FitResult {
  const smallest = o.sizes[o.sizes.length - 1];
  for (const size of o.sizes) {
    const lines = wrapText(text, o.width, o.measureAt(size));
    if (lines.length * size * o.lineHeight <= o.height) return { size, lines, truncated: false };
  }
  const measure = o.measureAt(smallest);
  const max = Math.max(1, Math.floor(o.height / (smallest * o.lineHeight)));
  const lines = wrapText(text, o.width, measure).slice(0, max);
  let last = lines[lines.length - 1] ?? "";
  const strip = (s: string) => s.replace(/[\s,;:.–—-]+$/u, "");
  while (last && measure(strip(last) + "…") > o.width) last = last.includes(" ") ? last.slice(0, last.lastIndexOf(" ")) : last.slice(0, -1);
  lines[lines.length - 1] = strip(last) + "…";
  return { size: smallest, lines, truncated: true };
}

/** The card draws its own quotation mark: drop a pair that wraps the whole passage, nothing else. */
export function stripOuterQuotes(text: string): string {
  const t = text.trim();
  const m = /^([“"])([\s\S]+)([”"])$/.exec(t);
  return m && !/[“”"]/.test(m[2]) ? m[2].trim() : t;
}
