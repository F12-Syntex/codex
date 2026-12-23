/**
 * Highlights, notes, quotes and bookmarks as one list (Notebook, Quotes window, export, cards).
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import type { ParaRef } from "../pipeline/types";

/** Named highlight colours, in the order the swatches are shown. The first is the default. */
export const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink", "purple"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];
export const DEFAULT_HIGHLIGHT_COLOR: HighlightColor = "yellow";

export const HIGHLIGHT_COLOR_LABELS: Record<HighlightColor, string> = {
  yellow: "Yellow", green: "Green", blue: "Blue", pink: "Pink", purple: "Purple",
};

export function isHighlightColor(v: unknown): v is HighlightColor {
  return typeof v === "string" && (HIGHLIGHT_COLORS as readonly string[]).includes(v);
}

export type NoteKind = "highlight" | "note" | "quote" | "bookmark";

export const NOTE_KIND_LABELS: Record<NoteKind, string> = {
  highlight: "Highlight", note: "Note", quote: "Quote", bookmark: "Bookmark",
};

/** One entry of the Notebook. A highlight across several paragraphs is one entry with several ids. */
export interface NoteItem {
  /** Unique across kinds: `highlight:12`, `quote:3`… */
  key: string;
  kind: NoteKind;
  /** Row ids in the kind's own table (`annotations`, `quotes`, `bookmarks`). */
  ids: number[];
  filePath: string;
  bookTitle: string;
  author: string;
  chapterIndex: number;
  chapterTitle: string;
  paraIndex: number;
  /** Character offset inside the paragraph (orders entries of one paragraph). */
  offset: number;
  /** Where to jump. Null for an old row whose book hasn't been opened since the ParaRef migration. */
  ref: ParaRef | null;
  /** `data-hl-id`s of its marks on the page (highlights and quotes). */
  marks: string[];
  /** The passage: highlighted words, quote, or the start of the annotated/bookmarked paragraph. */
  text: string;
  /** What the reader wrote about it. */
  note: string;
  color?: HighlightColor;
  speaker?: string;
  /** Epoch ms; 0 when unknown. */
  createdAt: number;
}

export type NotesExportFormat = "markdown" | "csv" | "json";

export interface NotesExportRequest {
  /** One book; omit for every book. */
  filePath?: string;
  format: NotesExportFormat;
}

export interface SaveResult {
  /** False when the user closed the dialog. */
  saved: boolean;
  path?: string;
  /** Entries written (exports). */
  count?: number;
}
