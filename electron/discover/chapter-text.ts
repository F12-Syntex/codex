/**
 * The words of a chapter from a site's page (electron/discover.test.ts). The text is written out
 * again from scratch, as paragraphs with their italics and bold, so nothing else on the page (ads,
 * scripts, buttons, broken tags) can reach the book.
 */

import type { CheerioAPI } from "cheerio";

type Node = { type: string; data?: string; name?: string; attribs?: Record<string, string>; children?: Node[] };
interface Run { text: string; marks: string }

const SKIP = new Set(["script", "style", "noscript", "iframe", "ins", "form", "button", "select", "input", "textarea", "nav", "object", "embed", "svg", "img", "video", "audio", "template"]);
const BLOCK = new Set(["p", "div", "section", "article", "blockquote", "center", "pre", "table", "tbody", "tr", "ul", "ol", "li", "dl", "dt", "dd", "h1", "h2", "h3", "h4", "h5", "h6", "figure"]);
const MARK: Record<string, string> = { i: "em", em: "em", b: "strong", strong: "strong", sup: "sup", sub: "sub" };
/** Whole words: "ads" must not match "threads". */
const AD_NAME = /(^|[\s_-])(ads?|adsbygoogle|adsense|advert\w*)($|[\s_-])/i;
const HIDDEN = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])/i;

/** Lines the sites add. Each must match the whole line, so a character may still say "next chapter". NovelHall cuts its own short: "Next Chapte". */
const SITE_LINES = [
  /^if you find any errors\s*\(.*(report chapter|as soon as possible).*$/i,
  /^[\s|<>«»←→-]*((previous|prev|next) chapt(er?)?|table of contents|chapter list|report chapter)([\s|<>«»←→-]|(previous|prev|next) chapt(er?)?|table of contents|chapter list|report chapter)*$/i,
];
const SITE_WORDS = /find authorized novels in webnovel.*?(for visiting\.?|$)/gi;
const SITE_ADDRESS = /\bnovel\s?(full|hall)\s?\.\s?(com|net)/i;

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Spaces as one, without invisible characters or ones XML forbids. */
const tidy = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\u2060\ufeff\ufffe\uffff]/g, "").replace(/[\s\u00a0]+/g, " ");

/** "MGA: Chapter 3 – The Start", "Chapter 3: The start" and "3 The start" are the same title. */
export function sameTitle(a: string, b: string): boolean {
  const key = (s: string) => s.normalize("NFKD").toLowerCase().replace(/^\s*([a-z]{2,6}\s*:\s*)?chapter\s*(?=\d)/, "").replace(/[^\p{L}\p{N}]+/gu, "");
  return key(a) !== "" && key(a) === key(b);
}

function runsToHtml(runs: Run[]): string {
  const merged: Run[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.marks === r.marks) last.text += r.text;
    else merged.push({ ...r });
  }
  return merged.map(({ text, marks }) => {
    const tags = marks ? marks.split(" ") : [];
    return tags.map((t) => `<${t}>`).join("") + escape(text) + tags.reverse().map((t) => `</${t}>`).join("");
  }).join("");
}

/** The chapter as clean XHTML paragraphs; "" when there are no words. A repeated title is left out. */
export function chapterHtml($: CheerioAPI, selector: string, title: string): string {
  const root = $(selector).get(0) as unknown as Node | undefined;
  if (!root) return "";
  const lines: { text: string; html: string }[] = [];
  let runs: Run[] = [];

  const flush = () => {
    let text = runs.map((r) => r.text).join("");
    if (SITE_WORDS.test(text)) runs = [{ text: text.replace(SITE_WORDS, ""), marks: "" }];
    SITE_WORDS.lastIndex = 0;
    // One space at most between runs, none at the ends.
    let open = true;
    for (const r of runs) {
      r.text = tidy(r.text);
      if (open) r.text = r.text.trimStart();
      if (r.text) open = r.text.endsWith(" ");
    }
    for (let i = runs.length - 1; i >= 0; i--) {
      runs[i].text = runs[i].text.trimEnd();
      if (runs[i].text) break;
    }
    runs = runs.filter((r) => r.text);
    text = runs.map((r) => r.text).join("");
    const advert = SITE_LINES.some((re) => re.test(text)) || (text.length < 220 && SITE_ADDRESS.test(text));
    if (text && !advert) lines.push({ text, html: runsToHtml(runs) });
    runs = [];
  };

  const walk = (node: Node, marks: string) => {
    if (node.type === "text") {
      if (node.data) runs.push({ text: node.data, marks });
      return;
    }
    if (node.type !== "tag" || !node.name) return;
    const a = node.attribs ?? {};
    if (node !== root && (SKIP.has(node.name) || "hidden" in a || HIDDEN.test(a.style ?? "") || AD_NAME.test(a.class ?? "") || AD_NAME.test(a.id ?? ""))) return;
    if (node.name === "br") return flush();
    if (node.name === "hr") {
      flush();
      if (lines.length && lines[lines.length - 1].html !== "* * *") lines.push({ text: "* * *", html: "* * *" });
      return;
    }
    const mark = MARK[node.name];
    const inner = mark && !marks.split(" ").includes(mark) ? `${marks} ${mark}`.trim() : marks;
    const block = BLOCK.has(node.name);
    if (block) flush();
    for (const child of node.children ?? []) walk(child, inner);
    if (block) flush();
    else if (node.name === "td" || node.name === "th") runs.push({ text: " ", marks });
  };
  walk(root, "");
  flush();

  while (lines.length && sameTitle(lines[0].text, title)) lines.shift();
  while (lines.length && lines[lines.length - 1].html === "* * *") lines.pop();
  return lines.map((l) => `<p>${l.html}</p>`).join("\n");
}
