/** Library files area: what each book file looked like, and pairs the reader said are not duplicates. */

import type { Migration } from "../../db/migrate";

export const libraryFilesMigrations: Migration[] = [
  {
    version: 1,
    name: "library_files, library_not_duplicates",
    up: `
      -- Survives the item, so a removed or moved file is still recognised.
      CREATE TABLE IF NOT EXISTS library_files (
        file_path TEXT PRIMARY KEY,
        size INTEGER NOT NULL,
        mtime_ms INTEGER NOT NULL,
        fingerprint TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_library_files_print ON library_files(fingerprint);
      CREATE TABLE IF NOT EXISTS library_not_duplicates (
        pair TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL
      );
    `,
  },
];
