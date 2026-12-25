/**
 * The paragraph index and single-book search, always clamped to the frontier. Library-wide search
 * (`electron/search/library.ts`) reads the same tables; see `electron/search/schema.ts` for them.
 *
 * Production (better-sqlite3) matches with FTS5. Tests on sql.js (no FTS5) scan with LIKE behind
 * the same interface. A book is indexed lazily from `BookContentReader.getBook`, or ahead of time by
 * the library indexer, and re-indexed when its parser version or chapter hashes change.
 */

import fs from "fs";
import type { SqlDb } from "../db/sql";
import { fold, phraseRegex, snippetOf } from "../search/query";
import { ensureSearchTables } from "../search/schema";
import { hashOf } from "../shared/ai/hash";
import type { Frontier, SearchHit } from "../shared/knowledge/types";
import { PARSER_VERSION } from "../shared/pipeline/ids";
import type { ParaId } from "../shared/pipeline/types";
import { tableExists } from "./store";

export interface BookSourceChapter {
  index: number;
  id?: string;
  title?: string;
  sourceHash: string;
  paras: { id: ParaId; kind: string; text: string }[];
}

/** What indexing needs from WS-C's `BookContentReader`. */
export interface BookSource {
  getBook(filePath: string): Promise<{ parserVersion: number; chapters: BookSourceChapter[] }>;
}

export type SearchBackend = "fts5" | "like";

const backends = new WeakMap<SqlDb, SearchBackend>();

export function searchBackend(db: SqlDb): SearchBackend {
  let b = backends.get(db);
  if (!b) {
    ensureSearchTables(db);
    b = tableExists(db, "search_fts") ? "fts5" : "like";
    backends.set(db, b);
  }
  return b;
}

// ── Ids ─────────────────────────────────────────────────────────────────────

/** Paragraph ids of book `b` are [b × ID_SPAN, (b + 1) × ID_SPAN). */
export const ID_SPAN = 2 ** 24;

/** Inclusive id range; empty when `hi < lo`. */
export interface IdRange {
  lo: number;
  hi: number;
}

export interface IndexedBook {
  id: number;
  source_key: string;
  file_sig: string | null;
}

export function indexedBook(db: SqlDb, filePath: string): IndexedBook | undefined {
  ensureSearchTables(db);
  return db.get<IndexedBook>("SELECT id, source_key, file_sig FROM search_books WHERE file_path = ? AND ready = 1", [filePath]);
}

export function isIndexed(db: SqlDb, filePath: string): boolean {
  return !!indexedBook(db, filePath);
}

interface ChapterSpan {
  first_id: number;
  paras: number;
}

function chapterSpan(db: SqlDb, bookId: number, chapterIndex: number): ChapterSpan | undefined {
  return db.get<ChapterSpan>("SELECT first_id, paras FROM search_chapters WHERE book_id = ? AND chapter_index = ?", [bookId, chapterIndex]);
}

function paraRowId(db: SqlDb, span: ChapterSpan, paraId: ParaId): number | null {
  const r = db.get<{ id: number }>("SELECT id FROM search_paras WHERE id >= ? AND id < ? AND para_id = ?", [span.first_id, span.first_id + span.paras, paraId]);
  return r ? Number(r.id) : null;
}

/** Paragraphs of a contents page at the front. They only repeat chapter titles, so searches start after them. */
function contentsLength(db: SqlDb, bookId: number): number {
  const first = db.get<{ title: string; paras: number }>("SELECT title, paras FROM search_chapters WHERE book_id = ? AND chapter_index = 0", [bookId]);
  return first && /^\s*(table\s+of\s+)?contents\s*$/i.test(first.title) ? Number(first.paras) : 0;
}

/**
 * The part of an indexed book inside the frontier: chapters ≤ frontier, plus the next chapter up to
 * the frontier paragraph. An unknown paragraph hides that chapter (fail closed).
 */
