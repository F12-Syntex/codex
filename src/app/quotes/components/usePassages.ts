"use client";

/** What the Quotes window needs beyond the quotes themselves: highlights, and where each passage is. */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { NoteItem } from "@shared/notes/types";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";

export function usePassages(filePath: string | undefined) {
  const [loaded, setLoaded] = useState<{ scope: string | undefined; items: NoteItem[] } | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    const run = () => {
      book.notes(filePath).then((list) => alive && setLoaded({ scope: filePath, items: list }))
        .catch((err) => console.warn("[quotes] loading highlights failed", err));
    };
    run();
    window.addEventListener("focus", run); // highlights made in the reader meanwhile
    return () => { alive = false; window.removeEventListener("focus", run); };
  }, [filePath, version]);

  const items = useMemo(() => (loaded && loaded.scope === filePath ? loaded.items : []), [loaded, filePath]);
  const highlights = useMemo(() => items.filter((n) => n.kind === "highlight"), [items]);
  const quoteById = useMemo(() => new Map(items.filter((n) => n.kind === "quote").map((n) => [n.ids[0], n])), [items]);

  /** Show the passage in the reader. False when its book or place can't be found any more. */
  const open = useCallback(async (key: string, bookPath: string, known: NoteItem | undefined): Promise<boolean> => {
    try {
      // A quote from before paragraph anchors gets its place when its book is read once.
      const ref = known?.ref ?? (await book.notes(bookPath)).find((n) => n.key === key)?.ref;
      if (!ref) return false;
      await book.content(bookPath); // a moved file fails here, not in an empty reader window
      await book.reveal(bookPath, ref);
      return true;
    } catch {
      return false;
    }
  }, []);

  return { highlights, quoteById, open, refresh };
}
