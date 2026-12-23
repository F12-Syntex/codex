/**
 * Bulk edits of selected library items (author, series, genres, shelf, section) with an exact undo.
 * One edit is one transaction; the rows it touched are kept in memory until the app closes.
 */

import { randomUUID } from "crypto";
import type { SqlDb, SqlValue } from "../db/sql";
import type { BulkEditRequest, BulkEditResult, BulkEditedItem } from "../shared/library/types";
import { defaultView, viewInSection } from "../shared/library/shelves";
import { finishDate, undoKeepingFinishDate } from "./finish-date";
import type { LibraryReading } from "./reading";
import type { LibraryStore } from "./store";

interface ItemRow {
  id: number;
  filePath: string;
  author: string;
  section: string;
  view: string;
}

type Row = Record<string, SqlValue>;

interface Snapshot {
  before: ItemRow[];
  after: ItemRow[];
  /** Finish dates by path, before and after the edit. */
  finished: { before: Map<string, number | null>; after: Map<string, number | null> };
  /** Rows of the side tables this edit wrote to, before and after it. */
  tables: { table: SideTable; rows: Row[]; after: Row[] }[];
}

type SideTable = "item_series" | "item_series_dismissed" | "item_tags" | "item_reading";
const KEYS: Record<SideTable, readonly string[]> = {
  item_series: ["file_path"],
  item_series_dismissed: ["file_path", "series_key"],
  item_tags: ["file_path", "kind", "tag"],
  item_reading: ["file_path"],
};
const MAX_UNDO = 20;

const SECTIONS = ["books", "comic"];
const VIEWS = ["bookshelf", "series", "read-later", "reading", "finished", "completed", "dropped"];

const cleanList = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 60)).filter(Boolean))] : [];

export class LibraryBulk {
  private readonly undoable = new Map<string, Snapshot>();

  constructor(
    private readonly db: SqlDb,
    private readonly store: LibraryStore,
    private readonly reading: LibraryReading,
    private readonly newId: () => string = randomUUID,
  ) {}

  private items(ids: readonly number[]): ItemRow[] {
    const out: ItemRow[] = [];
    for (const id of new Set(ids)) {
      const r = Number.isInteger(id) ? this.db.get<ItemRow>("SELECT id, filePath, author, section, view FROM items WHERE id = ?", [id]) : undefined;
      if (r) out.push(r);
    }
    return out;
  }

  private finishDates(items: readonly ItemRow[]): Map<string, number | null> {
    return new Map(items.map((i) => [i.filePath, finishDate(this.db, i.filePath)]));
  }

  private rows(table: SideTable, before: readonly ItemRow[]): Row[] {
    return before.flatMap((i) => this.db.all<Row>(`SELECT * FROM ${table} WHERE file_path = ?`, [i.filePath]));
  }

  apply(req: BulkEditRequest): BulkEditResult {
    const before = this.items(req.ids);
    const author = req.author?.replace(/\s+/g, " ").trim().slice(0, 200);
    const add = cleanList(req.addGenres);
    const remove = cleanList(req.removeGenres);
    if (req.section && !SECTIONS.includes(req.section)) throw new Error("library: unknown section");
    if (req.view && !VIEWS.includes(req.view)) throw new Error("library: unknown shelf");
    const moves = !!(req.section || req.view);

    const snapshot: Snapshot = { before, after: [], finished: { before: this.finishDates(before), after: new Map() }, tables: [] };
    this.db.transaction(() => {
      const touched: SideTable[] = [
        ...(req.series ? (["item_series", "item_series_dismissed"] as const) : []),
        ...(add.length || remove.length ? (["item_tags"] as const) : []),
        ...(moves ? (["item_reading"] as const) : []),
      ];
      snapshot.tables = touched.map((table) => ({ table, rows: this.rows(table, before), after: [] }));

      if (author) for (const i of before) this.db.run("UPDATE items SET author = ? WHERE id = ?", [author, i.id]);

      if (req.series) {
        const { name, numbers } = req.series;
        this.store.applySeries(before.map((i) => ({ filePath: i.filePath, name: name?.trim() || null, number: numbers?.[i.id] ?? null })));
      }

      for (const i of before) {
        if (add.length) this.store.decide(i.filePath, add.map((tag) => ({ tag, kind: "genre" })), "accept");
        if (remove.length) this.store.decide(i.filePath, remove.map((tag) => ({ tag, kind: "genre" })), "dismiss");
      }

      if (moves) {
        for (const i of before) {
          const section = req.section ?? i.section;
          // A shelf of the other section ("finished" for a comic) means its own equivalent.
          const view = req.view ? viewInSection(req.view, section) : section === i.section ? i.view : viewInSection(i.view, section) || defaultView(section);
          if (section === i.section && view === i.view) continue;
          this.reading.manualMove(i.id, view);
          this.db.run("UPDATE items SET section = ?, view = ? WHERE id = ?", [section, view, i.id]);
        }
      }
      snapshot.after = this.items(before.map((i) => i.id));
      snapshot.finished.after = this.finishDates(before);
      for (const t of snapshot.tables) t.after = this.rows(t.table, before);
    });

    const undoId = this.newId();
    this.undoable.set(undoId, snapshot);
    if (this.undoable.size > MAX_UNDO) this.undoable.delete(this.undoable.keys().next().value!);
    return { undoId, items: snapshot.after.map(toEdited) };
  }

