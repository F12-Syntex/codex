/**
 * Reading status and live progress. Watches books being opened, their saved positions and their
 * endings, moves them between shelves by the rules in `shared/library/reading-status.ts`, and tells
 * every window through `library:event`. `SqlDb` only; the item table is the legacy `items`.
 */

import { randomUUID } from "crypto";
import type { SqlDb } from "../db/sql";
import type { LibraryEvent, LibraryProgress, ShelfMove } from "../shared/library/types";
import {
  AUTO_STATUS_KEY, flagsAfterManualMove, NO_FLAGS, rearms, shelfOnEnd, shelfOnOpen, type ReadingFlags,
} from "../shared/library/reading-status";
import { isFinishedView } from "../shared/library/shelves";
import { finishDate, undoKeepingFinishDate } from "./finish-date";
import { parseProgress, type LibraryStore } from "./store";

interface ItemRow {
  id: number;
  title: string;
  filePath: string;
  section: string;
  view: string;
}

interface FlagRow {
  hold_open: number;
  hold_finish: number;
  reached_end: number;
}

interface UndoEntry {
  itemId: number;
  from: string;
  to: string;
  flags: ReadingFlags;
  /** Finish date before and after the move. */
  finished: { before: number | null; after: number | null };
}

const MAX_UNDO = 50;

export interface LibraryReadingDeps {
  store: LibraryStore;
  emit?: (e: LibraryEvent) => void;
  now?: () => number;
  newId?: () => string;
}

export class LibraryReading {
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly undoable = new Map<string, UndoEntry>();

  constructor(private readonly db: SqlDb, private readonly deps: LibraryReadingDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  enabled(): boolean {
    return this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [AUTO_STATUS_KEY])?.value !== "false";
  }

  flags(filePath: string): ReadingFlags {
    const r = this.db.get<FlagRow>("SELECT hold_open, hold_finish, reached_end FROM item_reading WHERE file_path = ?", [filePath]);
    return r ? { holdOpen: !!r.hold_open, holdFinish: !!r.hold_finish, reachedEnd: !!r.reached_end } : NO_FLAGS;
  }

  setFlags(filePath: string, f: ReadingFlags): void {
    this.db.run(
      `INSERT INTO item_reading (file_path, hold_open, hold_finish, reached_end) VALUES (?, ?, ?, ?)
       ON CONFLICT (file_path) DO UPDATE SET hold_open = excluded.hold_open, hold_finish = excluded.hold_finish, reached_end = excluded.reached_end`,
      [filePath, f.holdOpen ? 1 : 0, f.holdFinish ? 1 : 0, f.reachedEnd ? 1 : 0],
    );
  }

  private byPath(filePath: string): ItemRow | undefined {
    return this.db.get<ItemRow>("SELECT id, title, filePath, section, view FROM items WHERE filePath = ?", [filePath]);
  }

  private byId(id: number): ItemRow | undefined {
    return this.db.get<ItemRow>("SELECT id, title, filePath, section, view FROM items WHERE id = ?", [id]);
  }

  private shelve(item: ItemRow, to: string, reason: "opened" | "finished", before: ReadingFlags): void {
    const dateBefore = finishDate(this.db, item.filePath);
    this.db.run("UPDATE items SET view = ? WHERE id = ?", [to, item.id]);
    const undoId = this.newId();
    this.undoable.set(undoId, { itemId: item.id, from: item.view, to, flags: before, finished: { before: dateBefore, after: finishDate(this.db, item.filePath) } });
    if (this.undoable.size > MAX_UNDO) this.undoable.delete(this.undoable.keys().next().value!);
    this.deps.emit?.({
      type: "shelved", reason, undoId, title: item.title,
      move: { id: item.id, filePath: item.filePath, section: item.section === "comic" ? "comic" : "books", view: to },
    });
  }

  /** The user opened a book from the library. */
  opened(filePath: string): void {
    const item = this.byPath(filePath);
    if (!item) return;
    const flags = this.flags(filePath);
    const to = shelfOnOpen(item.view, flags, this.enabled());
    if (to) this.shelve(item, to, "opened", flags);
  }

  /** The reader stored `raw` as the book's position (`readProgress:<filePath>`). */
  progressSaved(filePath: string, raw: string): void {
    const place = parseProgress(raw);
    if (!place) return;
    const now = this.now();
    this.db.run(
      `INSERT INTO item_reading (file_path, last_read_at) VALUES (?, ?)
       ON CONFLICT (file_path) DO UPDATE SET last_read_at = excluded.last_read_at
         ${rearms(place) ? ", hold_finish = 0" : ""}`,
      [filePath, now],
    );
    this.emitProgress(filePath, { ...place, lastReadAt: now, ...(this.flags(filePath).reachedEnd ? { finished: true } : {}) });
  }

  /** The end of the last chapter was read (not jumped to). */
  reachedEnd(filePath: string): void {
    const flags = this.flags(filePath);
    if (flags.holdFinish) return;
    if (!flags.reachedEnd) {
      this.setFlags(filePath, { ...flags, reachedEnd: true });
      this.refresh(filePath);
    }
    const item = this.byPath(filePath);
    const to = item && shelfOnEnd(item.section, item.view, flags, this.enabled());
    if (item && to) this.shelve(item, to, "finished", flags);
  }

  /** Re-sends the stored progress of a book, e.g. when its reader window closes. */
  refresh(filePath: string): void {
    const p = this.deps.store.progressOf(filePath);
    if (p) this.emitProgress(filePath, p);
  }

  private emitProgress(filePath: string, progress: LibraryProgress): void {
    this.deps.emit?.({ type: "progress", filePath, progress });
  }

  /** The user is moving item `id` to `to`. Call before the row changes. */
  manualMove(id: number, to: string): void {
    const item = this.byId(id);
    if (!item) return;
    const flags = this.flags(item.filePath);
    const next = flagsAfterManualMove(item.view, to, flags);
    if (next === flags) return;
    this.setFlags(item.filePath, next);
    if (next.reachedEnd !== flags.reachedEnd) this.refresh(item.filePath);
  }

  /** Reverts an automatic move, unless the book has been moved again since. */
  undo(undoId: string): ShelfMove | null {
    const u = this.undoable.get(undoId);
    if (!u) return null;
    this.undoable.delete(undoId);
    const item = this.byId(u.itemId);
    if (!item || item.view !== u.to) return null;
    this.db.transaction(() => {
      undoKeepingFinishDate(this.db, item.filePath, u.finished.before, u.finished.after, () =>
        this.db.run("UPDATE items SET view = ? WHERE id = ?", [u.from, u.itemId]));
      // Undo is a manual decision: the same automatic move must not come straight back.
      this.setFlags(item.filePath, isFinishedView(u.to)
        ? { ...u.flags, holdFinish: true, reachedEnd: false }
        : { ...u.flags, holdOpen: true });
    });
    this.refresh(item.filePath);
    return { id: item.id, filePath: item.filePath, section: item.section === "comic" ? "comic" : "books", view: u.from };
  }
}
