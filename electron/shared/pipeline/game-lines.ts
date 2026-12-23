/**
 * Game elements, part 1: paragraph html as lines of text that can be cut anywhere without losing
 * a character or an inline tag. PURE: no `electron`, Node or DOM imports.
 */

import { BLOCK_ELEMENTS, decodeEntities, escapeText, tokenizeHtml } from "./html";

interface Run {
  start: number;
  text: string;
  /** Inline elements around the text, outermost first. */
  tags: { name: string; raw: string }[];
}

export interface Line {
  text: string;
  runs: Run[];
}

/** A stretch of a line to wrap in a class. Marks must not overlap. */
export interface Mark {
  start: number;
  end: number;
  cls: string;
}

/** Lines of a paragraph (`<br>` and block boundaries end one). Null when it holds something that
 *  isn't text, such as a picture. */
export function linesOfHtml(html: string): Line[] | null {
  const lines: Line[] = [];
  let line: Line = { text: "", runs: [] };
  const stack: { name: string; raw: string }[] = [];
  const flush = () => {
    if (line.text.trim()) lines.push(line);
    line = { text: "", runs: [] };
  };
  for (const t of tokenizeHtml(html)) {
    if (t.type === "text") {
      if (t.rawText) return null;
      const text = decodeEntities(t.raw);
      if (!text) continue;
      line.runs.push({ start: line.text.length, text, tags: stack.slice() });
      line.text += text;
    } else if (t.type === "start") {
      if (t.name === "img" || t.attrs.some((a) => a.name === "data-tts-skip")) return null;
      if (t.name === "br" || BLOCK_ELEMENTS.has(t.name)) flush();
      else if (t.name !== "wbr" && !t.selfClosing) stack.push({ name: t.name, raw: t.raw });
    } else if (t.type === "end") {
      if (BLOCK_ELEMENTS.has(t.name)) { flush(); continue; }
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].name === t.name) { stack.splice(k, 1); break; }
      }
    }
  }
  flush();
  return lines;
}

/** Html of `line` between two text offsets, with `marks` wrapped. */
export function cut(line: Line, from: number, to: number, marks: readonly Mark[] = []): string {
  let out = "";
  for (const run of line.runs) {
    const a = Math.max(from, run.start);
    const b = Math.min(to, run.start + run.text.length);
    if (b <= a) continue;
    const points = new Set([a, b]);
    for (const m of marks) {
      if (m.start > a && m.start < b) points.add(m.start);
      if (m.end > a && m.end < b) points.add(m.end);
    }
    const cuts = Array.from(points).sort((x, y) => x - y);
    let inner = "";
    for (let i = 0; i + 1 < cuts.length; i++) {
      const piece = escapeText(run.text.slice(cuts[i] - run.start, cuts[i + 1] - run.start));
      const m = marks.find((x) => x.start <= cuts[i] && x.end >= cuts[i + 1]);
      inner += m ? `<span class="${m.cls}">${piece}</span>` : piece;
    }
    out += run.tags.map((t) => t.raw).join("") + inner + run.tags.map((t) => `</${t.name}>`).reverse().join("");
  }
  return out;
}

/** Offsets of the trimmed text inside [from, to). */
export function trimRange(text: string, from: number, to: number): [number, number] {
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  return [from, to];
}
