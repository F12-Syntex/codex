/**
 * Emphasis through a rewrite. The model gets plain text, with the author's italics and bold marked
 * as *…* and **…**; the reply is turned back into html inside the paragraph's own tags.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { decodeEntities, escapeHtml, visibleText } from "../prompts/util";

const TAG_RE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const WRAP_RE = /^\s*((?:<(?:p|div|blockquote|section)\b(?:[^>"']|"[^"]*"|'[^']*')*>\s*)+)([\s\S]*?)((?:<\/(?:p|div|blockquote|section)>\s*)+)$/i;
const BLOCK_RE = /<\/?(?:p|div|blockquote|section)\b/i;
const MARK_OF: Record<string, string> = { em: "*", i: "*", strong: "**", b: "**" };

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

/** Text to send. `marked: false` when the paragraph has no emphasis, or uses asterisks itself. */
export function toMarked(html: string, text: string): { text: string; marked: boolean } {
  const plain = { text: squash(text), marked: false };
  if (text.includes("*") || !/<(?:em|i|strong|b)\b/i.test(html)) return plain;
  let out = "";
  let last = 0;
  for (const m of html.matchAll(TAG_RE)) {
    out += html.slice(last, m.index);
    last = m.index + m[0].length;
    const mark = MARK_OF[(m[2] ?? "").toLowerCase()];
    if (!mark) continue;
    // Marks hug the words: "<em>so </em>far" → "*so* far".
    const space = m[1] ? /\s*$/.exec(out)![0] : "";
    out = out.slice(0, out.length - space.length) + mark + space;
  }
  out = squash(decodeEntities(out + html.slice(last)));
  // Anything the tag walk read differently from the page: send the plain text.
  return stripMarks(out) === squash(visibleText(html)) ? { text: out, marked: true } : plain;
}

export function stripMarks(text: string): string {
  return squash(text.replace(/\*+/g, ""));
}

/** The rewritten text in the paragraph's own tags. Marks that don't pair up are dropped. */
export function fromMarked(text: string, marked: boolean, sourceHtml: string): string {
  let inner = escapeHtml(text);
  if (marked) {
    inner = inner
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/\*+/g, "");
  }
  const wrap = WRAP_RE.exec(sourceHtml);
  const sound = wrap && !BLOCK_RE.test(wrap[2]) && count(wrap[1], /</g) === count(wrap[3], /<\//g);
  return sound ? `${wrap[1].trim()}${inner}${wrap[3].trim()}` : `<p>${inner}</p>`;
}
