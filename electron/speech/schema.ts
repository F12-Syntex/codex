/**
 * Read-aloud casting: one voice per character per book. Append-only; run by `registerSpeech`
 * through `runMigrations(db, [{ area: "speech", migrations }])`.
 */

import type { Migration } from "../db/migrate";

export const speechMigrations: Migration[] = [
  {
    version: 1,
    name: "voice cast per book",
    up: `
      CREATE TABLE IF NOT EXISTS voice_cast (
        file_path TEXT NOT NULL,
        name_key TEXT NOT NULL,
        name TEXT NOT NULL,
        entity_id TEXT,
        gender TEXT NOT NULL,
        age TEXT NOT NULL,
        voice TEXT NOT NULL,
        pitch INTEGER NOT NULL DEFAULT 0,
        pinned INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (file_path, name_key)
      );
    `,
  },
];
