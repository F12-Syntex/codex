"use client";

/** Books lined up to read after the current one ("Add to up next"). Saved as the `upNext` setting. */

import { useSyncExternalStore } from "react";

const KEY = "upNext";
const NONE: readonly string[] = [];
let queue: readonly string[] = NONE;
let started = false;
const listeners = new Set<() => void>();

function put(next: readonly string[], save = true) {
  queue = next;
  if (save) void window.electronAPI?.setSetting(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  void window.electronAPI?.getSetting(KEY).then((raw) => {
    try {
      const list: unknown = JSON.parse(raw || "[]");
      if (Array.isArray(list)) put([...new Set([...list.filter((f): f is string => typeof f === "string"), ...queue])], false);
    } catch { /* unreadable: start empty */ }
  });
}

export const addToQueue = (filePath: string) => {
  if (!queue.includes(filePath)) put([...queue, filePath]);
};
export const removeFromQueue = (filePath: string) => {
  if (queue.includes(filePath)) put(queue.filter((f) => f !== filePath));
};

const subscribe = (l: () => void) => {
  start();
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useQueue = (): readonly string[] => useSyncExternalStore(subscribe, () => queue, () => NONE);
