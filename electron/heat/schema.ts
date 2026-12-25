/** Chapter heat area. Append-only migrations, run by `registerHeat`. */

import type { Migration } from "../db/migrate";

export const heatMigrations: Migration[] = [
  {
    version: 1,
    name: "heat per chapter, and what Codex learned about each book",
    up: `
      CREATE TABLE IF NOT EXISTS chapter_heat (
        file_path TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        chapter_index INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        ai_score INTEGER,             -- NULL: only the reader scored it
        reason TEXT NOT NULL DEFAULT '',
        reader_score INTEGER,         -- NULL: left to Codex
        scored_at INTEGER,
        reader_at INTEGER,
        PRIMARY KEY (file_path, chapter_id)
      );
      CREATE INDEX IF NOT EXISTS idx_chapter_heat_order ON chapter_heat (file_path, chapter_index);
      CREATE TABLE IF NOT EXISTS book_heat (
        file_path TEXT PRIMARY KEY,
        learned TEXT NOT NULL,        -- what counts as big in this story, for this reader
        updated_at INTEGER NOT NULL
      );
    `,
  },
];
