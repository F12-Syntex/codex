"use client";

/**
 * The app's theme: one store, read with `useTheme()` and changed with `setTheme()` from anywhere.
 *
 * The attributes sit on `<html>` so portals (menus, dialogs, tooltips) inherit them. The saved
 * theme is cached in localStorage and applied before the first paint, so a light library never
 * flashes dark. While a book is on screen the reader lends its paper: `usePaper("light")`.
 */

import { useLayoutEffect, useSyncExternalStore } from "react";
import { DEFAULT_THEME, readTheme, type AppearanceMode, type ThemeConfig } from "@/lib/theme";

const CACHE_KEY = "codex:theme";
const SAVE_MS = 400;

let theme: ThemeConfig = DEFAULT_THEME;
let paper: AppearanceMode | null = null;
let started = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** Ink that reads on a custom accent. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#16120a" : "#ffffff";
}

function apply(): void {
  const root = document.documentElement;
  const appearance = paper ?? theme.appearance;
  root.dataset.accent = theme.accent;
  root.dataset.appearance = appearance;
  root.style.colorScheme = appearance;
  if (theme.cursorStyle === "default") delete root.dataset.cursor;
  else root.dataset.cursor = theme.cursorStyle;
  if (theme.accent === "custom") {
    root.style.setProperty("--accent-brand", theme.customAccentColor);
    root.style.setProperty("--accent-brand-fg", inkOn(theme.customAccentColor));
  } else {
    root.style.removeProperty("--accent-brand");
    root.style.removeProperty("--accent-brand-fg");
  }
}

function put(next: ThemeConfig): void {
  theme = next;
  apply();
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch { /* storage unavailable */ }
  listeners.forEach((l) => l());
}

/** Called once by the app's root, in a layout effect. */
export function startTheme(): void {
  if (started) return;
  started = true;
  try {
    theme = readTheme(localStorage.getItem(CACHE_KEY));
  } catch { /* storage unavailable */ }
  put(theme);
  void window.electronAPI?.getSetting("theme").then((raw) => {
    // A choice made in the meantime wins.
    if (!saveTimer) put(readTheme(raw));
  }).catch(() => { /* keep the cached theme */ });
}

export function setTheme(patch: Partial<ThemeConfig>): void {
  put({ ...theme, ...patch });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void window.electronAPI?.setSetting("theme", JSON.stringify(theme));
  }, SAVE_MS);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useTheme = (): ThemeConfig => useSyncExternalStore(subscribe, () => theme, () => DEFAULT_THEME);

/** The library's Light or Dark, whatever paper a book is on. */
export const useAppAppearance = (): AppearanceMode => useTheme().appearance;

/** While `mode` is set, the whole window takes the light or dark of the reading paper. */
export function usePaper(mode: AppearanceMode | null): void {
  useLayoutEffect(() => {
    paper = mode;
    apply();
    return () => {
      paper = null;
      apply();
    };
  }, [mode]);
}
