/** Plain text: finds the paragraphs and the chapters. */

import { decodeText } from "./encoding";
import { collapse, escapeHtml, type RawBook, type RawBookInfo, type RawSection } from "./types";

const NUMBER = String.raw`(?:\d{1,4}|[ivxlcdm]{1,8}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|the\s+\w+|first|second|third|last)`;
const HEADINGS = [
  new RegExp(String.raw`^(?:chapter|chap\.|book|part|volume|vol\.|episode|act|canto|letter|stave)\s+${NUMBER}(?:[\s-]\w+)?(?:\s*[.:—–-].*|\s+[A-Z"“'].*)?\.?$`, "i"),
  /^(?:prologue|epilogue|introduction|preface|foreword|afterword|interlude|appendix)(?:\s*[.:—–-].*)?\.?$/i,
  /^(?:глава|часть|книга|пролог|эпилог|chapitre|partie|kapitel|teil|cap[ií]tulo|capitolo|parte)(?:\s+\S.*)?$/iu,
  /^(?:正文\s*)?第\s*[0-9０-９零〇一二三四五六七八九十百千两兩]+\s*[章节節回卷部集話话篇](?:[\s:：、.·-].*|\S{0,40})?$/u,
  /^(?:序章|序言|楔子|尾声|尾聲|后记|後記|番外|プロローグ|エピローグ|あとがき)(?:[\s:：].*)?$/u,
  /^제?\s*\d+\s*[화장부권](?:[\s:.].*)?$/u,
];
/** Words per part when a text has no chapters of its own. */
const WORDS_PER_PART = 4000;

function isHeading(line: string): boolean {
  return line.length <= 90 && HEADINGS.some((re) => re.test(line));
}

const sizeOf = (s: string): number => {
  const cjk = s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/g)?.length ?? 0;
  return cjk / 2 + (s.match(/[\p{L}\p{N}]+/gu)?.length ?? 0);
};

/** Lines → paragraphs. Handles hard-wrapped text (blank line between paragraphs) and one-line-per-paragraph text. */
export function toParagraphs(text: string): string[] {
  const lines = text.replace(/\r\n?|\u2028|\u2029|\f/g, "\n").split("\n");
  const filled = lines.filter((l) => l.trim());
  if (filled.length === 0) return [];
  const blank = lines.length - filled.length;
  const mean = filled.reduce((n, l) => n + l.length, 0) / filled.length;
  const longest = filled.reduce((n, l) => Math.max(n, l.length), 0);
  // Wrapped at a fixed width: lines rarely pass ~100 characters, and there are fewer blank lines than text lines.
  const wrapped = mean > 35 && longest < 200 && filled.filter((l) => l.length > 100).length < filled.length * 0.02 && blank < filled.length * 0.9;
  if (!wrapped) return filled.map((l) => l.trim());

  const out: string[] = [];
  let cur: string[] = [];
  const flush = () => {
    if (cur.length) out.push(cur.join(" ").replace(/(\p{L})- (\p{Ll})/gu, "$1-$2"));
    cur = [];
  };
  const indents = filled.filter((l) => /^(?: {2,8}|\t|\u3000)\S/.test(l)).length;
  const indented = blank < filled.length * 0.05 && indents > filled.length * 0.05;
  for (const l of lines) {
    const t = l.trim();
    if (!t) { flush(); continue; }
    if (isHeading(t) && cur.length === 0) { cur.push(t); flush(); continue; }
    if (indented && /^\s/.test(l)) flush();
    cur.push(t);
  }
  flush();
  return out;
}

const toHtml = (paras: string[]) => paras.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n");

export function splitChapters(paras: string[]): RawSection[] {
  const heads = paras.flatMap((p, i) => (isHeading(p) ? [i] : []));
  // A contents list repeats the headings with nothing between them; keep headings with text after them.
  const real = heads.filter((h, k) => {
    const end = heads[k + 1] ?? paras.length;
    let words = 0;
    for (let i = h + 1; i < end && words < 40; i++) words += sizeOf(paras[i]);
    return words >= 40;
  });
  if (real.length >= 2) {
    const out: RawSection[] = [];
    if (real[0] > 0) out.push({ title: "Opening", html: toHtml(paras.slice(0, real[0])) });
    real.forEach((h, k) => {
      out.push({ title: collapse(paras[h]).slice(0, 120), html: `<h2>${escapeHtml(paras[h])}</h2>\n${toHtml(paras.slice(h + 1, real[k + 1] ?? paras.length))}` });
    });
    return out;
  }

  const parts: string[][] = [[]];
  let words = 0;
  for (const p of paras) {
    if (words >= WORDS_PER_PART) { parts.push([]); words = 0; }
    parts[parts.length - 1].push(p);
    words += sizeOf(p);
  }
  return parts.map((ps, i) => ({ title: parts.length === 1 ? "Text" : `Part ${i + 1}`, html: toHtml(ps) }));
}

function infoFrom(text: string): RawBookInfo {
  // Project Gutenberg puts these near the top.
  const head = text.slice(0, 8000);
  const gutenberg = /project gutenberg/i.test(head);
  const field = (name: string) => (gutenberg ? collapse(new RegExp(`^${name}:\\s*(.+)$`, "im").exec(head)?.[1] ?? "") : "");
  return { title: field("Title"), author: field("Author"), cover: "" };
}

export function readTxtInfo(buf: Buffer): RawBookInfo {
  return infoFrom(decodeText(buf.subarray(0, 64 * 1024)));
}

export function readTxt(buf: Buffer): RawBook {
  const text = decodeText(buf);
  return { ...infoFrom(text), sections: splitChapters(toParagraphs(text)) };
}
