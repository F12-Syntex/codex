"use client";

/**
 * Reading progress of every book, loaded once and then kept fresh by `library:event`. Page turns
 * arrive several times a minute from each reader, so updates are collected and applied at most once
 * a second, and only the changed entries are replaced.
 */

import * as React from "react";
import type { LibraryEvent, LibraryProgress } from "@shared/library/types";
import { hasRpc, rpc } from "@/lib/ai/rpc";
import { onLibraryChanged } from "./bridge";

export type ReadingProgressMap = Record<string, LibraryProgress>;

const FLUSH_MS = 1000;

export function useReadingProgress(onShelved: (e: Extract<LibraryEvent, { type: "shelved" }>) => void): ReadingProgressMap {
  const [progress, setProgress] = React.useState<ReadingProgressMap>({});
  const shelvedRef = React.useRef(onShelved);
  React.useLayoutEffect(() => {
    shelvedRef.current = onShelved;
  });

  React.useEffect(() => {
    if (!hasRpc()) return;
    const pending = new Map<string, LibraryProgress>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastFlush = 0;
    let live = true;

    const flush = () => {
      timer = null;
      lastFlush = Date.now();
      if (pending.size === 0) return;
      const batch = Object.fromEntries(pending);
      pending.clear();
      setProgress((prev) => ({ ...prev, ...batch }));
    };

    const off = window.electronAPI.on("library:event", (e) => {
      if (e.type === "shelved") {
        shelvedRef.current(e);
        return;
      }
      if (e.type !== "progress") return;
      pending.set(e.filePath, e.progress);
      timer ??= setTimeout(flush, Math.max(0, FLUSH_MS - (Date.now() - lastFlush)));
    });
    // A restored backup, a moved file or merged copies change saved places behind the readers' backs.
    const offChanged = onLibraryChanged(() => {
      rpc("library:progress").then((all) => live && setProgress(all)).catch(() => {});
    });
    // Anything saved while this loads is newer and wins.
    rpc("library:progress").then((all) => live && setProgress((prev) => ({ ...all, ...prev }))).catch(() => {});

    return () => {
      live = false;
      off();
      offChanged();
      if (timer) clearTimeout(timer);
    };
  }, []);

  return progress;
}