  /** Puts back what the edit changed. Fields and rows changed again since then are left as they are. */
  undo(undoId: string): BulkEditedItem[] {
    const s = this.undoable.get(undoId);
    if (!s) return [];
    this.undoable.delete(undoId);
    const after = new Map(s.after.map((i) => [i.id, i]));
    this.db.transaction(() => {
      for (const now of this.items(s.before.map((i) => i.id))) {
        const was = s.before.find((i) => i.id === now.id)!;
        const did = after.get(now.id);
        if (did && now.author === did.author) this.db.run("UPDATE items SET author = ? WHERE id = ?", [was.author, now.id]);
        if (did && now.section === did.section && now.view === did.view) {
          undoKeepingFinishDate(this.db, now.filePath, s.finished.before.get(now.filePath) ?? null, s.finished.after.get(now.filePath) ?? null, () =>
            this.db.run("UPDATE items SET section = ?, view = ? WHERE id = ?", [was.section, was.view, now.id]));
        }
      }
      for (const { table, rows, after: wrote } of s.tables) {
        const current = this.rows(table, s.before);
        if (table === "item_reading") {
          // Only the flags belong to the edit; the last read time may be newer and stays.
          for (const i of s.before) {
            const [was, did, now] = [rows, wrote, current].map((l) => l.find((r) => r.file_path === i.filePath));
            if (!did || !now || FLAGS.some((f) => now[f] !== did[f])) continue;
            this.db.run("UPDATE item_reading SET hold_open = ?, hold_finish = ?, reached_end = ? WHERE file_path = ?",
              [was?.hold_open ?? 0, was?.hold_finish ?? 0, was?.reached_end ?? 0, i.filePath]);
          }
          continue;
        }
        const keys = KEYS[table];
        const [was, did, now] = [rows, wrote, current].map((l) => new Map(l.map((r) => [rowKey(r, keys), r])));
        for (const k of new Set([...was.keys(), ...did.keys()])) {
          const r = was.get(k);
          if (sameRow(r, did.get(k)) || !sameRow(now.get(k), did.get(k))) continue;
          const old = r ?? did.get(k)!;
          this.db.run(`DELETE FROM ${table} WHERE ${keys.map((c) => `${c} = ?`).join(" AND ")}`, keys.map((c) => old[c]));
          if (!r) continue;
          const cols = Object.keys(r);
          this.db.run(`INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, cols.map((c) => r[c]));
        }
      }
    });
    for (const i of s.before) if (s.tables.some((t) => t.table === "item_reading")) this.reading.refresh(i.filePath);
    return this.items(s.before.map((i) => i.id)).map(toEdited);
  }
}

const FLAGS = ["hold_open", "hold_finish", "reached_end"] as const;
/** Tags compare without case, like their column. */
const rowKey = (r: Row, keys: readonly string[]) => JSON.stringify(keys.map((c) => (c === "tag" ? String(r[c]).toLowerCase() : r[c])));
const sameRow = (a: Row | undefined, b: Row | undefined) => (a && b ? Object.keys(a).every((c) => a[c] === b[c]) : a === b);

const toEdited = (i: ItemRow): BulkEditedItem => ({
  id: i.id, author: i.author, section: i.section === "comic" ? "comic" : "books", view: i.view,
});
