/**
 * Which window shows which book. The reader lives in the main window, so in the app there is at most
 * one entry; the map also serves tests and any future second window.
 *
 * `revealInReader` serves `book:reveal` (QA-P1-4): it focuses the reader showing the book and
 * sends it a `{type:"reveal"}` event, or opens a reader at the cited paragraph when none is open.
 *
 * Used for: owner-window job cancellation (keep Background bulk jobs alive while another window
 * of the same book is open), `book:reveal` (focus the reader for a file), and live frontier
 * lookups from secondary windows. Structural types only, so it is testable without Electron.
 */

import type { AIEvent } from "../shared/ai/types";
import type { ParaRef } from "../shared/pipeline/types";

/** Subset of `BrowserWindow` this module needs. */
export interface ReaderWindowLike {
  isDestroyed(): boolean;
  webContents: { id: number; send?(channel: string, ...args: unknown[]): void };
  once(event: "closed", listener: () => void): unknown;
  focus?(): void;
  isMinimized?(): boolean;
  restore?(): void;
}

/** Opens a reader window for `filePath` that lands on `reveal` once the book has loaded. */
export type ReaderOpener = (filePath: string, reveal: ParaRef) => void;
let readerOpener: ReaderOpener | null = null;

/** main.ts provides its `reader:open` path here (tests inject a spy). */
export function configureReaderOpener(opener: ReaderOpener | null): void {
  readerOpener = opener;
}

interface Entry {
  win: ReaderWindowLike;
  filePath: string;
  webContentsId: number;
}

const byWebContents = new Map<number, Entry>();
const lastClosedListeners = new Set<(filePath: string) => void>();

/**
 * Called when the LAST reader window of a book closes (e.g. the orchestrator stops that book's
 * bulk runs and queued chapter work: matrix #11). Returns an unsubscriber.
 */
export function onBookLastWindowClosed(listener: (filePath: string) => void): () => void {
  lastClosedListeners.add(listener);
  return () => {
    lastClosedListeners.delete(listener);
  };
}

function bookClosed(filePath: string, webContentsId: number): void {
  if (isBookOpen(filePath, webContentsId)) return;
  for (const l of Array.from(lastClosedListeners)) {
    try {
      l(filePath);
    } catch (err) {
      console.warn("[book] last-window listener failed", err);
    }
  }
}

/** Windows whose `closed` event is already watched (one window can show several books in turn). */
const watched = new WeakSet<object>();

/**
 * `win` now shows `filePath`. A book it showed before counts as closed. Forgotten automatically
 * when the window closes.
 */
export function trackReaderWindow<W extends ReaderWindowLike>(win: W, filePath: string): void {
  if (win.isDestroyed()) return;
  // Capture the id now: `webContents` is not accessible after the window is destroyed.
  const webContentsId = win.webContents.id;
  const before = byWebContents.get(webContentsId);
  byWebContents.set(webContentsId, { win, filePath, webContentsId });
  if (before && before.win === win && before.filePath !== filePath) bookClosed(before.filePath, webContentsId);
  if (watched.has(win)) return;
  watched.add(win);
  win.once("closed", () => {
    const e = byWebContents.get(webContentsId);
    if (!e || e.win !== win) return;
    byWebContents.delete(webContentsId);
    bookClosed(e.filePath, webContentsId);
  });
}

/** The window went back to the library. */
export function untrackReaderWindow(webContentsId: number): void {
  const e = byWebContents.get(webContentsId);
  if (!e) return;
  byWebContents.delete(webContentsId);
  bookClosed(e.filePath, webContentsId);
}

/** Live reader windows, optionally only those showing `filePath`. */
export function getReaderWindows(filePath?: string): ReaderWindowLike[] {
  const out: ReaderWindowLike[] = [];
  for (const e of byWebContents.values()) {
    if (e.win.isDestroyed()) continue;
    if (filePath === undefined || e.filePath === filePath) out.push(e.win);
  }
  return out;
}

/** The book shown by the reader whose webContents id is `webContentsId`, if it is a reader. */
export function getReaderFilePath(webContentsId: number): string | undefined {
  const e = byWebContents.get(webContentsId);
  return e && !e.win.isDestroyed() ? e.filePath : undefined;
}

/**
 * Show `ref` in a reader of `filePath`: focus the most recently opened one and send it a reveal
 * event (to that window only), or open a reader at `ref` when none is open.
 */
export function revealInReader(filePath: string, ref: ParaRef): "focused" | "opened" | "unavailable" {
  const wins = getReaderWindows(filePath);
  const win = wins[wins.length - 1];
  if (win) {
    try {
      if (win.isMinimized?.()) win.restore?.();
      win.focus?.();
    } catch { /* focus is best effort */ }
    const e: AIEvent = { type: "reveal", filePath, ref: { filePath, chapterId: ref.chapterId, paraId: ref.paraId, ...(ref.mark ? { mark: ref.mark } : {}) } };
    win.webContents.send?.("ai:event", e);
    return "focused";
  }
  if (!readerOpener) return "unavailable";
  readerOpener(filePath, { filePath, chapterId: ref.chapterId, paraId: ref.paraId, ...(ref.mark ? { mark: ref.mark } : {}) });
  return "opened";
}

/** True if any live reader window shows `filePath`, ignoring `exceptWebContentsId`. */
export function isBookOpen(filePath: string, exceptWebContentsId?: number): boolean {
  for (const e of byWebContents.values()) {
    if (e.webContentsId === exceptWebContentsId || e.win.isDestroyed()) continue;
    if (e.filePath === filePath) return true;
  }
  return false;
}

/** Test helper. */
export function _resetReaderWindowsForTests(): void {
  byWebContents.clear();
  lastClosedListeners.clear();
  readerOpener = null;
}
