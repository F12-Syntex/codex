"use client";

/**
 * What the player bar shows and drives. The open reader publishes its state and controls here; with
 * no book open the bar offers the last one read.
 */

import { useSyncExternalStore } from "react";

export interface PlayerState {
  filePath: string;
  title: string;
  author: string;
  cover: string;
  chapterTitle: string;
  chapterIndex: number;
  status: "idle" | "loading" | "playing" | "paused";
  /** Seconds the chapter takes at the current speed (an estimate). How far in: `usePlayerElapsed`. */
  total: number;
  rate: number;
  mode: "text" | "listen" | "formatting";
  helpOpen: boolean;
  /** Nothing to read aloud here (a contents page). */
  silent?: boolean;
}

export interface PlayerControls {
  play: () => void;
  pause: () => void;
  /** Previous / next chapter. */
  prev: (() => void) | null;
  next: (() => void) | null;
  /** 0 to 1 of the chapter. */
  seek: (fraction: number) => void;
  setRate: (rate: number) => void;
  setMode: (mode: PlayerState["mode"]) => void;
  toggleHelp: () => void;
}

/** Minutes, or until the chapter ends. */
export type Sleep = number | "chapter";

interface Snapshot {
  state: PlayerState | null;
  controls: PlayerControls | null;
  sleep: { choice: Sleep; until: number | null } | null;
}

const EMPTY: Snapshot = { state: null, controls: null, sleep: null };
let snap: Snapshot = EMPTY;
let sleepTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const set = (patch: Partial<Snapshot>) => {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
};

/** Called by the reader whenever something the bar shows changes. */
export function publishPlayer(state: PlayerState, controls: PlayerControls): void {
  const before = snap.state;
  set({ state, controls });
  // "End of chapter": the next chapter has begun, so stop here.
  if (snap.sleep?.choice === "chapter" && before && before.filePath === state.filePath && before.chapterIndex !== state.chapterIndex) {
    controls.pause();
    setSleep(null);
  }
}

/** The book was closed. */
export function clearPlayer(): void {
  setSleep(null);
  set({ state: null, controls: null });
}

export function setSleep(choice: Sleep | null): void {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  if (choice === null) {
    if (snap.sleep) set({ sleep: null });
    return;
  }
  const ms = choice === "chapter" ? null : choice * 60_000;
  if (ms !== null) {
    sleepTimer = setTimeout(() => {
      snap.controls?.pause();
      setSleep(null);
    }, ms);
  }
  set({ sleep: { choice, until: ms === null ? null : Date.now() + ms } });
}

export const isListening = () => snap.state?.status === "playing" || snap.state?.status === "loading";

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Seconds into the chapter. Apart from the rest, as it moves on all the time while a voice reads. */
let elapsed = 0;
const watchers = new Set<() => void>();
export function publishElapsed(seconds: number): void {
  // A quarter of a second is less than a pixel on the scrubber.
  const next = Math.round(seconds * 4) / 4;
  if (next === elapsed) return;
  elapsed = next;
  watchers.forEach((l) => l());
}
const watch = (l: () => void) => {
  watchers.add(l);
  return () => void watchers.delete(l);
};
export const usePlayerElapsed = (): number => useSyncExternalStore(watch, () => elapsed, () => 0);

export const usePlayer = (): Snapshot => useSyncExternalStore(subscribe, () => snap, () => EMPTY);
