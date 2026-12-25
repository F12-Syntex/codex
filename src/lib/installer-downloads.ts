"use client";

/**
 * Novels being downloaded, for the whole app. The main process does the work and adds each finished
 * book to the library; this only shows how it is going.
 */

import { useEffect, useSyncExternalStore } from "react";

interface Downloads {
  rows: InstallerDownloadRow[];
  live: ReadonlyMap<number, InstallerDownloadProgress>;
}

const EMPTY: Downloads = { rows: [], live: new Map() };
let state = EMPTY;
let started = false;
const listeners = new Set<() => void>();

function put(patch: Partial<Downloads>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export async function reloadDownloads(): Promise<void> {
  const rows = await window.electronAPI?.installerGetDownloads();
  if (rows) put({ rows });
}

function start() {
  const api = window.electronAPI;
  if (started || !api) return;
  started = true;
  void reloadDownloads();
  api.onInstallerProgress((p) => {
    put({ live: new Map(state.live).set(p.id, p) });
    if (p.status === "completed" || p.status === "failed" || p.status === "cancelled") {
      void reloadDownloads();
    } else {
      put({ rows: state.rows.map((d) => (d.id === p.id ? { ...d, status: p.status, current_chapter: p.current } : d)) });
    }
  });
}

/** Does something to the downloads, then shows how they are now. */
export async function changeDownloads(act: (api: ElectronAPI) => Promise<unknown>): Promise<void> {
  if (window.electronAPI) await act(window.electronAPI);
  await reloadDownloads();
}

export function useDownloads(): Downloads {
  useEffect(start, []);
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => EMPTY);
}
