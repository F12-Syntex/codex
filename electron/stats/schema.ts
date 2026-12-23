/**
 * Reading stats area: one row per book per local day. Append-only migrations, run by
 * `registerStats`. `reading_activity` (page views, no durations) is only read, never changed.
 */

import type { Migration } from "../db/migrate";
import type { SqlDb } from "../db/sql";
import { dayKey } from "../shared/stats/compute";

/** A longer gap between two page views means the reader left. */
const SESSION_GAP_S = 30 * 60;
/** Most time credited to a single page. */
const PAGE_CAP_S = 3 * 60;
/** Credited to the last page of a session, whose duration is unknown. */
const LAST_PAGE_S = 30;

interface ViewRow { filePath: string; title: string; chapterIndex: number; pageIndex: number; timestamp: string }

export function hasTable(db: SqlDb, name: string): boolean {
  return !!db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
}

/** Estimate past reading time from the gaps between recorded page views. */
export function backfillFromActivity(db: SqlDb): void {
  if (!hasTable(db, "reading_activity")) return;
  const rows = db.all<ViewRow>(
    "SELECT filePath, title, chapterIndex, pageIndex, timestamp FROM reading_activity ORDER BY timestamp, id",
  );
  const views = rows
    // SQLite's datetime('now') is UTC without a zone marker.
    .map((r) => ({ ...r, at: Date.parse(`${String(r.timestamp).replace(" ", "T")}Z`) }))
    .filter((r) => Number.isFinite(r.at));

  const totals = new Map<string, { day: string; filePath: string; title: string; seconds: number; pages: Set<string> }>();
  views.forEach((v, i) => {
    const next = views[i + 1];
    const gap = next ? (next.at - v.at) / 1000 : Infinity;
    const seconds = gap > SESSION_GAP_S ? LAST_PAGE_S : Math.min(gap, PAGE_CAP_S);
    const day = dayKey(new Date(v.at));
    const key = `${day}\n${v.filePath}`;
    let t = totals.get(key);
    if (!t) totals.set(key, (t = { day, filePath: v.filePath, title: v.title, seconds: 0, pages: new Set() }));
    t.seconds += seconds;
    t.pages.add(`${v.chapterIndex}:${v.pageIndex}`);
    if (v.title) t.title = v.title;
  });

  for (const t of totals.values()) {
    db.run(
      "INSERT OR IGNORE INTO reading_days (day, file_path, title, seconds, pages, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      [t.day, t.filePath, t.title, Math.round(t.seconds), t.pages.size, Date.now()],
    );
  }
}

export const statsMigrations: Migration[] = [
  {
    version: 1,
    name: "reading time per book per day",
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS reading_days (
          day TEXT NOT NULL,
          file_path TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          seconds INTEGER NOT NULL DEFAULT 0,
          pages INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (day, file_path)
        );
        CREATE INDEX IF NOT EXISTS idx_reading_days_file ON reading_days(file_path);
      `);
      backfillFromActivity(db);
    },
  },
];
