/**
 * Everything the reader has made for a book (position, notes, quotes, wiki, chats, tags…) is keyed
 * by the book's file path, spread over many tables. This module finds those tables from the
 * schema itself, so tables added later are covered without touching this file.
 *
 * Rules: never overwrite and never delete. When both copies of a book have the same thing, the
 * destination keeps its own and the source row stays where it was.
 */

import type { SqlDb, SqlValue } from "../../db/sql";

export type Row = Record<string, SqlValue>;

export interface TableInfo {
  name: string;
  columns: string[];
  /** Primary key columns in order. */
  pk: string[];
  /** The path column, if rows belong to a book. */
  pathCol: string | null;
  /** The primary key is one INTEGER column (row numbers that mean nothing outside this database). */
  rowIdKey: boolean;
  /** Columns that must be unique besides the primary key (declared UNIQUE, plain columns only). */
  parents: { table: string; from: string[]; to: string[] }[];
}

/** Tables that are not per-reader data: bookkeeping, or search indexes rebuilt from the files. */
const SKIP = new Set(["schema_migrations", "sqlite_sequence", "items", "settings", "excluded_paths", "library_files", "library_not_duplicates", "installer_downloads", "book_text"]);
const INDEX_RE = /^search_|(^|_)fts\d*(_|$)/i;

/** One feature's tables that only make sense together. A book gets all of them or none. */
const WIKI_RE = /^(wiki|knowledge)_/;
export const isWikiTable = (t: string): boolean => WIKI_RE.test(t);

const q = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** Row numbers that point at another table without a declared foreign key. */
const UNDECLARED_PARENTS: Record<string, TableInfo["parents"]> = {
  collection_items: [{ table: "collections", from: ["collection_id"], to: ["id"] }],
};

/** Parents before children, so references can be followed while copying. */
export function dataTables(db: SqlDb): TableInfo[] {
  const names = db
    .all<{ name: string; sql: string | null }>("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .filter((t) => !t.name.startsWith("sqlite_") && !SKIP.has(t.name) && !INDEX_RE.test(t.name) && !/^\s*CREATE\s+VIRTUAL/i.test(t.sql ?? ""))
    .map((t) => t.name);
  const infos = names.map((name): TableInfo => {
    const cols = db.all<{ name: string; type: string; pk: number }>(`PRAGMA table_info(${q(name)})`);
    const pk = cols.filter((c) => Number(c.pk) > 0).sort((a, b) => Number(a.pk) - Number(b.pk));
    const parents = new Map<number, TableInfo["parents"][number]>();
    for (const f of db.all<{ id: number; table: string; from: string; to: string | null }>(`PRAGMA foreign_key_list(${q(name)})`)) {
      const p = parents.get(Number(f.id)) ?? { table: f.table, from: [], to: [] };
      p.from.push(f.from);
      p.to.push(f.to ?? "id");
      parents.set(Number(f.id), p);
    }
    return {
      name,
      columns: cols.map((c) => c.name),
      pk: pk.map((c) => c.name),
      pathCol: cols.find((c) => c.name === "file_path" || c.name === "filePath")?.name ?? null,
      rowIdKey: pk.length === 1 && /^INTEGER$/i.test(pk[0].type),
      parents: [...parents.values(), ...(UNDECLARED_PARENTS[name] ?? [])],
    };
  });
  const byName = new Map(infos.map((t) => [t.name, t]));
  const out: TableInfo[] = [];
  const seen = new Set<string>();
  const visit = (t: TableInfo) => {
    if (seen.has(t.name)) return;
    seen.add(t.name);
    for (const p of t.parents) { const parent = byName.get(p.table); if (parent) visit(parent); }
    // `para_anchors.ref_id` points at quotes and bookmarks without declaring it.
    if (t.name === "para_anchors") for (const n of ["quotes", "bookmarks"]) { const parent = byName.get(n); if (parent) visit(parent); }
    out.push(t);
  };
  infos.forEach(visit);
  return out;
}

export function hasWiki(db: SqlDb, tables: readonly TableInfo[], filePath: string): boolean {
  return tables.some((t) => isWikiTable(t.name) && t.pathCol && db.get(`SELECT 1 AS x FROM ${q(t.name)} WHERE ${q(t.pathCol)} = ? LIMIT 1`, [filePath]));
}

const PROGRESS = "readProgress";

// ── Settings kept per book (`readProgress:<path>`, `bookMeta:<path>`, …) ─────

export function bookSettings(db: SqlDb, filePath: string): { prefix: string; key: string; value: string }[] {
  const suffix = `:${filePath}`;
  return db
    .all<{ key: string; value: string }>("SELECT key, value FROM settings WHERE substr(key, -length(?)) = ?", [suffix, suffix])
    .map((r) => ({ ...r, prefix: r.key.slice(0, -suffix.length) }));
}

function chapterOf(value: string | undefined): number {
  try {
    const p = JSON.parse(value ?? "null") as { chapter?: unknown } | null;
    return typeof p?.chapter === "number" ? p.chapter : -1;
  } catch {
    return -1;
  }
}

// ── Comic pages ─────────────────────────────────────────────────────────────

const COMIC_MARKER = "comicPlaces";

/**
 * Comics from version 1.2 and earlier numbered pages differently. The comic reader converts a
 * book's position and bookmarks once, then sets `comicPlaces:<path>`. Old and new numbers must not
 * be mixed under one marker:
 * - `skip`: both copies have places, numbered differently, so the incoming ones stay where they are;
 * - `marker`: what the destination's marker should be afterwards, or null to leave it alone.
 */
function comicPlaces(src: SqlDb, from: string, dst: SqlDb, to: string): { skip: boolean; marker: { value: string | null } | null } {
  const look = (db: SqlDb, p: string) => {
    const value = (k: string) => db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [`${k}:${p}`])?.value ?? null;
    return { marker: value(COMIC_MARKER), places: value(PROGRESS) !== null || !!db.get("SELECT 1 AS x FROM bookmarks WHERE filePath = ? LIMIT 1", [p]) };
  };
  const a = look(src, from), b = look(dst, to);
  if (!a.places) return { skip: false, marker: null };
  if (!b.places) return { skip: false, marker: { value: a.marker } };
  return { skip: (a.marker === null) !== (b.marker === null), marker: null };
}

