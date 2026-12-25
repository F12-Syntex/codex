"use client";

/** Everything saved in one book, or in all of them, and what can be done with one entry. */

import * as React from "react";
import type { NoteItem } from "@shared/notes/types";
import type { HighlightColor } from "@shared/notes/types";
import { useLibrary } from "@/components/shell/library-context";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";
import { classifySavedQuote } from "@/lib/quotes/classify";
import { onReturn } from "@/lib/shell/reader-session";

/** What a saved quote has beyond its text. */
export interface QuoteInfo { kind: string; speaker: string; identified: boolean }

const say = (message: string) => ({ id: "notebook", message });

export function useNotebook(filePath: string | undefined) {
  const { toast, byPath, read } = useLibrary();
  const [loaded, setLoaded] = React.useState<{ scope: string | undefined; items: NoteItem[]; quotes: Map<number, QuoteInfo> } | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [version, setVersion] = React.useState(0);
  const refresh = React.useCallback(() => setVersion((v) => v + 1), []);

  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    const run = () => {
      const api = window.electronAPI!;
      Promise.all([book.notes(filePath), filePath ? api.quotesGet(filePath) : api.quotesGetAll()]).then(([items, quotes]) => {
        if (!alive) return;
        setFailed(false);
        setLoaded({
          scope: filePath,
          items: [...items].sort((a, b) => b.createdAt - a.createdAt),
          quotes: new Map(quotes.map((q) => [q.id, { kind: q.kind, speaker: q.speaker, identified: q.aiEnhanced }])),
        });
      }, () => alive && setFailed(true));
    };
    run();
    const off = onReturn(run);
    return () => { alive = false; off(); };
  }, [filePath, version]);

  const current = loaded && loaded.scope === filePath ? loaded : null;

  /** Show the passage in the reader. */
  const open = async (n: NoteItem) => {
    const item = byPath.get(n.filePath);
    try {
      // An entry from before paragraph anchors gets its place when its book is read once.
      const ref = n.ref ?? (await book.notes(n.filePath)).find((x) => x.key === n.key)?.ref;
      if (!item || !ref) throw new Error("no place");
      await book.outline(n.filePath); // a moved file fails here, not in an empty reader
      read(item, { reveal: ref });
    } catch {
      toast({ ...say("This book or passage can't be found any more"), tone: "danger" });
    }
  };

  const recolor = async (n: NoteItem, color: HighlightColor) => {
    if (n.color === color) return;
    await book.updateAnnotations(n.ids, { color }).catch(() => toast({ ...say("Couldn't change the colour"), tone: "danger" }));
    refresh();
  };

  const removeAnnotation = async (n: NoteItem) => {
    const rows = (await book.annotations(n.filePath)).filter((a) => n.ids.includes(a.id));
    await Promise.all(n.ids.map((id) => book.deleteAnnotation(id)));
    return () => Promise.all(rows.map((a) => book.addAnnotation(a)));
  };

  const removeQuote = async (n: NoteItem) => {
    const api = window.electronAPI!;
    const id = n.ids[0];
    const row = (await api.quotesGet(n.filePath)).find((q) => q.id === id);
    await api.quotesDelete(id);
    // Its mark in the book goes with it.
    await book.deleteAnchor("quote", String(id)).catch(() => undefined);
    return async () => {
      if (!row) return;
      const back = await api.quotesAdd(row.filePath, row.chapterIndex, row.paragraphIndex, row.text, row.chapterTitle, row.bookTitle);
      await api.quotesUpdate(back.id, { speaker: row.speaker, kind: row.kind, note: row.note, aiEnhanced: row.aiEnhanced });
      if (n.ref) await book.setAnchor({ kind: "quote", refId: String(back.id), filePath: row.filePath, chapterId: n.ref.chapterId, paraId: n.ref.paraId, quote: row.text });
    };
  };

  const removeBookmark = async (n: NoteItem) => {
    const api = window.electronAPI!;
    const id = n.ids[0];
    const row = (await api.getBookmarks(n.filePath)).find((b) => b.id === id);
    await api.deleteBookmark(id);
    await book.deleteAnchor("bookmark", String(id)).catch(() => undefined);
    return async () => {
      if (!row) return;
      const back = await api.addBookmark(row.filePath, row.chapterIndex, row.paragraphIndex, row.label);
      if (n.ref) await book.setAnchor({ kind: "bookmark", refId: String(back.id), filePath: row.filePath, chapterId: n.ref.chapterId, paraId: n.ref.paraId });
    };
  };

  const remove = async (n: NoteItem) => {
    const name = n.kind === "quote" ? "Quote" : n.kind === "bookmark" ? "Bookmark" : n.kind === "note" ? "Note" : "Highlight";
    try {
      const undo = await (n.kind === "quote" ? removeQuote(n) : n.kind === "bookmark" ? removeBookmark(n) : removeAnnotation(n));
      refresh();
      toast({
        ...say(`${name} removed`),
        action: { label: "Undo", run: () => void undo().then(refresh, () => toast({ ...say(`Couldn't bring the ${name.toLowerCase()} back`), tone: "danger" })) },
      });
    } catch {
      toast({ ...say(`Couldn't remove the ${name.toLowerCase()}`), tone: "danger" });
    }
  };

  /** Ask the AI who says a quote and what kind it is. */
  const identify = async (n: NoteItem) => {
    const fields = await classifySavedQuote(n.ids[0], { filePath: n.filePath, text: n.text, bookTitle: n.bookTitle, chapterTitle: n.chapterTitle }).catch(() => null);
    if (fields) refresh();
    else toast({ ...say("Couldn't find out who says it"), tone: "danger" });
  };

  return { items: current?.items ?? null, quotes: current?.quotes, failed, open, recolor, remove, identify };
}

export type Notebook = ReturnType<typeof useNotebook>;
