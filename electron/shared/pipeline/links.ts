/**
 * Book links: footnotes, cross-references and external urls (find stream).
 *
 * PURE: no `electron`, Node or DOM imports.
 *
 * Links never live in the source html. The sanitizer still turns every `<a>` into a bare `<span>`,
 * so the html, the ParaIds, `sourceHash` and everything keyed by them (AI artifacts, anchors, read
 * marks) stay byte-identical to what they were before links existed. What the sanitizer saw is
 * recorded next to it instead:
 *
 *   sanitize (+ LinkCollector) → RawMarks per chapter → attachBookLinks → `SourcePara.links`
 *   → buildChapter injects `<span data-link="…">` around the label at render time
 *
 * Positions are counted in UNITS: visible non-whitespace characters, with each `<img>` counting as
 * one. Paragraph splitting, `<br>` handling and AI formatting only ever change whitespace and
 * markup, so a unit offset means the same thing before and after them.
 */

import type { ParaLink, SourceChapter } from "./types";
import { decodeEntities, escapeAttr, escapeText, serializeTokens, tokenizeHtml, type HtmlAttr, type HtmlToken } from "./html";

// ── Units ───────────────────────────────────────────────────────────────────

const WS = /\s/;

/** Non-whitespace UTF-16 code units of `s`. */
export function unitsOfText(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (!WS.test(s[i])) n++;
  return n;
}

export function unitsOfHtml(html: string): number {
  let n = 0;
  for (const t of tokenizeHtml(html)) {
    if (t.type === "text") n += t.rawText ? 0 : unitsOfText(decodeEntities(t.raw));
    else if (t.type === "start" && t.name === "img") n++;
  }
  return n;
}

// ── Raw marks (what the sanitizer saw) ──────────────────────────────────────

export interface RawLink {
  start: number;
  end: number;
  /** Visible label without whitespace. */
  label: string;
  /** Decoded, untrusted. Resolved by `attachBookLinks`; never rendered. */
  href: string;
  /** `epub:type` and `role` tokens, lowercased. */
  types: string[];
  /** Inside `<sup>` (or one inside the link). */
  sup: boolean;
}

export interface RawAnchor {
  id: string;
  start: number;
  end: number;
  tag: string;
  types: string[];
}

/** Links and link targets of one chapter, in units from the start of its body. */
export interface RawMarks {
  links: RawLink[];
  anchors: RawAnchor[];
}

/** Hooks the sanitizer calls for what it actually emits (balanced: one `close` per `open`). */
export interface SanitizeSink {
  open(name: string, attrs: readonly HtmlAttr[]): void;
  close(): void;
  text(decoded: string): void;
  image(): void;
}

const attrOf = (attrs: readonly HtmlAttr[], name: string): string | null => {
  const a = attrs.find((x) => x.name === name);
  return a ? decodeEntities(a.value ?? "") : null;
};

export class LinkCollector implements SanitizeSink {
  readonly marks: RawMarks = { links: [], anchors: [] };
  private pos = 0;
  private readonly stack: { anchor?: RawAnchor; link?: RawLink; sup: boolean }[] = [];
  private readonly openLinks: RawLink[] = [];
  private sup = 0;

  open(name: string, attrs: readonly HtmlAttr[]): void {
    const frame: { anchor?: RawAnchor; link?: RawLink; sup: boolean } = { sup: name === "sup" };
    if (frame.sup) {
      this.sup++;
      for (const l of this.openLinks) l.sup = true;
    }
    const id = attrOf(attrs, "id") ?? attrOf(attrs, "xml:id") ?? (name === "a" ? attrOf(attrs, "name") : null);
    const href = name === "a" ? attrOf(attrs, "href") : null;
    if (id || href) {
      const types = `${attrOf(attrs, "epub:type") ?? ""} ${attrOf(attrs, "role") ?? ""}`.toLowerCase().split(/\s+/).filter(Boolean);
      if (id) {
        frame.anchor = { id, start: this.pos, end: this.pos, tag: name, types };
        this.marks.anchors.push(frame.anchor);
      }
      if (href) {
        frame.link = { start: this.pos, end: this.pos, label: "", href, types, sup: this.sup > 0 };
        this.marks.links.push(frame.link);
        this.openLinks.push(frame.link);
      }
    }
    this.stack.push(frame);
  }

