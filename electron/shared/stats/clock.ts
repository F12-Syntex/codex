/**
 * Measures active reading time in one reader window. PURE: the caller supplies the clock.
 *
 * Time counts while the window is focused and the reader did something (turned a page, scrolled,
 * moved the pointer) in the last few minutes, or while read-aloud is playing. A book left open on
 * the desk stops counting, and a laptop that slept doesn't add the night.
 */

import type { DayKey } from "./types";

/** A slow page can take minutes without any input. */
export const IDLE_MS = 3 * 60_000;
/** Longest step credited between two ticks: timers stop during sleep. */
const MAX_STEP_MS = 90_000;

export interface ClockState {
  focused: boolean;
  listening: boolean;
}

export class ReadingClock {
  private last: number;
  private lastActivity: number;
  private readonly seen = new Set<string>();
  private readonly pending = new Map<DayKey, { ms: number; pages: number }>();

  constructor(now: number, private readonly dayOf: (ms: number) => DayKey) {
    this.last = now;
    this.lastActivity = now;
  }

  /** The reader did something. Credit the time before it with `tick` first. */
  touch(now: number): void {
    this.lastActivity = now;
  }

  /** A page stayed on screen long enough to be read; each page counts once per window. */
  page(key: string, now: number): void {
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.bucket(now).pages++;
  }

  /** Credit the time since the previous tick, given what was happening during it. */
  tick(now: number, state: ClockState): void {
    const from = this.last;
    this.last = now;
    let until = now;
    if (!state.listening) {
      if (!state.focused) return;
      until = Math.min(now, this.lastActivity + IDLE_MS);
    }
    const ms = until - from;
    if (ms <= 0 || now - from > MAX_STEP_MS) return;
    this.bucket(now).ms += ms;
  }

  /** Whole seconds and pages not taken yet; fractions carry over to the next call. */
  take(): { day: DayKey; seconds: number; pages: number }[] {
    const out: { day: DayKey; seconds: number; pages: number }[] = [];
    for (const [day, b] of this.pending) {
      const seconds = Math.floor(b.ms / 1000);
      if (seconds > 0 || b.pages > 0) out.push({ day, seconds, pages: b.pages });
      this.pending.set(day, { ms: b.ms - seconds * 1000, pages: 0 });
    }
    return out;
  }

  private bucket(now: number) {
    const day = this.dayOf(now);
    let b = this.pending.get(day);
    if (!b) this.pending.set(day, (b = { ms: 0, pages: 0 }));
    return b;
  }
}
