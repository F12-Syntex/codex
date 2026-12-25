/**
 * Book progress: the ONE formula (reader TOC, library cards, detail views).
 *
 * Progress = (completed chapters + fraction of the current chapter) / total chapters, counting only
 * numbered chapters when the book has them: the first page of chapter 1 is 0%, cover or not.
 * It never reaches 100% from position alone: 100% is reserved for a finished book
 * (`finished: true`, i.e. the library's Finished status).
 */

import type { LibraryProgress } from "@shared/library/types";

/**
 * Where a book is, in words: "Chapter 3 of 14", or "Page 5 of 32" when it is all one chapter (a
 * comic volume, a short story). Null on a page outside the story, such as the cover.
 */
export function placeLabel(p: LibraryProgress): string | null {
  if (p.totalChapters === 1) {
    return p.totalPages && p.page !== undefined ? `Page ${Math.min(p.page + 1, p.totalPages)} of ${p.totalPages}` : null;
  }
  if (p.numbered) return p.number ? `Chapter ${p.number} of ${p.numbered}` : null;
  return `Chapter ${Math.min(p.chapter + 1, p.totalChapters)} of ${p.totalChapters}`;
}

export interface BookProgressInput {
  /** 0-based chapter the reader is on. */
  chapterIndex: number;
  totalChapters: number;
  /** 0-based page within the chapter and its page count (optional; defaults to the chapter start). */
  page?: number;
  totalPages?: number;
  /** The chapter's number as shown and how many are numbered (`LibraryProgress`). */
  number?: number | null;
  numbered?: number;
  finished?: boolean;
}

/** 0–100. Position-only progress is capped at 99. */
export function bookProgress({ chapterIndex, totalChapters, page = 0, totalPages = 0, number, numbered = 0, finished = false }: BookProgressInput): number {
  if (finished) return 100;
  if (!(totalChapters > 0)) return 0;
  const within = totalPages > 0 ? Math.max(0, Math.min(page, totalPages - 1)) / totalPages : 0;
  if (numbered > 0 && number) return Math.min(99, ((Math.min(number, numbered) - 1 + within) / numbered) * 100);
  if (numbered > 0 && chapterIndex < totalChapters - numbered) return 0; // still in the front matter
  const ch = Math.max(0, Math.min(chapterIndex, totalChapters - 1));
  return Math.min(99, ((ch + within) / totalChapters) * 100);
}
