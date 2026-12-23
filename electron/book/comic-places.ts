/**
 * Saved places from before comics had their own reader (≤ 1.2). Those were stored as run of 20 +
 * page within it, over the archive's images in plain text order (1, 10, 2). Now sections can be
 * chapter folders and pages sort by number, so the same two numbers mean another page: each comic's
 * saved position and bookmarks are rewritten once, before its first open in the comic reader.
 *
 * No `electron` import.
 */

import type { SqlDb } from "../db/sql";
import { sectionIndexOf } from "../shared/comic/layout";
import type { ComicSection } from "../shared/comic/types";
import { settingsKV } from "./lexicon-store";

const OLD_RUN = 20;
const OLD_IMAGE_RE = /\.(jpe?g|png|webp|gif|svg)$/i;

/** Old page number → page now. `entries` is every file in the archive, `names` its pages in order. */
export function oldPageMapper(entries: readonly string[], names: readonly string[]): (oldPage: number) => number {
  const now = new Map(names.map((n, i) => [n, i]));
  const old = entries.filter((n) => OLD_IMAGE_RE.test(n)).sort((a, b) => a.localeCompare(b));
  return (oldPage) => {
    // An old "page" that was macOS litter: take the next real one.
    for (let i = Math.max(0, oldPage); i < old.length; i++) {
      const page = now.get(old[i]);
      if (page !== undefined) return page;
    }
    return names.length - 1;
  };
}

export function migrateComicPlaces(
  db: SqlDb, filePath: string, comic: { entries: readonly string[]; names: readonly string[]; sections: readonly ComicSection[] },
): void {
  const kv = settingsKV(db);
  const doneKey = `comicPlaces:${filePath}`;
  if (kv.get(doneKey)) return;
  const toPage = oldPageMapper(comic.entries, comic.names);
  const convert = (run: number, page: number) => {
    const p = toPage(run * OLD_RUN + page);
    const section = sectionIndexOf(comic.sections, p);
    return { section, page: p - comic.sections[section].start };
  };
  db.transaction(() => {
    const key = `readProgress:${filePath}`;
    let saved: { chapter?: unknown; page?: unknown } | null = null;
    try { saved = JSON.parse(kv.get(key) ?? "null"); } catch { /* unreadable: the reader starts at page 1 */ }
    if (saved && typeof saved === "object") {
      const at = convert(Number(saved.chapter) || 0, Number(saved.page) || 0);
      kv.set(key, JSON.stringify({ chapter: at.section, page: at.page, totalChapters: comic.sections.length }));
    }
    if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'bookmarks'")) {
      const rows = db.all<{ id: number; chapterIndex: number; paragraphIndex: number }>(
        "SELECT id, chapterIndex, paragraphIndex FROM bookmarks WHERE filePath = ?", [filePath],
      );
      for (const r of rows) {
        const at = convert(Number(r.chapterIndex), Number(r.paragraphIndex));
        db.run("UPDATE bookmarks SET chapterIndex = ?, paragraphIndex = ? WHERE id = ?", [at.section, at.page, r.id]);
      }
    }
    kv.set(doneKey, "1");
  });
}
