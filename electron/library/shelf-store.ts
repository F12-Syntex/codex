/**
 * Ratings, finish dates and collections (library migration v2). `SqlDb` only, so it runs on
 * better-sqlite3 in main and sql.js in tests.
 *
 * Finish dates are written by the `item_shelf_finished` trigger whenever `items.view` changes to
 * Finished, whoever moves the book; this store only reads and edits them.
 */

import type { SqlDb } from "../db/sql";
import {
  normalizeRating, normalizeRules,
  type Collection, type CollectionInput, type ShelfInfo, type ShelfOverview, type ShelfPatch,
} from "../shared/library/collections";

interface ShelfRow { file_path: string; rating: number | null; finished_at: number | null }
interface CollectionRow { id: number; name: string; kind: string; match: string; rules: string }

function toShelf(r: ShelfRow): ShelfInfo {
  return {
    ...(r.rating != null ? { rating: Number(r.rating) } : {}),
    ...(r.finished_at != null ? { finishedAt: Number(r.finished_at) } : {}),
  };
}

function parseRules(json: string): Collection["rules"] {
  try {
    return normalizeRules(JSON.parse(json));
  } catch {
    return [];
  }
}

export class ShelfStore {
  constructor(private readonly db: SqlDb, private readonly now: () => number = Date.now) {}

  // ── Ratings and finish dates ──────────────────────────────────────────────

  overview(): ShelfOverview {
    const out: ShelfOverview = {};
    for (const r of this.db.all<ShelfRow>("SELECT file_path, rating, finished_at FROM item_shelf")) out[r.file_path] = toShelf(r);
    try {
      for (const r of this.db.all<{ filePath: string; at: number | null }>(
        "SELECT filePath, CAST(strftime('%s', MAX(timestamp)) AS INTEGER) * 1000 AS at FROM reading_activity GROUP BY filePath",
      )) {
        if (r.at != null) (out[r.filePath] ??= {}).lastReadAt = Number(r.at);
      }
    } catch { /* no reading_activity table (tests) */ }
    return out;
  }

  get(filePath: string): ShelfInfo {
    const r = this.db.get<ShelfRow>("SELECT file_path, rating, finished_at FROM item_shelf WHERE file_path = ?", [filePath]);
    return r ? toShelf(r) : {};
  }

  set(filePath: string, patch: ShelfPatch): ShelfInfo {
    const current = this.get(filePath);
    const rating = patch.rating === undefined ? current.rating ?? null : normalizeRating(patch.rating);
    const finishedAt = patch.finishedAt === undefined
      ? current.finishedAt ?? null
      : typeof patch.finishedAt === "number" && Number.isFinite(patch.finishedAt) ? Math.round(patch.finishedAt) : null;
    this.db.run(
      `INSERT INTO item_shelf (file_path, rating, finished_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (file_path) DO UPDATE SET rating = excluded.rating, finished_at = excluded.finished_at, updated_at = excluded.updated_at`,
      [filePath, rating, finishedAt, this.now()],
    );
    return this.get(filePath);
  }

  // ── Collections ───────────────────────────────────────────────────────────

  collections(): Collection[] {
    const members = new Map<number, string[]>();
    for (const m of this.db.all<{ collection_id: number; file_path: string }>(
      "SELECT collection_id, file_path FROM collection_items ORDER BY added_at, rowid",
    )) {
      const id = Number(m.collection_id);
      const list = members.get(id);
      if (list) list.push(m.file_path);
      else members.set(id, [m.file_path]);
    }
    return this.db
      .all<CollectionRow>("SELECT id, name, kind, match, rules FROM collections ORDER BY name COLLATE NOCASE, id")
      .map((r) => {
        const id = Number(r.id);
        const smart = r.kind === "smart";
        return {
          id,
          name: r.name,
          kind: smart ? "smart" : "manual",
          match: r.match === "any" ? "any" : "all",
          rules: smart ? parseRules(r.rules) : [],
          filePaths: smart ? [] : members.get(id) ?? [],
        };
      });
  }

  collection(id: number): Collection {
    const c = this.collections().find((x) => x.id === id);
    if (!c) throw new Error("This collection no longer exists.");
    return c;
  }

  save(input: CollectionInput): Collection {
    const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (!name) throw new Error("Give the collection a name.");
    const kind = input.kind === "smart" ? "smart" : "manual";
    const rules = kind === "smart" ? normalizeRules(input.rules) : [];
    if (kind === "smart" && rules.length === 0) throw new Error("Add at least one complete rule.");
    const match = input.match === "any" ? "any" : "all";
    const now = this.now();
    if (input.id === undefined) {
      return this.db.transaction(() => {
        this.db.run(
          "INSERT INTO collections (name, kind, match, rules, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          [name, kind, match, JSON.stringify(rules), now, now],
        );
        const row = this.db.get<{ id: number }>("SELECT MAX(id) AS id FROM collections");
        return this.collection(Number(row!.id));
      });
    }
    // The kind is fixed once created: switching would silently drop members or rules.
    const existing = this.collection(input.id);
    if (existing.kind !== kind) throw new Error("A collection can't change between hand-picked and smart.");
    this.db.run("UPDATE collections SET name = ?, match = ?, rules = ?, updated_at = ? WHERE id = ?", [
      name, match, JSON.stringify(rules), now, input.id,
    ]);
    return this.collection(input.id);
  }

  remove(id: number): void {
    this.db.transaction(() => {
      this.db.run("DELETE FROM collection_items WHERE collection_id = ?", [id]);
      this.db.run("DELETE FROM collections WHERE id = ?", [id]);
    });
  }

  setMembers(id: number, filePaths: readonly string[], member: boolean): Collection {
    if (this.collection(id).kind !== "manual") throw new Error("Books join a smart collection through its rules.");
    const now = this.now();
    this.db.transaction(() => {
      for (const fp of filePaths) {
        if (!fp) continue;
        if (member) {
          this.db.run("INSERT OR IGNORE INTO collection_items (collection_id, file_path, added_at) VALUES (?, ?, ?)", [id, fp, now]);
        } else {
          this.db.run("DELETE FROM collection_items WHERE collection_id = ? AND file_path = ?", [id, fp]);
        }
      }
    });
    return this.collection(id);
  }
}