function setComicMarker(db: SqlDb, p: string, value: string | null): void {
  db.run("DELETE FROM settings WHERE key = ?", [`${COMIC_MARKER}:${p}`]);
  if (value !== null) db.run("INSERT INTO settings (key, value) VALUES (?, ?)", [`${COMIC_MARKER}:${p}`, value]);
}

// ── Moving a book's data to another path ────────────────────────────────────

/** Where the reader is in a book, by chapter and paragraph number (page number in comics). */
const PLACE_TABLES = new Set(["bookmarks"]);

/** What makes two rows "the same thing" for the reader, for tables with meaningless row numbers. */
const SAME_THING: Record<string, string[]> = {
  bookmarks: ["chapterIndex", "paragraphIndex", "label"],
  quotes: ["chapterIndex", "paragraphIndex", "text"],
  annotations: ["chapter_id", "para_id", "kind", "text", "quote"],
};

/** Rows that can be edited later: what still identifies one when a backup from before the edit is merged. */
const LASTING: Record<string, string[]> = {
  collections: ["kind", "created_at"],
  annotations: ["file_path", "chapter_id", "para_id", "kind", "start_offset", "created_at"],
};

/** Text columns that hold JSON with the book's path inside (citations, selections). */
const PATH_JSON: Record<string, string> = { assistant_threads: "seed", assistant_messages: "data" };

/**
 * Give everything stored under `from` to `to`. Both must be the same book with the same contents
 * (a moved file, or an exact duplicate): positions and paragraph ids are taken over as they are.
 */
