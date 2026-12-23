"use client";

/**
 * useReadingClock — records active reading time for the Stats page. The rules for what counts live
 * in `@shared/stats/clock`; this hook feeds it focus, input, page and read-aloud changes and
 * sends the result to main every half minute, and whenever the window is hidden, left or closed.
 */

import { useEffect, useRef } from "react";
import { ReadingClock } from "@shared/stats/clock";
import { dayKey } from "@shared/stats/compute";
import { hasRpc } from "@/lib/ai/rpc";
import { statsApi } from "@/lib/stats/bridge";

const TICK_MS = 5_000;
const FLUSH_MS = 30_000;
/** A page flipped past faster than this wasn't read. */
const PAGE_DWELL_MS = 2_000;
const INPUT_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel"] as const;

export interface ReadingClockInput {
  filePath: string;
  title: string;
  /** The book is open and on screen. */
  ready: boolean;
  /** Changes on every page turn. */
  page: string;
  /** Read-aloud is playing: counts even when the window is in the background. */
  listening: boolean;
  /** Any other sign of reading without input, e.g. the speed reader's position. */
  activity: string;
}

export function useReadingClock({ filePath, title, ready, page, listening, activity }: ReadingClockInput): void {
  const clockRef = useRef<ReadingClock | null>(null);
  const tickRef = useRef<() => void>(() => {});
  const listeningRef = useRef(listening);

  useEffect(() => {
    if (!ready || !filePath || !hasRpc()) return;
    const clock = new ReadingClock(Date.now(), (ms) => dayKey(new Date(ms)));
    clockRef.current = clock;

    let focused = document.hasFocus();
    const tick = () => clock.tick(Date.now(), { focused, listening: listeningRef.current });
    const flush = () => {
      tick();
      const entries = clock.take();
      if (entries.length) statsApi.log(entries.map((e) => ({ ...e, filePath, title }))).catch(() => {});
    };
    tickRef.current = tick;

    // Tick before a state change so the time up to now is judged by the old state.
    const onFocus = () => { tick(); focused = true; clock.touch(Date.now()); };
    const onBlur = () => { flush(); focused = false; };
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    const onInput = () => clock.touch(Date.now());

    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    for (const e of INPUT_EVENTS) window.addEventListener(e, onInput, { passive: true, capture: true });
    const tickId = setInterval(tick, TICK_MS);
    const flushId = setInterval(flush, FLUSH_MS);

    return () => {
      flush();
      clearInterval(tickId);
      clearInterval(flushId);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const e of INPUT_EVENTS) window.removeEventListener(e, onInput, { capture: true });
      clockRef.current = null;
      tickRef.current = () => {};
    };
  }, [ready, filePath, title]);

  useEffect(() => {
    tickRef.current();
    listeningRef.current = listening;
    clockRef.current?.touch(Date.now());
  }, [listening]);

  useEffect(() => {
    clockRef.current?.touch(Date.now());
  }, [activity]);

  useEffect(() => {
    if (!ready) return;
    clockRef.current?.touch(Date.now());
    const id = setTimeout(() => clockRef.current?.page(page, Date.now()), PAGE_DWELL_MS);
    return () => clearTimeout(id);
  }, [page, ready]);
}
