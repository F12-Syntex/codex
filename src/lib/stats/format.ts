import type { DayKey } from "@shared/stats/types";

/** "<1 min", "42 min", "3 h", "3 h 12 min". */
export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0 min";
  const min = Math.floor(seconds / 60);
  if (min < 1) return "<1 min";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  const hours = h.toLocaleString("en-US");
  return m ? `${hours} h ${m} min` : `${hours} h`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Day keys are calendar dates, so they are formatted in UTC to avoid shifting. */
export function formatDay(day: DayKey, options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Monday first, like `YearReview.weekdays`. */
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAYS_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Where the largest value is. */
export const peakOf = (values: number[]) => values.indexOf(Math.max(...values));
