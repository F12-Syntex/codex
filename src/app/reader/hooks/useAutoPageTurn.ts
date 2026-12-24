"use client";

/**
 * useAutoPageTurn — hands-free reading: turns the page once the words on it have had time to be
 * read at the chosen speed. Off when the reader opens.
 *
 * Paused   the reader paused it: the page keeps the time it already had.
 * Waiting  something is in the way (a panel, a text selection, a field being typed in, a dialog,
 *          a hidden window): the page gets its full time again afterwards.
 * It stops by itself at the end of the book and where the story can't go on (`finished`).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { autoTurnMs } from "@shared/reading-pace";
import { readerParked } from "@/lib/shell/reader-session";

export type AutoTurnStatus = "off" | "running" | "paused" | "waiting";

export interface AutoPageTurn {
  status: AutoTurnStatus;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  togglePause: () => void;
  /** Attach to an SVG circle with `pathLength={1}`: it fills as the page's time runs. */
  attachRing: (el: SVGCircleElement | null) => void;
}

interface UseAutoPageTurnOptions {
  /** Identifies the page on screen; null while there is nothing to time. */
  pageKey: string | null;
  words: number;
  wpm: number;
  /** A panel or popover is open. */
  blocked: boolean;
  /** There is no page to turn to. */
  finished: boolean;
  onTurn: () => void;
}

function interrupted(): boolean {
  if (document.hidden || readerParked()) return true;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) return true;
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return true;
  return document.querySelector('[aria-modal="true"]') !== null;
}

export function useAutoPageTurn({ pageKey, words, wpm, blocked, finished, onTurn }: UseAutoPageTurnOptions): AutoPageTurn {
  const [on, setOn] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ring, setRing] = useState<SVGCircleElement | null>(null);

  const start = useCallback(() => { setPaused(false); setOn(true); }, []);
  const stop = useCallback(() => { setOn(false); setPaused(false); }, []);
  const toggle = useCallback(() => { setPaused(false); setOn((v) => !v); }, []);
  const togglePause = useCallback(() => setPaused((v) => !v), []);

  // Off for good, not until the next page back: state adjusted while rendering, not an effect.
  if (on && finished) stop();

  useEffect(() => {
    if (!on) return;
    const check = () => setBusy(interrupted());
    check();
    const id = setInterval(check, 300);
    document.addEventListener("selectionchange", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("selectionchange", check);
    };
  }, [on]);

  const waiting = blocked || busy;
  const running = on && !paused && !waiting && !finished && pageKey !== null;
  const onTurnRef = useRef(onTurn);
  useEffect(() => { onTurnRef.current = onTurn; });

  /** Share of the page's time already used, for the page it belongs to. */
  const progress = useRef<{ key: string | null; used: number }>({ key: null, used: 0 });
  const total = autoTurnMs(words, wpm);
  useEffect(() => {
    const p = progress.current;
    if (p.key !== pageKey || !on || waiting) progress.current = { key: pageKey, used: 0 };
    const { used } = progress.current;
    const left = total * (1 - used);
    const anim = ring?.animate([{ strokeDashoffset: 1 - used }, { strokeDashoffset: 0 }], { duration: left, fill: "both" });
    if (!running) {
      anim?.pause();
      return () => anim?.cancel();
    }
    const began = performance.now();
    const timer = setTimeout(() => {
      if (interrupted()) setBusy(true);
      else onTurnRef.current();
    }, left);
    return () => {
      clearTimeout(timer);
      anim?.cancel();
      progress.current.used = Math.min(1, used + (performance.now() - began) / total);
    };
  }, [running, on, waiting, pageKey, total, ring]);

  const status: AutoTurnStatus = !on ? "off" : paused ? "paused" : waiting ? "waiting" : "running";
  return { status, start, stop, toggle, togglePause, attachRing: setRing };
}