export function visibleRange(db: SqlDb, bookId: number, f: Frontier): IdRange {
  const start = bookId * ID_SPAN;
  const lo = start + contentsLength(db, bookId);
  if (f.mode === "off") return { lo, hi: start + ID_SPAN - 1 };
  if (f.paraId) {
    const next = chapterSpan(db, bookId, f.chapterIndex + 1);
    const at = next && paraRowId(db, next, f.paraId);
    if (at != null) return { lo, hi: at };
  }
  const last = db.get<{ hi: number | null }>(
    "SELECT MAX(first_id + paras) - 1 AS hi FROM search_chapters WHERE book_id = ? AND chapter_index <= ?",
    [bookId, f.chapterIndex],
  );
  return { lo, hi: last?.hi != null ? Number(last.hi) : lo - 1 };
}

// ── Indexing ────────────────────────────────────────────────────────────────

/** Changes when the file or the paragraph splitting does. Null when the file can't be read. */
export function fileSignature(filePath: string): string | null {
  try {
    const s = fs.statSync(filePath);
    return signatureOf(s);
  } catch {
    return null;
  }
}

export function signatureOf(s: { mtimeMs: number; size: number }): string {
  return `${Math.round(s.mtimeMs)}-${s.size}-${PARSER_VERSION}`;
}

/** Rows written per transaction: a few milliseconds, so the main process stays responsive. */
const WRITE_CHUNK = 150;
const nextTick = () => new Promise<void>((r) => setImmediate(r));

const building = new WeakMap<SqlDb, Map<string, Promise<boolean>>>();
const activeIds = new WeakMap<SqlDb, Set<number>>();

function perDb<T>(map: WeakMap<SqlDb, T>, db: SqlDb, make: () => T): T {
  let v = map.get(db);
  if (!v) map.set(db, (v = make()));
  return v;
}

/**
 * Build (or rebuild) the index for a book when missing or stale. Concurrent calls share one build.
 * Returns true if it (re)built. An unchanged file is recognised without parsing it.
 */
export function ensureIndexed(
  db: SqlDb,
  filePath: string,
  source: BookSource,
  opts: { yieldEvery?: () => Promise<void>; /** `signatureOf` the file, when already known. */ signature?: string } = {},
): Promise<boolean> {
  ensureSearchTables(db);
  const running = perDb(building, db, () => new Map<string, Promise<boolean>>());
  const current = running.get(filePath);
  if (current) return current;
  const p = build(db, filePath, source, opts.signature ?? fileSignature(filePath), opts.yieldEvery ?? nextTick).finally(() => running.delete(filePath));
  running.set(filePath, p);
  return p;
}

async function build(db: SqlDb, filePath: string, source: BookSource, sig: string | null, pause: () => Promise<void>): Promise<boolean> {
  const old = indexedBook(db, filePath);
  if (old && sig && old.file_sig === sig) return false;

  const book = await source.getBook(filePath);
  const key = hashOf(book.parserVersion, book.chapters.map((c) => c.sourceHash));
  if (old?.source_key === key) {
    db.run("UPDATE search_books SET file_sig = ? WHERE id = ?", [sig, old.id]);
    return false;
  }

  const fts = searchBackend(db) === "fts5";
  const bookId = db.run("INSERT INTO search_books (file_path, source_key, file_sig, ready, indexed_at) VALUES (?, ?, ?, 0, ?)", [filePath, key, sig, Date.now()]).lastInsertRowid;
  const active = perDb(activeIds, db, () => new Set<number>());
  active.add(bookId);
  try {
    let id = bookId * ID_SPAN;
    let batch: [number, string, string][] = [];
    const flush = async () => {
      const rows = batch;
      batch = [];
      db.transaction(() => {
        for (const [rowid, paraId, text] of rows) {
          db.run("INSERT INTO search_paras (id, para_id, text) VALUES (?, ?, ?)", [rowid, paraId, text]);
          if (fts && text) db.run("INSERT INTO search_fts (rowid, text) VALUES (?, ?)", [rowid, text]);
        }
      });
      await pause();
    };
    for (const ch of book.chapters) {
      db.run(
        "INSERT INTO search_chapters (book_id, chapter_index, chapter_id, title, first_id, paras) VALUES (?, ?, ?, ?, ?, ?)",
        [bookId, ch.index, ch.id ?? "", ch.title?.trim() ?? "", id, ch.paras.length],
      );
      for (const para of ch.paras) {
        batch.push([id++, para.id, para.kind === "image" ? "" : para.text?.trim() ?? ""]);
        if (batch.length >= WRITE_CHUNK) await flush();
      }
    }
    if (batch.length) await flush();
    db.transaction(() => {
      db.run("UPDATE search_books SET ready = 0 WHERE file_path = ? AND ready = 1", [filePath]);
      db.run("UPDATE search_books SET ready = 1 WHERE id = ?", [bookId]);
      db.run("DELETE FROM search_skipped WHERE file_path = ?", [filePath]);
    });
  } finally {
    active.delete(bookId);
  }
  await purgeStale(db, pause);
  return true;
}

