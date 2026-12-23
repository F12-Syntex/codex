/**
 * Reading modes: the ways a chapter can be reworded for the page. One table for main (prompts,
 * guards, stored prefs) and the renderer (mode picker, AI Tools, bulk sheet).
 *
 * PURE: no `electron`, Node or DOM imports.
 *
 * Every mode is a rewrite layer on top of the book's own text (`RewriteLayer`): the source is never
 * changed, and anchors, search and the knowledge database keep working on it.
 */

import type { RewriteMode } from "./types";

/** What a book is set to: a mode, or the original text. */
export type ReadingMode = "off" | RewriteMode;

export interface ReadingModeInfo {
  id: ReadingMode;
  label: string;
  /** One line under the label. */
  description: string;
}

export const READING_MODES: readonly ReadingModeInfo[] = [
  { id: "off", label: "Original", description: "The book as written" },
  { id: "polish", label: "Typos fixed", description: "Only mistakes corrected, nothing reworded" },
  { id: "clean", label: "Cleaned up", description: "Clumsy sentences smoothed, same length" },
  { id: "concise", label: "Concise", description: "About a quarter shorter, nothing missing" },
  { id: "brief", label: "Brief", description: "About half as long, every event kept" },
];

export const REWRITE_MODES: readonly RewriteMode[] = ["polish", "clean", "concise", "brief"];

export function isReadingMode(v: unknown): v is ReadingMode {
  return v === "off" || REWRITE_MODES.includes(v as RewriteMode);
}

export function readingModeInfo(mode: ReadingMode): ReadingModeInfo {
  return READING_MODES.find((m) => m.id === mode) ?? READING_MODES[0];
}
