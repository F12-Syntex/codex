/**
 * Chapter heat: how much a chapter matters to THIS reader, 0 to 100. Not a grade of the writing.
 *
 * PURE: no `electron`, Node or DOM imports. A chapter is only ever scored after it was read, so a
 * score can never give away what is ahead.
 */

import type { ChapterId } from "../pipeline/types";

export interface ChapterHeat {
  chapterId: ChapterId;
  chapterIndex: number;
  /** What Codex thinks; null when only the reader scored it. */
  ai: number | null;
  /** The event that decided it, in one sentence. */
  reason: string;
  /** The reader's own score. It wins, and later chapters are scored with it in mind. */
  reader: number | null;
}

export interface HeatRun {
  state: "running" | "done" | "stopped" | "error";
  done: number;
  total: number;
  /** Readable, when `state` is "error". */
  error?: string;
}

export interface BookHeat {
  chapters: ChapterHeat[];
  /** Last chapter that may have a score (-1 = none read). */
  readTo: number;
  /** Scoring of chapters read before, while it goes on or since it ended. */
  run: HeatRun | null;
}

/** One choice of how many earlier chapters to score. */
export interface HeatPlanOption {
  chapters: number;
  /** Null when the model's price isn't known. */
  costUsd: number | null;
}

export interface HeatPlan {
  /** Read chapters without a score. */
  unscored: number;
  /** Most recent chapters first in: "the last 25", "the last 100", all. Never empty when `unscored` > 0. */
  options: HeatPlanOption[];
}

export interface HeatRpcMap {
  "book:heat:get": (filePath: string) => BookHeat;
  /** The reader's score; null takes it back. */
  "book:heat:set": (filePath: string, chapterIndex: number, score: number | null) => void;
  /** Score one read chapter now, also when it has a score. Resolves when it is done. */
  "book:heat:score": (filePath: string, chapterIndex: number) => { ok: boolean; error?: string };
  "book:heat:plan": (filePath: string) => HeatPlan;
  /** Score the last `count` read chapters that have no score. */
  "book:heat:catchUp": (filePath: string, count: number) => void;
  "book:heat:stop": (filePath: string) => void;
}

export const heatOf = (h: Pick<ChapterHeat, "ai" | "reader">): number | null => h.reader ?? h.ai;

export function clampHeat(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null;
}

/** From here on a chapter counts as a big one. */
export const HOT = 70;

export function heatWord(score: number): string {
  if (score < 25) return "Quiet";
  if (score < 50) return "Warm";
  if (score < HOT) return "Lively";
  return score < 88 ? "Hot" : "Blazing";
}
