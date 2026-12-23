/**
 * Full-text index schema (area "search"). Append-only; run by `electron/db/migrate.ts`.
 *
 * One index serves both single-book search (assistant, knowledge) and whole-library search:
 *
 * - `search_paras.id` = book id × 2^24 + the paragraph's position in the whole book. A book, a
 *   chapter and "everything up to the reading frontier" are therefore all plain id ranges, which
 *   SQLite and FTS5 answer without touching other books.
 * - `search_fts` is an external-content FTS5 table over `search_paras`, so text is stored once.
 *   It is absent on builds without FTS5 (sql.js in tests); search then scans `search_paras`.
 * - A re-index writes a new book id and flips `ready` at the end, so readers never see half a book.
 *
 * Everything here is a cache of the book files and can be dropped at any time.
 */

import type { Migration } from "../db/migrate";
import { hasFts5, type SqlDb } from "../db/sql";

const TABLES = `
  CREATE TABLE IF NOT EXISTS search_books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,   -- never reused: stale ids can't point at a new book
    file_path TEXT NOT NULL,
    source_key TEXT NOT NULL,               -- parser version + chapter hashes
    file_sig TEXT,                          -- mtime + size + parser version; skips re-parsing
    ready INTEGER NOT NULL DEFAULT 0,       -- 0: being built, or waiting to be purged
    indexed_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_search_books_live ON search_books (file_path) WHERE ready = 1;
  CREATE TABLE IF NOT EXISTS search_chapters (
    book_id INTEGER NOT NULL,
    chapter_index INTEGER NOT NULL,
    chapter_id TEXT NOT NULL,
    title TEXT NOT NULL,
    first_id INTEGER NOT NULL,              -- id of paragraph 0
    paras INTEGER NOT NULL,
    PRIMARY KEY (book_id, chapter_index)
  ) WITHOUT ROWID;
  -- Paragraphs without text (images) are kept with text '' so positions and the frontier resolve.
  CREATE TABLE IF NOT EXISTS search_paras (
    id INTEGER PRIMARY KEY,
    para_id TEXT NOT NULL,
    text TEXT NOT NULL
  );
  -- Files with nothing to index (unreadable, or images only), so they aren't parsed on every start.
  CREATE TABLE IF NOT EXISTS search_skipped (
    file_path TEXT PRIMARY KEY,
    file_sig TEXT NOT NULL,
    reason TEXT NOT NULL
  );
`;

export function createSearchTables(db: SqlDb): void {
  db.exec(TABLES);
  if (hasFts5(db)) {
    db.exec(
      "CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(text, content='search_paras', content_rowid='id', tokenize='unicode61 remove_diacritics 2')",
    );
  }
}

const ensured = new WeakSet<SqlDb>();

/** For callers that didn't run this area's migrations (unit tests of other areas). */
export function ensureSearchTables(db: SqlDb): void {
  if (ensured.has(db)) return;
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'search_books'")) createSearchTables(db);
  ensured.add(db);
}

export const searchMigrations: Migration[] = [
  {
    version: 1,
    name: "library-wide text index (replaces book_fts / book_text)",
    up: (db) => {
      // Knowledge v3 made book_fts or book_text depending on FTS5; both were rebuildable caches.
      db.exec("DROP TABLE IF EXISTS book_fts; DROP TABLE IF EXISTS book_text; DROP TABLE IF EXISTS book_fts_state;");
      createSearchTables(db);
    },
  },
];