/** Deletes up to `limit` paragraphs of a book from the index; returns how many were left to do. */
function purgeSome(db: SqlDb, bookId: number, limit: number): number {
  const fts = searchBackend(db) === "fts5";
  return db.transaction(() => {
    const rows = db.all<{ id: number; text: string }>(
      "SELECT id, text FROM search_paras WHERE id >= ? AND id < ? ORDER BY id LIMIT ?",
      [bookId * ID_SPAN, (bookId + 1) * ID_SPAN, limit],
    );
    for (const r of rows) {
      // External content: FTS5 needs the original text to remove its entries.
      if (fts && r.text) db.run("INSERT INTO search_fts (search_fts, rowid, text) VALUES ('delete', ?, ?)", [r.id, r.text]);
      db.run("DELETE FROM search_paras WHERE id = ?", [r.id]);
    }
    if (rows.length < limit) {
      db.run("DELETE FROM search_chapters WHERE book_id = ?", [bookId]);
      db.run("DELETE FROM search_books WHERE id = ?", [bookId]);
    }
    return rows.length;
  });
}

const purging = new WeakSet<SqlDb>();

/** Removes replaced, dropped and half-built (interrupted) books in small steps. */
export async function purgeStale(db: SqlDb, pause: () => Promise<void> = nextTick): Promise<void> {
  ensureSearchTables(db);
  if (purging.has(db)) return;
  purging.add(db);
  try {
    const active = perDb(activeIds, db, () => new Set<number>());
    for (;;) {
      const next = db.all<{ id: number }>("SELECT id FROM search_books WHERE ready = 0").find((r) => !active.has(Number(r.id)));
      if (!next) return;
      while (purgeSome(db, Number(next.id), WRITE_CHUNK) === WRITE_CHUNK) await pause();
      await pause();
    }
  } finally {
    purging.delete(db);
  }
}

/** Hides a book from search at once; `purgeStale` frees the space. */
export function dropIndex(db: SqlDb, filePath: string): void {
  ensureSearchTables(db);
  db.run("UPDATE search_books SET ready = 0 WHERE file_path = ? AND ready = 1", [filePath]);
  db.run("DELETE FROM search_skipped WHERE file_path = ?", [filePath]);
}

// ── Reading ─────────────────────────────────────────────────────────────────

/** Ordinal of a paragraph in its chapter's index, or null if not indexed. */
export function paraOrd(db: SqlDb, filePath: string, chapterIndex: number, paraId: ParaId): number | null {
  const book = indexedBook(db, filePath);
  const span = book && chapterSpan(db, book.id, chapterIndex);
  const id = span && paraRowId(db, span, paraId);
  return id == null ? null : id - span!.first_id;
}

/** Paragraph texts from the index, clamped to the frontier (assistant `read_passage`, recap). */
export function readIndexedParas(
  db: SqlDb,
  filePath: string,
  chapterIndex: number,
  fromOrd: number,
  toOrd: number,
  frontier: Frontier,
): { paraId: ParaId; ord: number; text: string }[] {
  const book = indexedBook(db, filePath);
  const span = book && chapterSpan(db, book.id, chapterIndex);
  if (!book || !span) return [];
  const lo = span.first_id + Math.max(0, fromOrd);
  const hi = Math.min(span.first_id + Math.min(span.paras - 1, toOrd), visibleRange(db, book.id, frontier).hi);
  return db
    .all<{ id: number; para_id: string; text: string }>("SELECT id, para_id, text FROM search_paras WHERE id BETWEEN ? AND ? AND text != '' ORDER BY id", [lo, hi])
    .map((r) => ({ paraId: r.para_id, ord: Number(r.id) - span.first_id, text: r.text }));
}

// ── Single-book search ──────────────────────────────────────────────────────

