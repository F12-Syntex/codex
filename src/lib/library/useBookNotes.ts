"use client";

import * as React from "react";
import type { NoteItem } from "@shared/notes/types";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";
import { useReaderSession } from "@/lib/shell/reader-session";

/** Passages marked in a book, in reading order; null while they load. Read again after a visit to the reader. */
export function useBookNotes(filePath: string): NoteItem[] | null {
  const reading = useReaderSession()?.shown;
  const [notes, setNotes] = React.useState<NoteItem[] | null>(null);
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    void book.notes(filePath).then((n) => alive && setNotes(n.filter((x) => x.text)), () => alive && setNotes([]));
    return () => { alive = false; };
  }, [filePath, reading]);
  return notes;
}
