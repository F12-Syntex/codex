/** Finds copies of the same book, and folds them into one without losing anything the reader made. */

import fs from "fs";
import type { SqlDb } from "../../db/sql";
import { shownItems } from "../../shared/features";
import type { DuplicateGroup, DuplicateItem } from "../../shared/library/files";
import { copyDescription, dataTables, moveBookData, summarize } from "./book-data";
import { contentHash } from "./fingerprint";

type Item = Omit<DuplicateItem, "missing" | "notes" | "chapter" | "totalChapters">;

/** Letters and digits only, without accents, bracketed remarks or a leading article. */
export function normalizeTitle(s: string): string {
  const bare = s.replace(/\[[^\]]*\]|\((?![^)]*\d)[^)]*\)/g, " ");
  return (bare.trim() ? bare : s)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|a|an) (?=\S)/, "");
}

/** "Le Guin, Ursula K." and "Ursula K. Le Guin" are one author. */
export function normalizeAuthor(s: string): string {
  const n = normalizeTitle(s);
  return !n || n === "unknown" || n === "various" ? "" : n.split(" ").filter((w) => w.length > 1).sort().join(" ");
}

/** Without an author, a title has to say enough by itself: "001" or "Chapter 1" doesn't. */
function tellingTitle(t: string): boolean {
  const words = t.replace(/\b(chapter|volume|vol|ch|part|book|page|pages|scan|untitled|document)\b/g, " ").replace(/\p{N}+/gu, " ").trim();
  return words.length >= 6 || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]{3}/.test(words);
}

export const pairKey = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);

export async function findDuplicates(db: SqlDb): Promise<DuplicateGroup[]> {
  const items = db.all<Item>(`SELECT id, title, author, cover, gradient, format, filePath, size, section, addedAt FROM items WHERE ${shownItems()} ORDER BY id`);
  const tables = dataTables(db);
  const apart = new Set(db.all<{ pair: string }>("SELECT pair FROM library_not_duplicates").map((r) => r.pair));
  const groups: DuplicateGroup[] = [];

  const sizeOf = (p: string): number | null => { try { return fs.statSync(p).size; } catch { return null; } };
  const sizes = new Map(items.map((i) => [i.id, sizeOf(i.filePath)]));

  const push = (kind: DuplicateGroup["kind"], members: Item[]): number | null => {
    // Leave out a copy once the reader said it isn't the same as any of the others.
    const left = members.filter((m) => members.some((o) => o !== m && !apart.has(pairKey(m.filePath, o.filePath))));
    if (left.length < 2) return null;
    const full = left.map((m): DuplicateItem => ({ ...m, missing: sizes.get(m.id) === null, ...summarize(db, m.filePath, tables) }));
    const best = [...full].sort((a, b) =>
      Number(a.missing) - Number(b.missing) || b.notes - a.notes || (b.chapter ?? -1) - (a.chapter ?? -1) || a.id - b.id)[0];
    groups.push({ key: `${kind}:${left.map((m) => m.id).join("-")}`, kind, items: full, suggestedKeepId: best.id });
    return best.id;
  };

  // Identical files. Only files of equal size are read.
  const bySize = new Map<number, Item[]>();
  for (const i of items) { const s = sizes.get(i.id); if (s) bySize.set(s, [...(bySize.get(s) ?? []), i]); }
  /** Copies already covered by a "same file" group; only its best one is compared further. */
  const covered = new Set<number>();
  for (const same of bySize.values()) {
    if (same.length < 2) continue;
    const byHash = new Map<string, Item[]>();
    for (const i of same) {
      try { const h = await contentHash(i.filePath); byHash.set(h, [...(byHash.get(h) ?? []), i]); } catch { /* unreadable */ }
    }
    for (const g of byHash.values()) {
      const best = g.length > 1 ? push("same-file", g) : null;
      if (best !== null) for (const i of g) if (i.id !== best) covered.add(i.id);
    }
  }

  // The same title and author in another file or format.
  const byTitle = new Map<string, Item[]>();
  for (const i of items) {
    if (covered.has(i.id)) continue;
    const t = normalizeTitle(i.title);
    if (t) byTitle.set(`${i.section}|${t}`, [...(byTitle.get(`${i.section}|${t}`) ?? []), i]);
  }
  for (const [key, same] of byTitle) {
    if (same.length < 2) continue;
    const named = new Map<string, Item[]>();
    for (const i of same) { const a = normalizeAuthor(i.author); named.set(a, [...(named.get(a) ?? []), i]); }
    const unknown = named.get("") ?? [];
    named.delete("");
    const telling = tellingTitle(key.slice(key.indexOf("|") + 1));
    // An unnamed author matches when there is only one candidate.
    const sets = named.size === 0 ? (telling ? [unknown] : []) : [...named.values()].map((g, _, all) => (all.length === 1 && telling ? [...g, ...unknown] : g));
    for (const g of sets) if (g.length > 1) push("same-book", g);
  }
  return groups;
}

export function dismissDuplicates(db: SqlDb, ids: readonly number[]): void {
  const paths = pathsOf(db, ids);
  db.transaction(() => {
    for (let i = 0; i < paths.length; i++) {
      for (let j = i + 1; j < paths.length; j++) {
        db.run("INSERT OR IGNORE INTO library_not_duplicates (pair, created_at) VALUES (?, ?)", [pairKey(paths[i], paths[j]), Date.now()]);
      }
    }
  });
}

function pathsOf(db: SqlDb, ids: readonly number[]): string[] {
  return ids.map((id) => {
    const p = db.get<{ filePath: string }>("SELECT filePath FROM items WHERE id = ?", [id])?.filePath;
    if (!p) throw new Error("That book is no longer in your library. Look for duplicates again.");
    return p;
  });
}

/**
 * Keep one copy. From an identical file, notes, place, wiki and chats move to the kept copy. From a
 * different edition they can't (chapters and paragraphs don't line up), so they stay stored with
 * that file and return if it is added again. No file on disk is touched.
 */
export async function mergeDuplicates(db: SqlDb, keepId: number, removeIds: readonly number[]): Promise<void> {
  const [keep] = pathsOf(db, [keepId]);
  const remove = pathsOf(db, removeIds.filter((id) => id !== keepId));
  if (remove.length === 0) return;
  // Checked again here: moving positions between files that differ would put notes in the wrong places.
  const hashOf = (p: string) => contentHash(p).catch(() => null);
  const kept = await hashOf(keep);
  const same = await Promise.all(remove.map(async (p) => kept !== null && (await hashOf(p)) === kept));
  db.transaction(() => {
    remove.forEach((p, i) => {
      if (same[i]) moveBookData(db, p, keep);
      else copyDescription(db, p, keep);
      db.run("DELETE FROM items WHERE filePath = ?", [p]);
      db.run("INSERT OR IGNORE INTO excluded_paths (filePath) VALUES (?)", [p]);
    });
  });
}