export function moveBookData(db: SqlDb, from: string, to: string): void {
  if (from === to) return;
  db.transaction(() => {
    db.exec("PRAGMA defer_foreign_keys = ON");
    const tables = dataTables(db);
    const keepWiki = hasWiki(db, tables, to);
    const comic = comicPlaces(db, from, db, to);
    const threads = tables.some((t) => t.name === "assistant_threads")
      ? db.all<{ id: string }>("SELECT id FROM assistant_threads WHERE file_path = ?", [from]).map((r) => r.id)
      : [];

    for (const t of tables) {
      if (!t.pathCol || (keepWiki && isWikiTable(t.name)) || (comic.skip && PLACE_TABLES.has(t.name))) continue;
      const col = q(t.pathCol), name = q(t.name);
      const same = SAME_THING[t.name]?.filter((c) => t.columns.includes(c));
      const unlessSame = same?.length
        ? ` AND NOT EXISTS (SELECT 1 FROM ${name} AS o WHERE o.${col} = ? AND ${same.map((c) => `o.${q(c)} IS ${name}.${q(c)}`).join(" AND ")})`
        : "";
      db.run(`UPDATE OR IGNORE ${name} SET ${col} = ? WHERE ${col} = ?${unlessSame}`, unlessSame ? [to, from, to] : [to, from]);
    }

    const a = JSON.stringify(from).slice(1, -1), b = JSON.stringify(to).slice(1, -1);
    for (const id of threads) {
      db.run(`UPDATE assistant_threads SET seed = replace(seed, ?, ?) WHERE id = ?`, [a, b, id]);
      db.run(`UPDATE assistant_messages SET data = replace(data, ?, ?) WHERE thread_id = ?`, [a, b, id]);
    }

    const theirs = new Map(bookSettings(db, to).map((s) => [s.prefix, s.value]));
    if (comic.marker) setComicMarker(db, to, comic.marker.value);
    for (const s of bookSettings(db, from)) {
      if (s.prefix === COMIC_MARKER) {
        if (!comic.skip) db.run("DELETE FROM settings WHERE key = ?", [s.key]);
        continue;
      }
      if (comic.skip && s.prefix === PROGRESS) continue;
      const mine = theirs.get(s.prefix);
      if (mine === undefined) {
        db.run("UPDATE settings SET key = ? WHERE key = ?", [`${s.prefix}:${to}`, s.key]);
      } else if (s.prefix === PROGRESS && chapterOf(s.value) > chapterOf(mine)) {
        // Read further in the other copy: carry on from there, and keep the earlier place too.
        db.run("UPDATE settings SET value = ? WHERE key = ?", [s.value, `${PROGRESS}:${to}`]);
        db.run("UPDATE settings SET value = ? WHERE key = ?", [mine, s.key]);
      }
    }
  });
}

/** Point a library item (and all its data) at a new file. */
export function relinkItem(db: SqlDb, from: string, to: string): void {
  db.transaction(() => {
    db.run("UPDATE OR IGNORE items SET filePath = ? WHERE filePath = ?", [to, from]);
    db.run("DELETE FROM excluded_paths WHERE filePath = ?", [to]);
    moveBookData(db, from, to);
  });
}

/** Details that hold for any edition of a book: tags, series and the description. Copied, not moved. */
export function copyDescription(db: SqlDb, from: string, to: string): void {
  db.transaction(() => {
    for (const t of dataTables(db)) {
      if (!["item_tags", "item_series", "item_ai"].includes(t.name) || !t.pathCol) continue;
      const rest = t.columns.filter((c) => c !== t.pathCol).map(q).join(", ");
      db.run(`INSERT OR IGNORE INTO ${q(t.name)} (${q(t.pathCol)}, ${rest}) SELECT ?, ${rest} FROM ${q(t.name)} WHERE ${q(t.pathCol)} = ?`, [to, from]);
    }
    db.run("INSERT OR IGNORE INTO settings (key, value) SELECT ?, value FROM settings WHERE key = ?", [`bookMeta:${to}`, `bookMeta:${from}`]);
  });
}

// ── How much a reader has in a book ─────────────────────────────────────────

const NOTE_TABLES = ["bookmarks", "quotes", "annotations", "assistant_threads", "vocab_items", "assistant_branches"];

export interface BookDataSummary {
  /** Bookmarks, quotes, highlights, comments, chats and saved words. */
  notes: number;
  chapter: number | null;
  totalChapters: number | null;
}

