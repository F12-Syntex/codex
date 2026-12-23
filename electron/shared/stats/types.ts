/**
 * Reading stats contract (area "stats"): time and pages per book per local day.
 *
 * PURE: no `electron`, Node or DOM imports. Shared by main (`electron/stats/*`) and the renderer
 * (`src/lib/stats/*`, `src/components/stats/*`).
 */

/** Local calendar day, `YYYY-MM-DD`. Always the reader's own clock, never UTC. */
export type DayKey = string;

export const DEFAULT_GOAL_MINUTES = 20;
export const GOAL_MIN = 5;
export const GOAL_MAX = 240;
/** Reading at least this long keeps the streak alive. */
export const STREAK_MIN_SECONDS = 60;

/** One flush from a reader window. */
export interface ReadingLogEntry {
  filePath: string;
  title: string;
  day: DayKey;
  seconds: number;
  pages: number;
}

export interface DayTotal {
  day: DayKey;
  seconds: number;
  pages: number;
}

/** One book on one day (a `reading_days` row). */
export interface BookDay extends DayTotal {
  filePath: string;
  title: string;
}

export interface BookTotal {
  filePath: string;
  title: string;
  seconds: number;
  pages: number;
  /** Days with any reading. */
  days: number;
  lastDay: DayKey;
}

export interface Streak {
  current: number;
  best: number;
  /** False while today still has to be read to extend the streak. */
  readToday: boolean;
}

export type StatsRange = "week" | "month" | "year" | "all";

export interface StatsOverview {
  today: DayKey;
  goalMinutes: number;
  todaySeconds: number;
  todayPages: number;
  streak: Streak;
  /** Every day with reading, oldest first. */
  days: DayTotal[];
  /** Years with reading, newest first. */
  years: number[];
}

export interface YearReview {
  year: number;
  seconds: number;
  pages: number;
  activeDays: number;
  /** Books read for at least a minute. */
  books: number;
  finished: number;
  longestStreak: number;
  bestDay: DayTotal | null;
  /** Seconds per month, January first. */
  months: number[];
  /** Seconds per weekday, Monday first. */
  weekdays: number[];
  topBooks: BookTotal[];
}

export interface StatsRpcMap {
  "stats:log": (entries: ReadingLogEntry[]) => void;
  "stats:overview": () => StatsOverview;
  /** Time per book, most read first. */
  "stats:books": (range: StatsRange) => BookTotal[];
  "stats:year": (year: number) => YearReview;
  /** Stores the daily goal (clamped) and returns it. */
  "stats:goal:set": (minutes: number) => number;
}
