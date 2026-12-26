"use client";

/** What is saved about a book by hand or by looking it up (`bookMeta:<path>`). */

import * as React from "react";
import type { BookWebInfo } from "@shared/library/types";
import { emitLibraryChanged, onLibraryChanged } from "./bridge";

export interface BookMeta {
  description?: string;
  genres?: string[];
  /** What the web says, kept apart from the reader's own rating and notes. */
  web?: BookWebInfo;
}

export async function readBookMeta(filePath: string): Promise<BookMeta> {
  const raw = await window.electronAPI?.getSetting(`bookMeta:${filePath}`);
  try {
    if (raw) return JSON.parse(raw) as BookMeta;
  } catch { /* malformed: as if nothing was saved */ }
  return {};
}

/** Changes only the given fields; an empty description removes it. */
export async function mergeBookMeta(filePath: string, patch: BookMeta): Promise<void> {
  const next = { ...(await readBookMeta(filePath)), ...patch };
  if (!next.description) delete next.description;
  await window.electronAPI?.setSetting(`bookMeta:${filePath}`, JSON.stringify(next));
  emitLibraryChanged();
}

/** A cover found online as a data URL, or null when the link isn't a picture. */
export async function fetchCover(url: string): Promise<string | null> {
  const data = await window.electronAPI?.installerProxyImage(url).catch(() => null);
  return data && /^data:image\//i.test(data) ? data : null;
}

/** null until it is read. */
export function useBookMeta(filePath: string | undefined): BookMeta | null {
  const [state, setState] = React.useState<{ filePath: string; meta: BookMeta } | null>(null);
  React.useEffect(() => {
    if (!filePath) return;
    let live = true;
    const read = () => void readBookMeta(filePath).then((meta) => { if (live) setState({ filePath, meta }); });
    read();
    const off = onLibraryChanged(read);
    return () => {
      live = false;
      off();
    };
  }, [filePath]);
  return state && state.filePath === filePath ? state.meta : null;
}
