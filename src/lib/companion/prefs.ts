"use client";

/**
 * Small yes/no preferences of the reading companions, stored in the settings table. Every
 * component of a window that reads the same key stays in sync.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";

/** Offer a check-in at the end of a chapter (all books). */
export const CHECK_IN_OFFER = "companion:checkInOffer";
/** The reader closed the "Before book N" offer for this book. */
export const seriesOfferKey = (filePath: string) => `companion:seriesOfferClosed:${filePath}`;

const values = new Map<string, boolean | null>();
const listeners = new Set<() => void>();

function publish(key: string, v: boolean | null) {
  values.set(key, v);
  for (const l of Array.from(listeners)) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** `undefined` until the stored value is known. */
export function useFlag(key: string, fallback: boolean): [boolean | undefined, (v: boolean) => void] {
  const raw = useSyncExternalStore(subscribe, () => values.get(key), () => undefined);
  useEffect(() => {
    if (values.has(key)) return;
    const api = window.electronAPI;
    if (!api) return;
    api.getSetting(key).then(
      (v) => { if (!values.has(key)) publish(key, v === "true" ? true : v === "false" ? false : null); },
      () => publish(key, null),
    );
  }, [key]);
  const set = useCallback((v: boolean) => {
    publish(key, v);
    void window.electronAPI?.setSetting(key, String(v));
  }, [key]);
  return [raw === undefined ? undefined : raw ?? fallback, set];
}
