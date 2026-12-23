/**
 * Rules for moving a book between shelves while it is read. The user's own moves win: after one,
 * the automatic move it contradicts stays off until there is new evidence (see `rearms`).
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { finishedView, isFinishedView } from "./shelves";

/** Settings key; anything but "false" means on. */
export const AUTO_STATUS_KEY = "autoReadingStatus";

export interface ReadingFlags {
  /** The user took this book off Reading: opening it doesn't put it back. */
  holdOpen: boolean;
  /** The user re-shelved this book: the end only counts again after reading from an earlier chapter. */
  holdFinish: boolean;
  /** The end of the last chapter was reached. */
  reachedEnd: boolean;
}

export const NO_FLAGS: ReadingFlags = { holdOpen: false, holdFinish: false, reachedEnd: false };

export interface ReadingPlace {
  chapter: number;
  totalChapters: number;
  page?: number;
  totalPages?: number;
}

/** Shelf to move to when a book is opened, or null. Works from every shelf that isn't "done", "dropped" included. */
export function shelfOnOpen(view: string, flags: ReadingFlags, enabled: boolean): string | null {
  if (!enabled || flags.holdOpen || flags.reachedEnd || view === "reading" || isFinishedView(view)) return null;
  return "reading";
}

/** Shelf to move to when the last chapter's end is reached, or null. */
export function shelfOnEnd(section: string, view: string, flags: ReadingFlags, enabled: boolean): string | null {
  if (!enabled || flags.holdFinish || isFinishedView(view)) return null;
  return finishedView(section);
}

/** True when a position shows real reading before the end, so reaching the end counts again. */
export function rearms(p: ReadingPlace): boolean {
  if (p.totalChapters > 1) return p.chapter < p.totalChapters - 1;
  return (p.totalPages ?? 1) > 1 && (p.page ?? 0) / (p.totalPages ?? 1) < 0.5;
}

/** Flags after the user moved a book from one shelf to another. */
export function flagsAfterManualMove(from: string, to: string, flags: ReadingFlags): ReadingFlags {
  if (from === to) return flags;
  if (isFinishedView(from) && isFinishedView(to)) return flags;
  return {
    holdOpen: to !== "reading" && from === "reading",
    holdFinish: !isFinishedView(to),
    reachedEnd: isFinishedView(to),
  };
}
