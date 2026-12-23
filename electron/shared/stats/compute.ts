/** Reading stats maths. PURE: no `electron`, Node or DOM imports. */

import {
  GOAL_MAX, GOAL_MIN, STREAK_MIN_SECONDS,
  type BookDay, type BookTotal, type DayKey, type DayTotal, type StatsRange, type Streak, type YearReview,
} from "./types";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");

export function dayKey(date: Date): DayKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Day arithmetic runs in UTC on the calendar date, so daylight saving can't skip or repeat a day.
const toUtc = (day: DayKey): Date => new Date(`${day}T00:00:00Z`);
const fromUtc = (d: Date): DayKey => d.toISOString().slice(0, 10);

/** A real calendar date in `YYYY-MM-DD` (rejects 2026-02-30). */
export function isDayKey(v: unknown): v is DayKey {
  if (typeof v !== "string" || !DAY_RE.test(v)) return false;
  const d = toUtc(v);
  return !Number.isNaN(d.getTime()) && fromUtc(d) === v;
}

export function addDays(day: DayKey, n: number): DayKey {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(day: DayKey): number {
  return (toUtc(day).getUTCDay() + 6) % 7;
}

export function clampGoal(minutes: unknown): number | null {
  const n = typeof minutes === "string" ? Number.parseInt(minutes, 10) : minutes;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(n)));
}

/** First day of a range ending today; null for all time. */
export function rangeStart(range: StatsRange, today: DayKey): DayKey | null {
  switch (range) {
    case "week": return addDays(today, -6);
    case "month": return addDays(today, -29);
    case "year": return addDays(today, -364);
    case "all": return null;
  }
}

/** Longest run of consecutive qualifying days. `days` must be sorted, oldest first. */
export function longestStreak(days: readonly DayTotal[]): number {
  let best = 0;
  let run = 0;
  let prev: DayKey | null = null;
  for (const d of days) {
    if (d.seconds < STREAK_MIN_SECONDS) continue;
    run = prev !== null && addDays(prev, 1) === d.day ? run + 1 : 1;
    prev = d.day;
    if (run > best) best = run;
  }
  return best;
}

/** The current streak survives until the end of a day not read yet. */
export function computeStreak(days: readonly DayTotal[], today: DayKey): Streak {
  const read = new Set(days.filter((d) => d.seconds >= STREAK_MIN_SECONDS).map((d) => d.day));
  const readToday = read.has(today);
  let current = 0;
  for (let d = readToday ? today : addDays(today, -1); read.has(d); d = addDays(d, -1)) current++;
  return { current, best: longestStreak(days), readToday };
}

export function totalsByDay(rows: readonly BookDay[]): DayTotal[] {
  const map = new Map<DayKey, DayTotal>();
  for (const r of rows) {
    const t = map.get(r.day);
    if (t) { t.seconds += r.seconds; t.pages += r.pages; }
    else map.set(r.day, { day: r.day, seconds: r.seconds, pages: r.pages });
  }
  return [...map.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

export function totalsByBook(rows: readonly BookDay[]): BookTotal[] {
  const map = new Map<string, BookTotal>();
  for (const r of rows) {
    const t = map.get(r.filePath);
    if (!t) {
      map.set(r.filePath, { filePath: r.filePath, title: r.title, seconds: r.seconds, pages: r.pages, days: 1, lastDay: r.day });
      continue;
    }
    t.seconds += r.seconds;
    t.pages += r.pages;
    t.days++;
    if (r.day >= t.lastDay) { t.lastDay = r.day; t.title = r.title || t.title; }
  }
  return [...map.values()].sort((a, b) => b.seconds - a.seconds || a.title.localeCompare(b.title));
}

export function computeYear(year: number, rows: readonly BookDay[], finished: number): YearReview {
  const prefix = `${year}-`;
  const inYear = rows.filter((r) => r.day.startsWith(prefix));
  const days = totalsByDay(inYear);
  const books = totalsByBook(inYear);
  const months = Array<number>(12).fill(0);
  const weekdays = Array<number>(7).fill(0);
  let seconds = 0;
  let pages = 0;
  let bestDay: DayTotal | null = null;
  for (const d of days) {
    seconds += d.seconds;
    pages += d.pages;
    months[Number(d.day.slice(5, 7)) - 1] += d.seconds;
    weekdays[weekdayOf(d.day)] += d.seconds;
    if (d.seconds > (bestDay?.seconds ?? 0)) bestDay = d;
  }
  return {
    year, seconds, pages, finished, bestDay, months, weekdays,
    activeDays: days.filter((d) => d.seconds > 0).length,
    books: books.filter((b) => b.seconds >= STREAK_MIN_SECONDS).length,
    longestStreak: longestStreak(days),
    topBooks: books.filter((b) => b.seconds > 0).slice(0, 5),
  };
}
