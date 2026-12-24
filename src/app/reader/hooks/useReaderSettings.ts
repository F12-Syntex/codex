"use client";

/**
 * Reading settings: one store for the open book, a parked book and the Settings page, so a change
 * made in one place shows in all of them at once. Saved under `SETTINGS_KEY` in localStorage (read
 * back at start) and in the app's own settings.
 */

import { useSyncExternalStore } from "react";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../lib/constants";
import type { ReaderSettings } from "../lib/types";

function load(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const stored = JSON.parse(raw) as Partial<ReaderSettings>;
    // Settings saved before "Match app" existed: a paper other than the old default (dark) was a
    // deliberate choice, so it stays; the default starts following the library.
    const paperFollowsApp = stored.paperFollowsApp ?? (stored.readingTheme ?? "dark") === "dark";
    return { ...DEFAULT_SETTINGS, ...stored, paperFollowsApp };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Null until first read in the browser. */
let current: ReaderSettings | null = null;
const listeners = new Set<() => void>();
const snapshot = () => (current ??= load());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function updateSettings(patch: Partial<ReaderSettings>): void {
  current = { ...snapshot(), ...patch };
  const json = JSON.stringify(current);
  try {
    localStorage.setItem(SETTINGS_KEY, json);
    void window.electronAPI?.setSetting(SETTINGS_KEY, json);
  } catch { /* storage unavailable: the change lasts until the app closes */ }
  listeners.forEach((l) => l());
}

export function updateSetting<K extends keyof ReaderSettings>(key: K, value: ReaderSettings[K]): void {
  updateSettings({ [key]: value } as Partial<ReaderSettings>);
}

export function useReaderSettings() {
  const settings = useSyncExternalStore(subscribe, snapshot, () => DEFAULT_SETTINGS);
  // False while prerendering, when only the defaults are known.
  const isLoaded = useSyncExternalStore(subscribe, () => true, () => false);
  return { settings, updateSetting, updateSettings, isLoaded };
}
