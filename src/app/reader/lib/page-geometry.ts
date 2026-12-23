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

/** Left edge of the character at `offset` in slider space (the next drawn one, if it is a
 *  collapsed space). Null when nothing is drawn from there on. */
function charLeft(nodes: Text[], offset: number, originX: number): number | null {
  const range = document.createRange();
  let base = 0;
  let tries = 0;
  for (const n of nodes) {
    for (let i = Math.max(0, offset - base); i < n.length; i++) {
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const r = range.getClientRects()[0];
      if (r) return r.left - originX;
      if (++tries > 40) return null;
    }
    base += n.length;
  }
  return null;
}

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
  const point = (el: HTMLElement, offset: number, length: number): TextPoint => ({
    index: parseInt(el.dataset.paraIdx ?? "0", 10),
    paraId: el.dataset.paraId ?? "",
    offset,
    frac: length > 0 ? offset / length : 0,
    length,
  });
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
      if (a < length && charLeft(nodes, a, originX) !== null) return point(before, a, length);
    }
  }
  return lo < list.length ? point(list[lo], 0, textNodes(contentOf(list[lo])).length) : null;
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