export function summarize(db: SqlDb, filePath: string, tables = dataTables(db)): BookDataSummary {
  let notes = 0;
  for (const t of tables) {
    if (!t.pathCol || !NOTE_TABLES.includes(t.name)) continue;
    notes += Number(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${q(t.name)} WHERE ${q(t.pathCol)} = ?`, [filePath])?.n ?? 0);
  }
  const raw = db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [`${PROGRESS}:${filePath}`])?.value;
  let chapter: number | null = null, totalChapters: number | null = null;
  try {
    const p = JSON.parse(raw ?? "null") as { chapter?: number; totalChapters?: number } | null;
    if (typeof p?.chapter === "number") { chapter = p.chapter; totalChapters = p.totalChapters ?? null; }
  } catch { /* malformed */ }
  return { notes, chapter, totalChapters };
}

// ── Copying between databases (restore) ─────────────────────────────────────

/** Settings that belong to one computer or are secret: never restored, and secrets never backed up. */
export const SECRET_SETTINGS = ["ai:key:v1", "ai:key:google:v1", "openrouterApiKey"];
export const MACHINE_SETTINGS = [...SECRET_SETTINGS, "lastReader", "libraryPath", "autoScan", "watchFolders", "speech:audio:limitMb"];

export interface MergeReport {
  items: number;
  /** Notes, quotes, bookmarks and other rows added. */
  rows: number;
  /** Books whose wiki was left as it is here, because this library already has one for them. */
  keptWikis: number;
}

/**
 * Add everything in `src` that `dst` doesn't have. Rows already here always win. `mapPath` turns a
 * path from the backup into the path of that book on this computer.
 */
export function mergeDatabase(src: SqlDb, dst: SqlDb, mapPath: (p: string) => string): MergeReport {
  const report: MergeReport = { items: 0, rows: 0, keptWikis: 0 };
  dst.transaction(() => {
    dst.exec("PRAGMA defer_foreign_keys = ON");
    const srcTables = dataTables(src);
    const dstTables = new Map(dataTables(dst).map((t) => [t.name, t]));

    // Library items
    const itemCols = dst.all<{ name: string }>("PRAGMA table_info(items)").map((c) => c.name).filter((c) => c !== "id");
    for (const row of src.all<Row>("SELECT * FROM items ORDER BY id")) {
      const filePath = mapPath(String(row.filePath));
      const cols = itemCols.filter((c) => c in row);
      const added = dst.run(
        `INSERT OR IGNORE INTO items (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
        cols.map((c) => (c === "filePath" ? filePath : row[c])),
      ).changes;
      if (added) dst.run("DELETE FROM excluded_paths WHERE filePath = ?", [filePath]);
      report.items += added;
    }

    // One decision per book, taken before anything is copied.
    const wikiHere = new Map<string, boolean>();
    const keepsWiki = (filePath: string): boolean => {
      let v = wikiHere.get(filePath);
      if (v === undefined) {
        v = hasWiki(dst, [...dstTables.values()], filePath);
        wikiHere.set(filePath, v);
        if (v) report.keptWikis++;
      }
      return v;
    };

    // Decided before any place is copied, because copying changes the answer.
    const comics = new Map<string, ReturnType<typeof comicPlaces>>();
    for (const { p } of src.all<{ p: string }>(
      `SELECT filePath AS p FROM bookmarks UNION SELECT substr(key, ${PROGRESS.length + 2}) FROM settings WHERE substr(key, 1, ${PROGRESS.length + 1}) = '${PROGRESS}:'`,
    )) comics.set(p, comicPlaces(src, p, dst, mapPath(p)));

    /** table → old row number → new row number. */
    const ids = new Map<string, Map<number, number>>();
    const renumbered = new Set<string>(); // books whose wiki rows got new numbers

    // The undo history names rows by number, so it goes last, once every number is known.
    const ordered = [...srcTables.filter((t) => !LATE.has(t.name)), ...srcTables.filter((t) => LATE.has(t.name))];
    for (const t of ordered) {
      const into = dstTables.get(t.name);
      if (!into) continue; // from a feature this version doesn't have
      const cols = t.columns.filter((c) => into.columns.includes(c));
      const key = into.rowIdKey ? into.pk[0] : null;
      const natural = cols.filter((c) => c !== key);
      const print = (r: Row) => JSON.stringify((LASTING[t.name] ?? natural).map((c) => (r[c] instanceof Uint8Array ? Buffer.from(r[c] as Uint8Array).toString("base64") : typeof r[c] === "bigint" ? Number(r[c]) : r[c] ?? null)));
      const known = new Map<string, number>();
      if (key) for (const r of dst.all<Row>(`SELECT * FROM ${q(t.name)}`)) known.set(print(r), Number(r[key]));
      const map = new Map<number, number>();
      if (key) ids.set(t.name, map);

      for (const source of src.all<Row>(`SELECT * FROM ${q(t.name)}`)) {
        const row: Row = { ...source };
        const oldPath = t.pathCol && typeof row[t.pathCol] === "string" ? String(row[t.pathCol]) : null;
        const filePath = oldPath === null ? null : mapPath(oldPath);
        if (filePath !== null && t.pathCol) row[t.pathCol] = filePath;
        if (isWikiTable(t.name) && filePath !== null && keepsWiki(filePath)) continue;
        if (oldPath !== null && PLACE_TABLES.has(t.name) && comics.get(oldPath)?.skip) continue;

        for (const p of t.parents) {
          const moved = ids.get(p.table);
          if (moved && p.from.length === 1) row[p.from[0]] = moved.get(Number(row[p.from[0]])) ?? row[p.from[0]];
        }
        if (t.name === "para_anchors") {
          const moved = ids.get(row.kind === "quote" ? "quotes" : "bookmarks")?.get(Number(row.ref_id));
          if (moved === undefined) continue; // its quote or bookmark is gone
          row.ref_id = String(moved);
        }
        if (t.name === "knowledge_runs") row.created_ids = renumberLedger(String(row.created_ids ?? ""), ids);
        if (t.name === "knowledge_edit_log" && filePath !== null && renumbered.has(filePath)) continue;
        const json = PATH_JSON[t.name];
        if (json && typeof row[json] === "string") row[json] = remapJsonPaths(row[json] as string, mapPath);

        if (key) {
          const old = Number(source[key]);
          const same = known.get(print(row));
          if (same !== undefined) { map.set(old, same); continue; }
          const free = !dst.get(`SELECT 1 AS x FROM ${q(t.name)} WHERE ${q(key)} = ?`, [old]);
          const use = free ? [key, ...natural] : natural;
          const r = dst.run(`INSERT OR IGNORE INTO ${q(t.name)} (${use.map(q).join(", ")}) VALUES (${use.map(() => "?").join(", ")})`, use.map((c) => row[c]));
          if (!r.changes) continue;
          const now = free ? old : r.lastInsertRowid;
          map.set(old, now);
          known.set(print(row), now);
          if (!free && filePath !== null && isWikiTable(t.name)) renumbered.add(filePath);
          report.rows++;
        } else {
          report.rows += dst.run(`INSERT OR IGNORE INTO ${q(t.name)} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, cols.map((c) => row[c])).changes;
        }
      }
    }

    // Settings: per-book ones follow their book, the rest only fill gaps.
    const paths = new Set<string>(src.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath));
    for (const p of comics.keys()) paths.add(p);
    for (const t of srcTables) if (t.pathCol) for (const r of src.all<{ p: string | null }>(`SELECT DISTINCT ${q(t.pathCol)} AS p FROM ${q(t.name)}`)) if (r.p) paths.add(r.p);
    for (const s of src.all<{ key: string; value: string }>("SELECT key, value FROM settings")) {
      if (MACHINE_SETTINGS.includes(s.key) || s.key === "comicsMoved:v1") continue;
      if (s.key.startsWith(`${COMIC_MARKER}:`)) continue; // decided per book, above and below
      let at = s.key.indexOf(":");
      while (at >= 0 && !paths.has(s.key.slice(at + 1))) at = s.key.indexOf(":", at + 1);
      const prefix = at < 0 ? "" : s.key.slice(0, at);
      if (prefix === PROGRESS && comics.get(s.key.slice(at + 1))?.skip) continue;
      const key = at < 0 ? s.key : `${s.key.slice(0, at)}:${mapPath(s.key.slice(at + 1))}`;
      dst.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", [key, s.value]);
    }
    for (const [p, c] of comics) if (c.marker) setComicMarker(dst, mapPath(p), c.marker.value);
  });
  return report;
}

const LATE = new Set(["knowledge_runs", "knowledge_edit_log"]);

/** A wiki run's list of the rows it made (see `RunLedger` in `knowledge/ingest.ts`). */
function renumberLedger(raw: string, ids: Map<string, Map<number, number>>): string {
  try {
    const ledger = JSON.parse(raw) as Record<string, unknown>;
    if (!ledger || typeof ledger !== "object" || Array.isArray(ledger)) return raw;
    for (const [field, table] of [["details", "wiki_details"], ["relationships", "wiki_relationships"], ["endedRels", "wiki_relationships"], ["merges", "wiki_merge_log"]]) {
      const list = ledger[field];
      if (Array.isArray(list)) ledger[field] = list.flatMap((n) => { const m = ids.get(table)?.get(Number(n)); return m === undefined ? [] : [m]; });
    }
    return JSON.stringify(ledger);
  } catch {
    return raw;
  }
}

function remapJsonPaths(raw: string, mapPath: (p: string) => string): string {
  try {
    return JSON.stringify(JSON.parse(raw), (k, v) => (k === "filePath" && typeof v === "string" ? mapPath(v) : v));
  } catch {
    return raw;
  }
}
