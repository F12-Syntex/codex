"use client";

/** Description and kinds saved for a book by hand or by looking it up (`bookMeta:<path>`). */

import * as React from "react";
import { emitLibraryChanged, onLibraryChanged } from "./bridge";

export interface BookMeta {
  description?: string;
  genres?: string[];
}

export async function saveBookMeta(filePath: string, meta: BookMeta): Promise<void> {
  await window.electronAPI?.setSetting(`bookMeta:${filePath}`, JSON.stringify(meta));
  emitLibraryChanged();
}

/** null until it is read. */
export function useBookMeta(filePath: string | undefined): BookMeta | null {
  const [state, setState] = React.useState<{ filePath: string; meta: BookMeta } | null>(null);
  React.useEffect(() => {
    if (!filePath) return;
    let live = true;
    const read = () => void window.electronAPI?.getSetting(`bookMeta:${filePath}`).then((raw) => {
      let meta: BookMeta = {};
      try {
        if (raw) meta = JSON.parse(raw) as BookMeta;
      } catch { /* malformed: as if nothing was saved */ }
      if (live) setState({ filePath, meta });
    });
    read();
    const off = onLibraryChanged(read);
    return () => {
      live = false;
      off();
    };
  }, [filePath]);
  return state && state.filePath === filePath ? state.meta : null;
}
