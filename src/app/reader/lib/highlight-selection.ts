/**
 * The text selection as pipeline text: one segment per book paragraph it touches, with offsets
 * into the paragraph's visible text counted the way `walkText` counts them (`<br>` and block
 * boundaries are one "\n"), so a stored highlight is found again exactly where it was made.
 */

import { BLOCK_ELEMENTS } from "@shared/pipeline/html";

export interface SelectedSegment {
  paraId: string;
  text: string;
  /** Offset of `text` in the paragraph. */
  start: number;
}

/** The part of `range` inside one paragraph's content; null if it selects no visible text. */
function segmentIn(content: Element, range: Range): { text: string; start: number } | null {
  let length = 0;
  let endsWithSep = true; // no separator at the very start
  let text = "";
  let start = -1;

  const separator = () => {
    if (endsWithSep) return;
    endsWithSep = true;
    if (start >= 0) text += "\n";
    length += 1;
  };
  const visit = (node: Node, skipped: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const data = node.nodeValue ?? "";
      if (!data) return;
      // Speaker badges count for the offset (they are part of the page text) but aren't quoted.
      if (!skipped && range.intersectsNode(node)) {
        const from = node === range.startContainer ? range.startOffset : 0;
        const to = node === range.endContainer ? range.endOffset : data.length;
        if (to > from) {
          if (start < 0) start = length + from;
          text += data.slice(from, to);
        }
      }
      length += data.length;
      endsWithSep = false;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") { separator(); return; }
    const block = BLOCK_ELEMENTS.has(tag);
    if (block) separator();
    for (const child of Array.from(el.childNodes)) visit(child, skipped || el.hasAttribute("data-tts-skip"));
    if (block) separator();
  };
  for (const child of Array.from(content.childNodes)) visit(child, false);

  const lead = text.length - text.trimStart().length;
  const trimmed = text.trim();
  return trimmed ? { text: trimmed, start: start + lead } : null;
}

/** Segments of the current selection inside `root`, in page order. Text that isn't the book's
 *  (the chapter heading, a "what if" continuation, images) is left out. */
export function selectedSegments(root: Element | null, selection: Selection | null = window.getSelection()): SelectedSegment[] {
  if (!root || !selection || selection.rangeCount === 0 || selection.isCollapsed) return [];
  const range = selection.getRangeAt(0);
  const out: SelectedSegment[] = [];
  for (const para of root.querySelectorAll<HTMLElement>("[data-para-id]")) {
    if (!range.intersectsNode(para)) continue;
    const content = para.querySelector("[data-para-content]");
    const seg = content && segmentIn(content, range);
    if (seg) out.push({ paraId: para.dataset.paraId!, ...seg });
  }
  return out;
}

/** Briefly light up the passage a jump landed on. */
export function flashPassage(target: Element): void {
  const id = target.getAttribute("data-hl-id");
  const parts = id ? Array.from(document.querySelectorAll(`[data-hl-id="${CSS.escape(id)}"]`)) : [target.querySelector("[data-para-content]") ?? target];
  const glow = "color-mix(in srgb, var(--accent-brand) 45%, transparent)";
  const clear = "color-mix(in srgb, var(--accent-brand) 0%, transparent)";
  for (const el of parts) {
    el.animate(
      [{ boxShadow: `0 0 0 0.22em ${glow}` }, { boxShadow: `0 0 0 0.22em ${glow}`, offset: 0.45 }, { boxShadow: `0 0 0 0.22em ${clear}` }],
      { duration: 1400, easing: "ease-out" },
    );
  }
}