export function tokenize(query: string): string[] {
  const seen = new Set<string>();
  for (const t of query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (t.length >= 2 || /\p{N}/u.test(t)) seen.add(t);
    if (seen.size >= 8) break;
  }
  return [...seen];
}

export const escLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Ids of paragraphs in `range` containing the token sequence, in reading order. */
function matchingIds(db: SqlDb, tokens: string[], range: IdRange): number[] {
  const rows = searchBackend(db) === "fts5"
    ? db.all<{ id: number }>("SELECT rowid AS id FROM search_fts WHERE search_fts MATCH ? AND rowid BETWEEN ? AND ?", [`"${tokens.join(" ")}"`, range.lo, range.hi])
    : db.all<{ id: number }>("SELECT id FROM search_paras WHERE id BETWEEN ? AND ? AND text LIKE ? ESCAPE '\\'", [range.lo, range.hi, `%${escLike(tokens.join(" "))}%`]);
  return rows.map((r) => Number(r.id));
}

/** How many of the best candidates have their text read for the final order. */
const RERANK = 200;

/**
 * Ranked hits for any of the words, clamped to the frontier. Searches whatever is indexed (see
 * `ensureIndexed`).
 *
 * Word rarity is measured inside this book. FTS5's bm25() would measure it over the whole library,
 * walking every "the" in every book on each call, and callers are synchronous on the main process.
 */
export function searchBook(db: SqlDb, filePath: string, query: string, frontier: Frontier, limit = 20): SearchHit[] {
  const tokens = tokenize(query);
  const book = tokens.length > 0 ? indexedBook(db, filePath) : undefined;
  if (!book) return [];
  const lim = Math.max(1, Math.min(200, Math.floor(limit)));
  const range = visibleRange(db, book.id, frontier);
  const size = range.hi - range.lo + 1;
  if (size <= 0) return [];
  const paras = frontier.mode === "off"
    ? Number(db.get<{ n: number }>("SELECT SUM(paras) AS n FROM search_chapters WHERE book_id = ?", [book.id])?.n ?? 1)
    : size;

  const scores = new Map<number, number>();
  const weights = new Map<string, number>();
  const add = (term: string[], boost: number) => {
    const ids = matchingIds(db, term, range);
    const idf = Math.log(1 + (paras + 0.5) / (ids.length + 0.5)) * boost;
    for (const id of ids) scores.set(id, (scores.get(id) ?? 0) + idf);
    if (term.length === 1) weights.set(term[0], idf);
  };
  for (const t of tokens) add([t], 1);
  if (tokens.length > 1) add(tokens, tokens.length); // the exact phrase ranks first

  const top = [...scores].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, Math.max(RERANK, lim));
  if (top.length === 0) return [];
  const base = new Map(top);
  const rows = db.all<{ id: number; para_id: string; text: string; chapter_index: number }>(
    `SELECT p.id, p.para_id, p.text,
       (SELECT chapter_index FROM search_chapters c WHERE c.book_id = ? AND c.first_id <= p.id AND c.paras > 0 ORDER BY c.chapter_index DESC LIMIT 1) AS chapter_index
     FROM search_paras p WHERE p.id IN (${top.map(() => "?").join(",")})`,
    [book.id, ...base.keys()],
  );
  const phrases = (tokens.length > 1 ? [tokens] : []).concat(tokens.map((t) => [t])).map((t) => ({ tokens: t.map(fold), prefix: false }));
  const re = phraseRegex(phrases, searchBackend(db) === "like");
  return rows
    .map((r) => {
      const words = fold(r.text).match(/[\p{L}\p{N}]+/gu) ?? [];
      let score = base.get(Number(r.id))!;
      // Repeats add a little; long paragraphs count slightly less (BM25-ish).
      for (const [t, w] of weights) {
        const n = words.reduce((k, x) => k + (x === fold(t) ? 1 : 0), 0);
        if (n > 1) score += w * 0.3 * Math.log(n);
      }
      score /= 1 + 0.3 * Math.log(1 + words.length / 80);
      const snippet = snippetOf(r.text, re, 160).map((s) => s.text).join("");
      return { chapterIndex: Number(r.chapter_index), paraId: r.para_id, snippet, score };
    })
    .sort((a, b) => b.score - a.score || a.chapterIndex - b.chapterIndex)
    .slice(0, lim);
}
