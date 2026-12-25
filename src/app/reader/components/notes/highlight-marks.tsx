"use client";

/** How coloured highlights look on the page, and which one a click means. */

import type { MouseEvent } from "react";
import { HIGHLIGHT_COLORS } from "@shared/notes/types";
import { highlightVar } from "@/components/notes/colors";

/*
 * Drawn from the pen colours with the appearance's own ink, so marked text keeps the contrast
 * of the page on every paper: light papers set data-appearance="light", which flips --label. The
 * ink is fixed (not inherited) because AI formatting can colour or gradient-fill the text below.
 * Nothing here changes layout: page breaks are the same with and without highlights.
 */
const CSS_TEXT = `
.reader-content { --hl-mix: 34%; --hl-ink: rgb(255 255 255 / 0.94); }
[data-appearance="light"] .reader-content { --hl-mix: 42%; --hl-ink: rgb(0 0 0 / 0.88); }
${HIGHLIGHT_COLORS.map((c) => `.codex-hl-${c} { --hl-c: ${highlightVar(c)}; }`).join("\n")}
.codex-hl-own {
  background: color-mix(in srgb, var(--hl-c) var(--hl-mix), transparent);
  color: var(--hl-ink);
  -webkit-text-fill-color: currentColor;
  text-shadow: none;
  padding-block: 0.12em;
  border-radius: 0.2em;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
  cursor: var(--cursor-hand);
  transition: background-color 0.15s cubic-bezier(0.32, 0.72, 0, 1);
}
.codex-hl-own:hover { background: color-mix(in srgb, var(--hl-c) calc(var(--hl-mix) + 10%), transparent); }
.codex-hl-own .wiki-entity { color: inherit; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
.codex-hl-own .reader-drop-cap { background: inherit; border-radius: 0.06em; }
/* The reader wrote a note on it: a solid line under the wash. */
.codex-hl-noted { box-shadow: inset 0 -0.13em 0 color-mix(in srgb, var(--hl-c) 85%, transparent); }
/* A rewrite replaced the words: the paragraph is underlined instead of filled. */
.codex-hl-approx, .codex-hl-approx:hover {
  background: transparent;
  color: inherit;
  -webkit-text-fill-color: inherit;
  text-decoration: underline dashed color-mix(in srgb, var(--hl-c) 75%, transparent);
  text-decoration-thickness: 1.5px;
  text-underline-offset: 0.25em;
}
.codex-hl-quote { cursor: var(--cursor-hand); }
`;

export function HighlightStyles() {
  return <style>{CSS_TEXT}</style>;
}

export interface MarkTarget {
  /** `data-hl-id`: `h<annotation id>` or `q<quote id>`. */
  mark: string;
  /** The line fragment that was clicked, for anchoring a popover. */
  rect: DOMRect;
}

const wordsOf = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

/** The highlight or saved quote under a plain click. A character's name inside a longer highlight
 *  still opens the character; a highlight that is just the name opens the highlight. */
export function markAt(e: MouseEvent): MarkTarget | null {
  if (!(window.getSelection()?.isCollapsed ?? true)) return null;
  const el = (e.target as Element).closest<HTMLElement>("mark[data-hl-id]");
  const mark = el?.dataset.hlId;
  if (!el || !mark) return null;
  const entity = (e.target as Element).closest("[data-wiki-id]");
  if (entity) {
    const parts = Array.from(e.currentTarget.querySelectorAll(`mark[data-hl-id="${CSS.escape(mark)}"]`));
    if (wordsOf(parts.map((p) => p.textContent).join("")) !== wordsOf(entity.textContent)) return null;
  }
  const rects = Array.from(el.getClientRects());
  const hit = rects.find((r) => e.clientX >= r.left - 1 && e.clientX <= r.right + 1 && e.clientY >= r.top - 1 && e.clientY <= r.bottom + 1);
  return { mark, rect: hit ?? el.getBoundingClientRect() };
}