  close(): void {
    const f = this.stack.pop();
    if (!f) return;
    if (f.sup) this.sup--;
    if (f.anchor) f.anchor.end = this.pos;
    if (f.link) {
      f.link.end = this.pos;
      this.openLinks.splice(this.openLinks.indexOf(f.link), 1);
    }
  }

  text(decoded: string): void {
    this.pos += unitsOfText(decoded);
    if (this.openLinks.length > 0) {
      const s = decoded.replace(/\s+/g, "");
      for (const l of this.openLinks) if (l.label.length < 400) l.label += s;
    }
  }

  image(): void {
    this.pos++;
  }
}

/** Cheap pre-check: chapters without links or targets skip collection entirely. */
export function mayHaveMarks(html: string): boolean {
  return /\s(?:href|id|name)\s*=/i.test(html);
}

// ── Urls ────────────────────────────────────────────────────────────────────

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * The normalised url if it is a plain `http(s)` address that may be handed to the system browser,
 * else null. Rejects every other scheme, embedded credentials and control characters.
 */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  const s = raw.trim();
  if (/[\u0000-\u0020\u007f-\u009f]/.test(s) || !/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Resolve an href against the file it appears in. Null for anything that isn't inside the book. */
export function resolveInternalHref(fromFile: string, href: string): { file: string; fragment: string } | null {
  const h = href.trim();
  if (!h || SCHEME.test(h) || h.startsWith("//") || h.startsWith("\\")) return null;
  const hash = h.indexOf("#");
  const rel = safeDecode((hash < 0 ? h : h.slice(0, hash)).split("?")[0]);
  const fragment = hash < 0 ? "" : safeDecode(h.slice(hash + 1));
  if (!rel) return { file: fromFile, fragment };
  const parts = rel.startsWith("/") ? [] : fromFile.split("/").slice(0, -1);
  for (const p of rel.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return { file: parts.join("/"), fragment };
}

// ── Classification ──────────────────────────────────────────────────────────

const NOTE_TYPES = new Set(["footnote", "endnote", "rearnote", "note", "doc-footnote", "doc-endnote"]);
const REF_TYPES = new Set(["noteref", "doc-noteref"]);
const BACK_TYPES = new Set(["backlink", "doc-backlink", "referrer"]);
/** "1", "[12]", "(3)", "*", "†", "iv", "a" … */
const MARKER = /^[[({]?(?:\d{1,4}|[*∗†‡§¶#]{1,4}|[a-z]{1,2}|[ivxlc]{1,6})[\])}]?[.:]?$/i;
const BRACKETED = /^(?:[[({].*[\])}]|[*∗†‡§¶]+)$/;
const ARROWS = /^[\s↩↵↑⇑⇧←⬅⮌⤴^\u200d\ufe0e\ufe0f[\]()]+$/;
const BACK_WORDS = /^(?:back|return|\[?back\]?|returntotext|backtotext)$/i;
/** Ids and file names publishers give notes: fn1, ftn12, note-3, endnotes.xhtml … */
const NOTE_NAME = /(?:^|[^a-z])(?:fn|ftn|footnotes?|endnotes?|rearnotes?|notes?|nt|en)(?:[^a-z]|$)/i;

const has = (types: readonly string[], set: ReadonlySet<string>) => types.some((t) => set.has(t));

/** A note's text longer than this is a section, not something to read in a popover. */
const MAX_NOTE_UNITS = 6000;
/** An element this short holds only the note's number; the note itself follows it. */
const LABEL_ONLY_UNITS = 8;

// ── Attach ──────────────────────────────────────────────────────────────────

interface ChapterMap {
  chapter: SourceChapter;
  marks: RawMarks;
  /** Unit position of each paragraph's start, plus the total at the end. */
  starts: number[];
  anchors: Map<string, RawAnchor>;
}

interface Located {
  map: ChapterMap;
  /** Null when the link points at the chapter as a whole. */
  anchor: RawAnchor | null;
}

/** Paragraph containing unit `pos` (the next one that has content, at a boundary). */
function paraAt(m: ChapterMap, pos: number): number {
  let lo = 0;
  let hi = m.chapter.paras.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (m.starts[mid + 1] > pos) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Every unit of `html` in order; an `<img>` is a NUL. Index it to read a label without parsing again. */
function flatten(html: string): string {
  let out = "";
  for (const t of tokenizeHtml(html)) {
    if (t.type === "start" && t.name === "img") out += "\0";
    else if (t.type === "text" && !t.rawText) out += decodeEntities(t.raw).replace(/\s+/g, "");
  }
  return out;
}

const textAt = (flat: string, start: number, end: number): string => flat.slice(start, end).replace(/\0/g, "");

/** First value above `x` in an ascending list. */
function firstAbove(sorted: readonly number[], x: number): number | undefined {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] > x) hi = mid;
    else lo = mid + 1;
  }
  return sorted[lo];
}

/** Where the note that starts at `a` ends, in units. */
function noteEnd(m: ChapterMap, a: RawAnchor, noteStarts: readonly number[]): number {
  const total = m.starts[m.starts.length - 1];
  const next = firstAbove(noteStarts, a.start) ?? total;
  // The element carries the whole note (<p id>, <li id>, <aside id>…).
  if (a.end - a.start > LABEL_ONLY_UNITS && !(a.tag === "a" || a.tag === "span" || a.tag === "sup")) return a.end;
  // Only its number (or nothing): the note runs to the end of the paragraph it opens.
  const from = Math.max(a.start, a.end - 1);
  const i = paraAt(m, from);
  let end = m.starts[i + 1];
  if (end - a.start <= LABEL_ONLY_UNITS && i + 1 < m.chapter.paras.length) end = m.starts[i + 2];
  return Math.min(end, next);
}

/**
 * Resolve every collected link and store it on the paragraph it appears in (`para.links`).
 * `files[i]` is the spine file of chapter i. Links to missing targets are dropped.
 */
export function attachBookLinks(
  chapters: readonly SourceChapter[],
  files: readonly (string | undefined)[],
  marks: readonly (RawMarks | undefined)[],
): void {
  if (!marks.some((m) => m && m.links.length > 0)) return;

  const maps: (ChapterMap | null)[] = chapters.map(() => null);
  const byFile = new Map<string, number>();
  files.forEach((f, i) => {
    const k = f?.toLowerCase();
    if (k && !byFile.has(k)) byFile.set(k, i);
  });
  const mapOf = (i: number): ChapterMap => {
    let m = maps[i];
    if (!m) {
      const starts = [0];
      for (const p of chapters[i].paras) starts.push(starts[starts.length - 1] + unitsOfHtml(p.html));
      const anchors = new Map<string, RawAnchor>();
      for (const a of marks[i]?.anchors ?? []) if (!anchors.has(a.id)) anchors.set(a.id, a);
      m = maps[i] = { chapter: chapters[i], marks: marks[i] ?? { links: [], anchors: [] }, starts, anchors };
    }
    return m;
  };

  // 1. Resolve every link to a chapter position.
  interface Item { from: number; link: RawLink; url: string | null; to: Located | null }
  const items: Item[] = [];
  marks.forEach((mk, from) => {
    if (!mk || files[from] === undefined) return;
    for (const link of mk.links) {
      if (link.end <= link.start || !link.label) continue; // icon-only and image links keep the image
      const url = SCHEME.test(link.href.trim()) ? safeExternalUrl(link.href) : null;
      let to: Located | null = null;
      if (!url) {
        const r = resolveInternalHref(files[from]!, link.href);
        const ci = r ? byFile.get(r.file.toLowerCase()) : undefined;
        if (!r || ci === undefined || chapters[ci].paras.length === 0) continue;
        const map = mapOf(ci);
        to = { map, anchor: r.fragment ? map.anchors.get(r.fragment) ?? null : null };
        if (!to.anchor && ci === from) continue; // a broken fragment in the same file goes nowhere
      }
      items.push({ from, link, url, to });
    }
  });

  // 2. Notes and backlinks. A pair of markers pointing at each other is (reference, note number):
  //    the reference comes first in the book unless the markup says otherwise.
  const pairKey = (ci: number, pos: number) => `${ci}:${pos}`;
  const linkStarts = new Map<string, Item[]>();
  for (const it of items) {
    const k = pairKey(it.from, paraAt(mapOf(it.from), it.link.start));
    const l = linkStarts.get(k);
    if (l) l.push(it);
    else linkStarts.set(k, [it]);
  }
  const position = (ci: number, pos: number) => ci * 1e9 + pos;
  const isBack = (it: Item): boolean => {
    if (has(it.link.types, REF_TYPES)) return false;
    if (has(it.link.types, BACK_TYPES) || ARROWS.test(it.link.label) || BACK_WORDS.test(it.link.label)) return true;
    if (!it.to?.anchor || !MARKER.test(it.link.label)) return false;
    const target = it.to.map.chapter.index;
    if (position(target, it.to.anchor.start) >= position(it.from, it.link.start)) return false;
    // Does a link at the target point back to (just before) this one?
    const there = linkStarts.get(pairKey(target, paraAt(it.to.map, it.to.anchor.start))) ?? [];
    const here = paraAt(mapOf(it.from), it.link.start);
    return there.some((o) => o !== it && o.to?.map.chapter.index === it.from && !!o.to.anchor
      && Math.abs(paraAt(o.to.map, o.to.anchor.start) - here) <= 1);
  };
  const isNote = (it: Item): boolean => {
    const a = it.to?.anchor;
    if (!a) return false;
    if (has(it.link.types, REF_TYPES) || has(a.types, NOTE_TYPES)) return true;
    if (!MARKER.test(it.link.label)) return false;
    const file = files[it.to!.map.chapter.index]?.split("/").pop() ?? "";
    return it.link.sup || BRACKETED.test(it.link.label) || NOTE_NAME.test(a.id.replace(/\d+/g, " ")) || NOTE_NAME.test(file.replace(/\d+/g, " "));
  };
  const kinds = items.map((it): ParaLink["kind"] => (it.url ? "external" : isBack(it) ? "back" : isNote(it) ? "note" : "ref"));
  const noteStarts = new Map<number, number[]>();
  items.forEach((it, k) => {
    if (kinds[k] !== "note") return;
    const ci = it.to!.map.chapter.index;
    const l = noteStarts.get(ci);
    if (l) l.push(it.to!.anchor!.start);
    else noteStarts.set(ci, [it.to!.anchor!.start]);
  });
  for (const l of noteStarts.values()) l.sort((a, b) => a - b);

  // 3. Store on the paragraphs.
  const flats = new Map<SourceChapter["paras"][number], string>(); // an index can hold thousands of links in one paragraph
  items.forEach((it, k) => {
    const m = mapOf(it.from);
    const i = paraAt(m, it.link.start);
    const p = m.chapter.paras[i];
    const start = it.link.start - m.starts[i];
    const end = Math.min(it.link.end, m.starts[i + 1]) - m.starts[i];
    const label = it.link.label.slice(0, end - start);
    let flat = flats.get(p);
    if (flat === undefined) flats.set(p, flat = flatten(p.html));
    if (end <= start || textAt(flat, start, end) !== label) return; // positions disagree: no link rather than a wrong one
    const base = { start, end, label };
    let out: ParaLink;
    if (it.url) out = { ...base, kind: "external", url: it.url };
    else {
      const { map, anchor } = it.to!;
      const at = anchor?.start ?? 0;
      const ti = paraAt(map, at);
      const target = { chapterId: map.chapter.id, paraId: map.chapter.paras[ti].id, at: Math.max(0, at - map.starts[ti]) };
      let kind = kinds[k];
      if (kind === "note") {
        const stop = noteEnd(map, anchor!, noteStarts.get(map.chapter.index) ?? []);
        const ei = paraAt(map, Math.max(at, stop - 1));
        if (stop > at && stop - at <= MAX_NOTE_UNITS) {
          out = { ...base, kind, target, noteEnd: { paraId: map.chapter.paras[ei].id, at: stop - map.starts[ei] } };
          (p.links ??= []).push(out);
          return;
        }
        kind = "ref";
      }
      out = { ...base, kind: kind === "back" ? "back" : "ref", target };
    }
    (p.links ??= []).push(out);
  });
}

// ── Rendering ───────────────────────────────────────────────────────────────

/** A link placed in one rendered paragraph. `ref` is the value of its `data-link` attribute. */
export interface PlacedLink {
  start: number;
  end: number;
  kind: ParaLink["kind"];
  ref: string;
}

export const linkRef = (paraIndex: number, linkIndex: number): string => `${paraIndex}.${linkIndex}`;

/** The link a `data-link` value stands for, or null (stale markup, tampered value). */
export function linkByRef(chapter: Pick<SourceChapter, "paras"> | null | undefined, ref: string | null): ParaLink | null {
  const m = /^(\d{1,7})\.(\d{1,5})$/.exec(ref ?? "");
  return (m && chapter?.paras[Number(m[1])]?.links?.[Number(m[2])]) || null;
}

/** `[start, end)` cut points of `s`, given that its first unit is number `pos`. `ranges` ascend by start. */
function cutText(s: string, pos: number, ranges: readonly { start: number; end: number }[]): { text: string; hit: number }[] {
  const out: { text: string; hit: number }[] = [];
  let cur = "";
  let curHit = -2;
  let r = 0;
  for (let i = 0; i < s.length; i++) {
    const ws = WS.test(s[i]);
    // whitespace inside a label stays in it; around it, outside
    while (r < ranges.length && ranges[r].end <= pos) r++;
    const hit = r < ranges.length && (ws ? pos > ranges[r].start : pos >= ranges[r].start) ? r : -1;
    if (hit !== curHit && cur) {
      out.push({ text: cur, hit: curHit });
      cur = "";
    }
    curHit = hit;
    cur += s[i];
    if (!ws) pos++;
  }
  if (cur) out.push({ text: cur, hit: curHit });
  return out;
}

/** Wrap link labels in `<span data-link data-link-kind>`. Text and existing markup are untouched. */
export function injectLinks(html: string, links: readonly PlacedLink[]): string {
  if (links.length === 0) return html;
  const tokens = tokenizeHtml(html);
  const replace = new Map<number, string>();
  const sorted = links.slice().sort((a, b) => a.start - b.start);
  let first = 0;
  let pos = 0;
  tokens.forEach((t, i) => {
    if (t.type === "start" && t.name === "img") pos++;
    if (t.type !== "text" || t.rawText) return;
    const d = decodeEntities(t.raw);
    const n = unitsOfText(d);
    while (first < sorted.length && sorted[first].end <= pos) first++;
    let last = first;
    while (last < sorted.length && sorted[last].start < pos + n) last++;
    if (n > 0 && last > first) {
      const here = sorted.slice(first, last);
      replace.set(i, cutText(d, pos, here).map(({ text, hit }) => {
        if (hit < 0) return escapeText(text);
        const l = here[hit];
        return `<span class="book-link" data-link="${escapeAttr(l.ref)}" data-link-kind="${l.kind}">${escapeText(text)}</span>`;
      }).join(""));
    }
    pos += n;
  });
  return replace.size > 0 ? serializeTokens(tokens, replace) : html;
}

/**
 * Where a source paragraph's links sit in the html shown for it. `base` is the unit offset of the
 * paragraph inside `html` (merged paragraphs). When the text was rewritten, a link survives only if
 * its label still occurs exactly once.
 */
export function placeLinks(links: readonly ParaLink[] | undefined, paraIndex: number, html: string, base = 0): PlacedLink[] {
  if (!links || links.length === 0) return [];
  const flat = flatten(html);
  const out: PlacedLink[] = [];
  links.forEach((l, k) => {
    let start = base + l.start;
    if (textAt(flat, start, start + l.label.length) !== l.label) {
      // A bare "1" or "a" is too common to look for; "[12]" or "Appendix B" is not.
      if (l.label.length < 3 || html.includes("<img")) return;
      const at = flat.indexOf(l.label);
      if (at < 0 || flat.indexOf(l.label, at + 1) >= 0) return;
      start = at;
    }
    out.push({ start, end: start + l.label.length, kind: l.kind, ref: linkRef(paraIndex, k) });
  });
  return out;
}

/** The `[start, end)` units of `html` with the tags around them, minus the `omit` ranges. */
export function sliceHtml(html: string, start: number, end: number, omit: readonly { start: number; end: number }[] = []): string {
  const tokens = tokenizeHtml(html);
  let pos = 0;
  let out = "";
  const open: { name: string; raw: string; shown: boolean }[] = [];
  const show = () => {
    for (const o of open) if (!o.shown) { out += o.raw; o.shown = true; }
  };
  const inside = (p: number) => p >= start && p < end && !omit.some((r) => p >= r.start && p < r.end);
  for (const t of tokens as HtmlToken[]) {
    if (t.type === "text") {
      if (t.rawText) continue;
      let piece = "";
      for (const ch of decodeEntities(t.raw)) {
        if (WS.test(ch)) {
          if (pos > start && pos < end) piece += ch;
        } else {
          if (inside(pos)) piece += ch;
          pos += ch.length;
        }
      }
      if (piece.trim() || (piece && out)) { show(); out += escapeText(piece); }
    } else if (t.type === "start") {
      if (t.name === "img") {
        if (inside(pos)) { show(); out += t.raw; }
        pos++;
      } else if (t.name === "br" || t.name === "hr" || t.name === "wbr") {
        if (pos > start && pos < end) out += t.raw;
      } else if (!t.selfClosing) {
        open.push({ name: t.name, raw: t.raw, shown: false });
      }
    } else if (t.type === "end") {
      for (let k = open.length - 1; k >= 0; k--) {
        if (open[k].name !== t.name) continue;
        for (const o of open.splice(k).reverse()) if (o.shown) out += `</${o.name}>`;
        break;
      }
    }
  }
  for (const o of open.reverse()) if (o.shown) out += `</${o.name}>`;
  return out;
}

/** Html of the note a link opens, without its own number and "back" links. One entry per paragraph. */
export function noteHtml(chapter: Pick<SourceChapter, "paras">, link: ParaLink): string[] {
  if (link.kind !== "note") return [];
  const from = chapter.paras.findIndex((p) => p.id === link.target.paraId);
  const to = chapter.paras.findIndex((p) => p.id === link.noteEnd.paraId);
  if (from < 0 || to < from) return [];
  const out: string[] = [];
  for (let i = from; i <= to; i++) {
    const p = chapter.paras[i];
    const start = i === from ? link.target.at : 0;
    const end = i === to ? link.noteEnd.at : Infinity;
    const back = (p.links ?? []).filter((l) => l.kind === "back");
    const links = placeLinks(p.links, i, p.html).filter((l) => l.kind !== "back" && l.start >= start && l.end <= end);
    let html = sliceHtml(injectLinks(p.html, links), start, end, back);
    if (i === from) html = html.replace(/^((?:\s*<[^>]+>)*)[\s.:)\]]+/, "$1");
    if (html.replace(/<(?!img)[^>]+>/g, "").trim()) out.push(html);
  }
  return out;
}

