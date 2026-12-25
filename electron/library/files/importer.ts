/**
 * Bringing files into the library: from the file dialog, a drop, or a folder scan.
 *
 * - Comic archives always land in Comics; everything else lands where the reader is, or in Books.
 * - Files already in the library are skipped before they are opened, so rescans are cheap.
 * - A new file that matches a book whose own file is gone is that book, moved: the existing item is
 *   pointed at it, with its notes and place, instead of adding a second copy.
 */

import fs from "fs";
import path from "path";
import type { SqlDb } from "../../db/sql";
import type { ImportPlace, ImportResult } from "../../shared/library/files";
import { COMICS_ENABLED } from "../../shared/features";
import { formatOf, isComicFormat, looksLikeStrayText, placeFormat } from "../../shared/library/formats";
import type { ExtractedMetadata } from "../../metadata";
import { relinkItem } from "./book-data";
import { fingerprintOf } from "./fingerprint";

const GRADIENTS = [
  "linear-gradient(135deg, #667eea, #764ba2)",
  "linear-gradient(135deg, #f093fb, #f5576c)",
  "linear-gradient(135deg, #4facfe, #00f2fe)",
  "linear-gradient(135deg, #43e97b, #38f9d7)",
  "linear-gradient(135deg, #fa709a, #fee140)",
  "linear-gradient(135deg, #a18cd1, #fbc2eb)",
  "linear-gradient(135deg, #ff9a9e, #fad0c4)",
  "linear-gradient(135deg, #84fab0, #8fd3f4)",
];
/** Folders that never hold a reader's books. */
const SKIP_DIRS = new Set(["node_modules", "$recycle.bin", "system volume information", "__macosx"]);
const MAX_DEPTH = 24;

export interface ImporterDeps {
  db: SqlDb;
  /** Async for comics in RAR archives, whose covers can't be read otherwise. */
  readMetadata: (filePath: string) => ExtractedMetadata | Promise<ExtractedMetadata>;
  /** True while a reader window shows this file (its data must not be moved underneath it). */
  isOpen?: (filePath: string) => boolean;
  onProgress?: (done: number, total: number) => void;
  /** Take comic files too. Default: whether comics are switched on. */
  comics?: boolean;
}

export interface FoundFile { path: string; size: number; mtimeMs: number }

export function emptyResult(): ImportResult {
  return { added: 0, books: 0, comics: 0, comicsSkipped: 0, existing: 0, moved: 0, unsupported: 0, failed: 0, paths: [] };
}

/** Every importable file under a folder. Unreadable folders are skipped. */
export async function walkFolder(root: string): Promise<FoundFile[]> {
  const out: FoundFile[] = [];
  const visit = async (dir: string, depth: number): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      // Dot files include the `._` twins macOS leaves on shared drives.
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH && !SKIP_DIRS.has(e.name.toLowerCase())) await visit(full, depth + 1);
      } else if (formatOf(e.name)) {
        try {
          const st = await fs.promises.stat(full);
          if (st.isFile() && st.size > 0) out.push({ path: full, size: st.size, mtimeMs: st.mtimeMs });
        } catch { /* gone, or a broken link */ }
      }
    }
  };
  await visit(root, 0);
  return out;
}

const exists = (p: string): boolean => {
  try { return fs.statSync(p).isFile(); } catch { return false; }
};
const pause = (): Promise<void> => new Promise((r) => setImmediate(r));

