"use client";

/**
 * The open book. The reader lives in the main window, over the library: leaving it while it reads
 * aloud only parks it, so the voice goes on and the player bar keeps working. Leaving it in silence
 * closes the book.
 */

import { useSyncExternalStore } from "react";

export interface OpenBook {
  id: number;
  title: string;
  author: string;
  filePath: string;
  cover: string;
  format: string;
}

export type ReaderMode = "text" | "listen" | "formatting";
export interface RevealTarget { chapterId: string; paraId: string; mark?: string }

export interface ReaderSession {
  book: OpenBook;
  /** Changes when the book is opened anew, so the reader starts fresh. */
  key: number;
  /** On screen, or parked behind the library while it reads aloud. */
  shown: boolean;
  /** How it was opened; the reader reads these once per `ask`. */
  mode: ReaderMode;
  autoplay: boolean;
  reveal: RevealTarget | null;
  ask: number;
}

let session: ReaderSession | null = null;
let counter = 0;
const listeners = new Set<() => void>();
const set = (next: ReaderSession | null) => {
  session = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Show a book. The one already open comes back as it was. */
export function openBook(book: OpenBook, opts: { mode?: ReaderMode; autoplay?: boolean; reveal?: RevealTarget | null } = {}): void {
  const { mode = "text", autoplay = false, reveal = null } = opts;
  const again = session?.book.filePath === book.filePath;
  set({
    book: again ? { ...book, cover: book.cover || session!.book.cover } : book,
    key: again ? session!.key : ++counter,
    shown: true,
    mode,
    autoplay,
    reveal,
    ask: ++counter,
  });
  if (!again) void window.electronAPI?.readerAttach?.(book);
}

/** Bring a parked book back on screen, as it was. */
export function showReader(): void {
  if (session && !session.shown) set({ ...session, shown: true });
}

/** Back to the library. `keep` (it is reading aloud) parks the book instead of closing it. */
export function leaveReader(keep: boolean): void {
  if (!session) return;
  if (keep) set({ ...session, shown: false });
  else closeBook();
}

export function closeBook(): void {
  if (!session) return;
  set(null);
  void window.electronAPI?.readerDetach?.();
}

export const currentSession = () => session;
export const useReaderSession = (): ReaderSession | null => useSyncExternalStore(subscribe, currentSession, () => null);

/** Leaves the reader time to save its last changes before a page reads them. */
const SETTLE_MS = 250;

/**
 * Runs `listener` when someone comes back to a page: from the reader, or from another app. Pages
 * stay mounted under the reader, so they use this to pick up what reading changed.
 */
export function onReturn(listener: () => void): () => void {
  let shown = readerShown();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = subscribe(() => {
    const left = shown && !readerShown();
    shown = readerShown();
    if (!left) return;
    clearTimeout(timer);
    timer = setTimeout(listener, SETTLE_MS);
  });
  window.addEventListener("focus", listener);
  return () => {
    off();
    clearTimeout(timer);
    window.removeEventListener("focus", listener);
  };
}

/** True while the book is behind the library: its window-level shortcuts must stand down. */
export const readerParked = () => session !== null && !session.shown;
/** True while the book is on screen: the library's shortcuts must stand down. */
export const readerShown = () => session?.shown === true;
