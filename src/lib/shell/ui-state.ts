"use client";

/** Small choices about the window that outlive a restart: side panel open, sidebar open. */

import { useSyncExternalStore } from "react";

type Flag = "panel" | "sidebar";
const DEFAULTS: Record<Flag, boolean> = { panel: true, sidebar: true };
const key = (f: Flag) => `codex:shell:${f}`;
const values = new Map<Flag, boolean>();
const listeners = new Set<() => void>();

function read(f: Flag): boolean {
  const known = values.get(f);
  if (known !== undefined) return known;
  let v = DEFAULTS[f];
  try {
    const raw = localStorage.getItem(key(f));
    if (raw !== null) v = raw === "1";
  } catch { /* storage unavailable */ }
  values.set(f, v);
  return v;
}

export function setShellFlag(f: Flag, on: boolean): void {
  values.set(f, on);
  try {
    localStorage.setItem(key(f), on ? "1" : "0");
  } catch { /* storage unavailable */ }
  listeners.forEach((l) => l());
}
export const toggleShellFlag = (f: Flag) => setShellFlag(f, !read(f));

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useShellFlag = (f: Flag): boolean => useSyncExternalStore(subscribe, () => read(f), () => DEFAULTS[f]);
