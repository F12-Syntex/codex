/**
 * Parsed books on disk. Parsing a long web novel takes seconds; reading the parsed result back takes
 * a fraction of that. Files are v8-serialized, named by a hash of the cache key (path, mtime, size,
 * parser version), and the least recently used go first once the folder is over its cap.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import v8 from "v8";
import type { BookContentV2 } from "../shared/pipeline/types";
import { PARSER_VERSION } from "../shared/pipeline/ids";

/** Bump when the stored shape changes without a parser change. */
const FORMAT = 1;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;
const MAX_BOOK_BYTES = 150 * 1024 * 1024;

export function cacheFileFor(dir: string, key: string): string {
  return path.join(dir, `${crypto.createHash("sha256").update(`${FORMAT}|${key}`).digest("hex").slice(0, 32)}.v8`);
}

export async function readCachedBook(file: string): Promise<BookContentV2 | null> {
  try {
    const book = v8.deserialize(await fs.promises.readFile(file)) as BookContentV2;
    if (book?.parserVersion !== PARSER_VERSION || !Array.isArray(book.chapters)) return null;
    const now = new Date();
    fs.promises.utimes(file, now, now).catch(() => undefined); // LRU
    return book;
  } catch {
    return null; // missing, truncated, or written by another V8
  }
}

/** Parse failures come back as a one-chapter notice; those must be retried, not remembered. */
function isNotice(book: BookContentV2): boolean {
  return book.chapters.length <= 1 && ["Error", "Unsupported Format", "Can't open this book"].includes(book.chapters[0]?.title ?? "Error");
}

export function writeCachedBook(file: string, book: BookContentV2, limits = { total: MAX_TOTAL_BYTES, book: MAX_BOOK_BYTES }): void {
  // Image books are mostly pixels the archive already holds.
  if (book.isImageBook || isNotice(book)) return;
  try {
    const data = v8.serialize(book);
    if (data.length > limits.book) return;
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
    prune(dir, limits.total, file);
  } catch (err) {
    console.warn("[book-cache] write failed", err);
  }
}

function prune(dir: string, maxBytes: number, keep: string): void {
  const files = fs.readdirSync(dir)
    .map((n) => path.join(dir, n))
    .map((f) => ({ f, s: fs.statSync(f) }))
    .sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
  let total = files.reduce((n, x) => n + x.s.size, 0);
  for (const { f, s } of files.reverse()) {
    if (total <= maxBytes) break;
    if (f === keep) continue;
    fs.rmSync(f, { force: true });
    total -= s.size;
  }
}
