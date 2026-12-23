/**
 * Where text sits in the paginated columns: which page shows a character, and which character a
 * page starts with. The slider lays every page out side by side, so "page" is just an x offset;
 * all positions are read relative to the slider, which keeps them right mid page-turn animation.
 */

export interface TextPoint {
  /** `data-para-idx` of the paragraph. */
  index: number;
  paraId: string;
  /** UTF-16 offset into the paragraph's visible text. */
  offset: number;
  /** `offset` as a share of the paragraph (0–1). */
  frac: number;
  /** Length of the paragraph's visible text. */
  length: number;
}

const paragraphs = (slider: HTMLElement) => slider.querySelectorAll<HTMLElement>("[data-para-id]");
const contentOf = (el: HTMLElement): HTMLElement => el.querySelector<HTMLElement>("[data-para-content]") ?? el;

function textNodes(root: HTMLElement): { nodes: Text[]; length: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let length = 0;
  while (walker.nextNode()) {
    const n = walker.currentNode as Text;
    nodes.push(n);
    length += n.length;
  }
  return { nodes, length };
}

/** Box of the character at `offset` (the next drawn one, if it is a collapsed space). Null when
 *  nothing is drawn from there on. */
function charRect(nodes: Text[], offset: number): DOMRect | null {
  const range = document.createRange();
  let base = 0;
  let tries = 0;
  for (const n of nodes) {
    for (let i = Math.max(0, offset - base); i < n.length; i++) {
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const r = range.getClientRects()[0];
      if (r) return r;
      if (++tries > 40) return null;
    }
    base += n.length;
  }
  return null;
}

/** Its left edge in slider space. */
function charLeft(nodes: Text[], offset: number, originX: number): number | null {
  const r = charRect(nodes, offset);
  return r ? r.left - originX : null;
}

const pointIn = (el: HTMLElement, offset: number, length: number): TextPoint => ({
  index: parseInt(el.dataset.paraIdx ?? "0", 10),
  paraId: el.dataset.paraId ?? "",
  offset,
  frac: length > 0 ? offset / length : 0,
  length,
});

/** The first visible character at or after the start of `page`. Null past the last paragraph. */
export function firstPointFrom(slider: HTMLElement, page: number, stride: number): TextPoint | null {
  const list = paragraphs(slider);
  if (list.length === 0 || stride <= 0) return null;
  const x0 = page * stride - 1;
  // First paragraph that starts on this page or later.
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].offsetLeft >= x0) hi = mid;
    else lo = mid + 1;
  }
  // The paragraph before it may still be running when the page starts.
  const before = list[lo - 1];
  if (before) {
    const originX = slider.getBoundingClientRect().left;
    const rects = before.getClientRects();
    const last = rects[rects.length - 1];
    if (last && last.left - originX >= x0) {
      const { nodes, length } = textNodes(contentOf(before));
      let a = 0;
      let b = length;
      while (a < b) {
        const mid = (a + b) >> 1;
        const left = charLeft(nodes, mid, originX);
        if (left === null || left >= x0) b = mid;
        else a = mid + 1;
      }
      if (a < length && charLeft(nodes, a, originX) !== null) return pointIn(before, a, length);
    }
  }
  return lo < list.length ? pointIn(list[lo], 0, paraLength(list[lo])) : null;
}

/** Length of a paragraph's visible text, counted like `TextPoint.offset`. */
export const paraLength = (el: HTMLElement): number => textNodes(contentOf(el)).length;

/** The page showing a character of the paragraph at `index`; -1 when it isn't rendered. */
export function pageOf(slider: HTMLElement, index: number, offset: number, stride: number): number {
  const el = slider.querySelector<HTMLElement>(`[data-para-idx="${index}"]`);
  if (!el || stride <= 0) return -1;
  let left = el.offsetLeft;
  if (offset > 0) {
    const { nodes, length } = textNodes(contentOf(el));
    left = charLeft(nodes, Math.min(offset, Math.max(0, length - 1)), slider.getBoundingClientRect().left) ?? left;
  }
  return Math.max(0, Math.floor((left + 1) / stride));
}

/** Boxes of every text fragment and picture on `page`, relative to the page's top left. */
export function pageBoxes(slider: HTMLElement, page: number, stride: number, pageWidth: number): { left: number; top: number; right: number; bottom: number }[] {
  const origin = slider.getBoundingClientRect();
  const x0 = page * stride;
  const out: { left: number; top: number; right: number; bottom: number }[] = [];
  const add = (rects: DOMRectList) => {
    for (const r of rects) {
      const left = r.left - origin.left - x0;
      if (r.width < 1 || r.height < 1 || left < -1 || left >= pageWidth) continue;
      out.push({ left, right: left + r.width, top: r.top - origin.top, bottom: r.bottom - origin.top });
    }
  };
  const range = document.createRange();
  for (const child of slider.children) {
    const onPage = Array.from(child.getClientRects()).some((r) => {
      const left = r.left - origin.left - x0;
      return left < pageWidth && left + r.width > 0;
    });
    if (!onPage) continue;
    const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      range.selectNodeContents(walker.currentNode);
      add(range.getClientRects());
    }
    for (const img of child.querySelectorAll("img, svg.book-image")) add(img.getClientRects());
  }
  return out;
}

// ── Scrolling: one tall column, so a place in the text is a y offset in slider space ──────────

/** The first character whose line starts at or below `y` (a line counts from its middle). */
export function firstPointBelow(slider: HTMLElement, y: number): TextPoint | null {
  const list = paragraphs(slider);
  const y0 = y - 1;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].offsetTop >= y0) hi = mid;
    else lo = mid + 1;
  }
  const before = list[lo - 1];
  if (before && before.offsetTop + before.offsetHeight > y0) {
    const originY = slider.getBoundingClientRect().top;
    const { nodes, length } = textNodes(contentOf(before));
    let a = 0;
    let b = length;
    while (a < b) {
      const mid = (a + b) >> 1;
      const r = charRect(nodes, mid);
      if (!r || r.top + r.height / 2 - originY >= y0) b = mid;
      else a = mid + 1;
    }
    if (a < length && charRect(nodes, a)) return pointIn(before, a, length);
  }
  return lo < list.length ? pointIn(list[lo], 0, paraLength(list[lo])) : null;
}

/** Top of the line showing a character of the paragraph at `index`; -1 when it isn't rendered. */
export function topOf(slider: HTMLElement, index: number, offset: number): number {
  const el = slider.querySelector<HTMLElement>(`[data-para-idx="${index}"]`);
  if (!el) return -1;
  if (offset <= 0) return el.offsetTop;
  const { nodes, length } = textNodes(contentOf(el));
  const r = charRect(nodes, Math.min(offset, Math.max(0, length - 1)));
  return r ? Math.max(0, r.top - slider.getBoundingClientRect().top - 2) : el.offsetTop;
}

/** First and last paragraph index drawn between two heights. */
export function parasBetween(slider: HTMLElement, top: number, bottom: number): [number, number] {
  let first = -1;
  let last = -1;
  for (const el of slider.querySelectorAll<HTMLElement>("[data-para-idx]")) {
    if (el.offsetTop >= bottom) break;
    if (el.offsetTop + el.offsetHeight <= top) continue;
    last = parseInt(el.dataset.paraIdx ?? "0", 10);
    if (first < 0) first = last;
  }
  return [Math.max(0, first), Math.max(0, last)];
}
