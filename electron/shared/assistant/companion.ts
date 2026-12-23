/**
 * Reading companions: task I/O and stored shapes for the chapter check-in, Simplify, "Story so
 * far", the highlights digest, the series catch-up and vocabulary drills.
 *
 * PURE: no `electron`, Node or DOM imports.
 *
 * None of the inputs carries a frontier: main always works out how far the reader has read, so a
 * renderer can't ask for more than that.
 */

import type { ParaRef } from "../pipeline/types";
import type { SrsState } from "../srs";

// ── chapter.quiz ────────────────────────────────────────────────────────────

export interface QuizInput {
  filePath: string;
  /** 0-based; must be a chapter the reader has finished. */
  chapterIndex: number;
  bookTitle?: string;
}

/** A chapter with less text than this can't carry three fair questions. */
export const QUIZ_MIN_CHARS = 600;

export interface QuizQuestion {
  /** Stable for the same question about the same paragraph. */
  id: string;
  question: string;
  options: string[];
  /** Index into `options`. */
  answer: number;
  explanation: string;
  /** The paragraph that supports the answer (always a real one). */
  ref: ParaRef;
  snippet: string;
}

export interface QuizOutput {
  chapterIndex: number;
  chapterId: string;
  questions: QuizQuestion[];
}

export interface NewQuizCard {
  question: QuizQuestion;
  chapterIndex: number;
}

/** A missed question kept for later (`quiz_cards`), scheduled with SM-2. */
export interface QuizCard extends QuizQuestion {
  cardId: number;
  chapterIndex: number;
  srs: SrsState;
}

export interface QuizResultInput {
  filePath: string;
  chapterId: string;
  chapterIndex: number;
  score: number;
  total: number;
}

export interface QuizOverview {
  /** Saved questions due now. */
  due: number;
  /** All saved questions of the book. */
  saved: number;
  nextDueAt: number | null;
  /** Latest score per chapter id. */
  results: Record<string, { chapterIndex: number; score: number; total: number; takenAt: number }>;
}

// ── selection.simplify ──────────────────────────────────────────────────────

/** "plain": everyday words, same detail. "simple": short sentences for a new reader. */
export type SimplifyLevel = "plain" | "simple";

export interface SimplifyInput {
  text: string;
  level: SimplifyLevel;
  ref: ParaRef;
  bookTitle?: string;
}

export interface SimplifyOutput {
  /** Plain text; paragraphs separated by a blank line. */
  text: string;
}

// ── entity.timeline ("Story so far") ────────────────────────────────────────

export interface TimelineInput {
  filePath: string;
  entityId: string;
  bookTitle?: string;
}

export interface TimelineLine {
  text: string;
  chapterIndex: number;
  ref: ParaRef;
}

export interface TimelineOutput {
  name: string;
  /** In story order; empty when nothing usable has been read yet. */
  lines: TimelineLine[];
}

// ── book.digest ─────────────────────────────────────────────────────────────

export type HighlightKind = "quote" | "highlight" | "comment";

export interface DigestInput {
  filePath: string;
  bookTitle?: string;
}

export interface DigestSource {
  /** Number used by `themes[].sources` and `takeaways[].sources`. */
  n: number;
  kind: HighlightKind;
  text: string;
  note?: string;
  chapterIndex: number;
  ref: ParaRef;
}

export interface DigestOutput {
  themes: { title: string; summary: string; sources: number[] }[];
  takeaways: { text: string; sources: number[] }[];
  /** Only the passages that are cited above. */
  sources: DigestSource[];
  /** Passages given to the model. */
  used: number;
}

export interface DigestSources {
  /** Every quote, highlight and comment of the book. */
  total: number;
  /** Those within what has been read (the only ones a digest uses). */
  readable: number;
}

/** Fewer passages than this and there is nothing to find a theme in. */
export const DIGEST_MIN_PASSAGES = 3;

// ── series.catchup ──────────────────────────────────────────────────────────

export interface SeriesVolumeRef {
  filePath: string;
  title: string;
  number: number;
}

export interface SeriesPosition {
  name: string;
  /** This book's number in the series. */
  number: number;
  /** Earlier volumes in the library, ascending. */
  earlier: SeriesVolumeRef[];
}

export interface SeriesPlanVolume extends SeriesVolumeRef {
  /** Chapters finished in Codex; 0 = never read here. */
  chaptersRead: number;
  chaptersTotal: number;
  /** Read chapters that still need a summary (one request each). */
  missingSummaries: number;
  /** "unreadable": the file could not be opened or has no text (image books). */
  state: "read" | "partial" | "unread" | "unreadable";
}

export interface SeriesPlan extends SeriesPosition {
  volumes: SeriesPlanVolume[];
  /** Whether any earlier volume has readable material. */
  enough: boolean;
  /** AI requests for each depth. */
  requests: { full: number; quick: number };
}

export interface SeriesCatchupInput {
  filePath: string;
  bookTitle?: string;
  /** "full" summarises the missing chapters first; "quick" uses short excerpts of them. */
  depth: "full" | "quick";
}

export interface SeriesCatchupOutput {
  volumes: { number: number; title: string; bullets: string[]; chaptersRead: number; chaptersTotal: number }[];
  /** Threads still open going into this book. */
  openThreads: string[];
}

// ── vocab.drill ─────────────────────────────────────────────────────────────

export interface DrillInput {
  /** `vocab_items` ids; main reads the words itself. */
  ids: number[];
}

export interface DrillItem {
  id: number;
  /** The sentence around the blank. */
  before: string;
  after: string;
  /** The exact form that was removed. */
  answer: string;
}

export interface DrillOutput {
  items: DrillItem[];
}

export const DRILL_BATCH = 8;
