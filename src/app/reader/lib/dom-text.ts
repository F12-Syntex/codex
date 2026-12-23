/**
 * Text of a rendered paragraph as the pipeline sees it, mapped back to DOM ranges: `<br>` and block
 * boundaries read as a line break, exactly like `walkText` (shared/pipeline/html.ts).
 */

import { BLOCK_ELEMENTS } from "@shared/pipeline/html";

export interface DomText {
  text: string;
  /** DOM range of `[start, end)`, or null if it holds no text. */
  range(start: number, end: number): Range | null;
}

export function contentOf(paraEl: Element): Element {
  return paraEl.querySelector("[data-para-content]") ?? paraEl;
}

export function domText(root: Element): DomText {
  const nodes: { node: Text; start: number; end: number }[] = [];
  let text = "";
  const sep = () => { if (text && !text.endsWith("\n")) text += "\n"; };
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n as Text).data;
      if (t) nodes.push({ node: n as Text, start: text.length, end: (text += t).length });
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const tag = (n as Element).tagName.toLowerCase();
    if (tag === "br") { sep(); return; }
    const block = BLOCK_ELEMENTS.has(tag);
    if (block) sep();
    n.childNodes.forEach(walk);
    if (block) sep();
  };
  root.childNodes.forEach(walk);
  return {
    text,
    range(start, end) {
      const a = nodes.find((x) => x.end > start);
      const b = nodes.findLast((x) => x.start < end);
      if (!a || !b || end <= start) return null;
      const r = document.createRange();
      r.setStart(a.node, Math.max(0, start - a.start));
      r.setEnd(b.node, Math.min(b.node.length, end - b.start));
      return r;
    },
  };
}

/** Range of the character at unit `at` (visible non-whitespace characters, `pipeline/links.ts`). */
export function rangeAtUnit(root: Element, at: number): Range | null {
  const d = domText(root);
  let n = 0;
  for (let i = 0; i < d.text.length; i++) {
    if (/\s/.test(d.text[i])) continue;
    if (n++ === at) return d.range(i, i + 1);
  }
  return null;
}