export class Importer {
  private gradient = 0;
  /** Imports run one after another, so two scans can't add the same file twice. */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: ImporterDeps) {}

  /** Files and folders the reader chose. Overrides an earlier "remove from library". */
  importPaths(paths: readonly string[], place?: ImportPlace): Promise<ImportResult> {
    return this.queue(async () => {
      const result = emptyResult();
      const files: string[] = [];
      for (const p of paths) {
        let st: fs.Stats;
        try { st = await fs.promises.stat(p); } catch { result.failed++; continue; }
        if (st.isDirectory()) files.push(...(await walkFolder(p)).filter((f) => !looksLikeStrayText(f.path, f.size)).map((f) => f.path));
        else if (formatOf(p)) files.push(p);
        else result.unsupported++;
      }
      await this.add([...new Set(files)], place, result, true);
      return result;
    });
  }

  /** New files in watched folders. Books the reader removed stay removed. */
  importFound(files: readonly FoundFile[]): Promise<ImportResult> {
    return this.queue(async () => {
      const result = emptyResult();
      await this.add(files.filter((f) => !looksLikeStrayText(f.path, f.size)).map((f) => f.path), undefined, result, false);
      return result;
    });
  }

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.tail.then(fn, fn);
    this.tail = p.catch(() => {});
    return p;
  }

  private async add(files: string[], place: ImportPlace | undefined, result: ImportResult, chosen: boolean): Promise<void> {
    const { db } = this.deps;
    if (!(this.deps.comics ?? COMICS_ENABLED)) {
      const books = files.filter((f) => !isComicFormat(formatOf(f) ?? ""));
      result.comicsSkipped += files.length - books.length;
      files = books;
    }
    const known = new Set(db.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath));
    const removed = new Set(db.all<{ filePath: string }>("SELECT filePath FROM excluded_paths").map((r) => r.filePath));
    const fresh = files.filter((f) => {
      if (known.has(f)) { result.existing++; result.paths.push(f); return false; }
      return chosen || !removed.has(f);
    });

    for (let i = 0; i < fresh.length; i++) {
      const file = fresh[i];
      this.deps.onProgress?.(i, fresh.length);
      await pause(); // keep windows responsive: reading a book's cover is synchronous
      try {
        const print = await fingerprintOf(file);
        const twins = db
          .all<{ file_path: string }>("SELECT file_path FROM library_files WHERE fingerprint = ? AND file_path != ?", [print.fingerprint, file])
          .map((r) => r.file_path)
          .filter((p) => !exists(p));
        const moved = twins.find((p) => known.has(p));
        if (moved && this.deps.isOpen?.(moved)) {
          result.paths.push(moved);
          result.existing++; // being read right now: picked up by the next look
        } else if (moved) {
          relinkItem(db, moved, file);
          db.run("DELETE FROM library_files WHERE file_path = ?", [moved]);
          known.delete(moved);
          known.add(file);
          this.remember(file, print);
          result.paths.push(file);
          result.moved++;
        } else if (!chosen && twins.some((p) => removed.has(p))) {
          continue; // removed earlier, and the file has only moved since
        } else {
          const format = formatOf(file)!;
          const { section, view } = placeFormat(format, place);
          const meta = await this.deps.readMetadata(file);
          const r = db.run(
            "INSERT OR IGNORE INTO items (title, author, cover, gradient, format, filePath, size, section, view) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [meta.title, meta.author, meta.cover, GRADIENTS[this.gradient++ % GRADIENTS.length], format, file, print.size, section, view],
          );
          result.paths.push(file);
          if (!r.changes) { result.existing++; continue; }
          db.run("DELETE FROM excluded_paths WHERE filePath = ?", [file]);
          result.added++;
          if (section === "comic") result.comics++;
          else result.books++;
          known.add(file);
          this.remember(file, print);
        }
      } catch (err) {
        console.error(`[library] could not import "${file}"`, err);
        result.failed++;
      }
    }
    if (fresh.length) this.deps.onProgress?.(fresh.length, fresh.length);
  }

  private remember(file: string, p: { size: number; mtimeMs: number; fingerprint: string }): void {
    this.deps.db.run("INSERT OR REPLACE INTO library_files (file_path, size, mtime_ms, fingerprint) VALUES (?, ?, ?, ?)", [file, p.size, p.mtimeMs, p.fingerprint]);
  }

  /** Codex wrote this book's file anew: know it by its new contents, so moving it is still noticed. */
  rewritten(file: string): Promise<void> {
    return this.queue(async () => {
      const print = await fingerprintOf(file);
      if (this.deps.db.run("UPDATE items SET size = ? WHERE filePath = ?", [print.size, file]).changes) this.remember(file, print);
    });
  }

  /** Fingerprint books added by earlier versions, so moving their files is noticed too. */
  async rememberExisting(): Promise<void> {
    const rows = this.deps.db.all<{ filePath: string }>("SELECT filePath FROM items WHERE filePath NOT IN (SELECT file_path FROM library_files)");
    for (const { filePath } of rows) {
      try { this.remember(filePath, await fingerprintOf(filePath)); } catch { /* file missing */ }
      await pause();
    }
  }
}

/**
 * Earlier versions scanned every file into Books first, comics included. Move those to Comics once.
 * Only the shelf the scan used is touched, so comics filed by hand elsewhere stay put.
 */
export function moveMisfiledComics(db: SqlDb): number {
  if (db.get("SELECT 1 AS x FROM settings WHERE key = 'comicsMoved:v1'")) return 0;
  return db.transaction(() => {
    const n = db.run("UPDATE items SET section = 'comic', view = 'series' WHERE section = 'books' AND view = 'bookshelf' AND format IN ('CBZ', 'CBR')").changes;
    db.run("INSERT INTO settings (key, value) VALUES ('comicsMoved:v1', ?)", [String(n)]);
    return n;
  });
}
