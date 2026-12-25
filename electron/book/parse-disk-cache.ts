/**
 * Parsed books on disk. Parsing a long web novel takes seconds; reading one chapter back takes a few
 * milliseconds. Files are named by a hash of the cache key (path, mtime, size, parser version), and
 * the least recently used go first once the folder is over its cap.
 *
 * A file is a 4-byte header length, the header (outline and where each chapter lies), then every
 * chapter on its own, all as UTF-8 JSON. So a chapter can be read without the rest of the book.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { BookContentV2, BookOutline, SourceChapter } from "../shared/pipeline/types";
import { PARSER_VERSION } from "../shared/pipeline/ids";

/** Bump when the stored shape, or the way an outline is counted, changes without a parser change. */
const FORMAT = 2;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;
const MAX_BOOK_BYTES = 150 * 1024 * 1024;
/** Reading a whole book gives way to other work this often. */
const SLICE_MS = 8;

interface Header {
  outline: BookOutline;
  /** Start of each chapter after the header, and the end of the last one. */
  offsets: number[];
}

/** A book in the cache. Reads reject once the file is gone; parse it again then. */
export interface StoredBook {
  outline: BookOutline;
  chapter(index: number): Promise<SourceChapter>;
  book(): Promise<BookContentV2>;
}

export function cacheFileFor(dir: string, key: string): string {
  return path.join(dir, `${crypto.createHash("sha256").update(`${FORMAT}|${key}`).digest("hex").slice(0, 32)}.book`);
}

const pack = (value: unknown) => Buffer.from(JSON.stringify(value));
const unpack = (data: Buffer): unknown => JSON.parse(data.toString("utf8"));

async function readAt(file: string, start: number, length: number): Promise<Buffer> {
  const handle = await fs.promises.open(file, "r");
  try {
    const data = Buffer.alloc(length);
    const { bytesRead } = await handle.read(data, 0, length, start);
    if (bytesRead !== length) throw new Error("book cache file is cut short");
    return data;
  } finally {
    await handle.close();
  }
}

/** Null when it is missing, cut short, or from another version. */
export async function openCachedBook(file: string): Promise<StoredBook | null> {
  try {
    const { size } = await fs.promises.stat(file);
    const headerLength = (await readAt(file, 0, 4)).readUInt32LE(0);
    if (headerLength > size - 4) return null;
    const { outline, offsets } = unpack(await readAt(file, 4, headerLength)) as Header;
    const base = 4 + headerLength;
    const count = outline?.chapters?.length;
    if (outline?.parserVersion !== PARSER_VERSION || !count || offsets.length !== count + 1 || base + offsets[count] !== size) return null;
    const now = new Date();
    fs.promises.utimes(file, now, now).catch(() => undefined); // LRU
    return {
      outline,
      chapter: async (i) => unpack(await readAt(file, base + offsets[i], offsets[i + 1] - offsets[i])) as SourceChapter,
      book: async () => {
        const data = await fs.promises.readFile(file);
        if (data.length !== size) throw new Error("book cache file is cut short");
        const chapters: SourceChapter[] = [];
        let since = performance.now();
        for (let i = 0; i < count; i++) {
          chapters.push(unpack(data.subarray(base + offsets[i], base + offsets[i + 1])) as SourceChapter);
          if (performance.now() - since < SLICE_MS) continue;
          await new Promise((r) => setImmediate(r));
          since = performance.now();
        }
        const { usesGame: _usesGame, chapters: _chapters, ...rest } = outline;
        return { ...rest, chapters };
      },
    };
  } catch {
    return null;
  }
}

/** Parse failures come back as a one-chapter notice; those must be retried, not remembered. */
function isNotice(book: BookContentV2): boolean {
  return book.chapters.length <= 1 && ["Error", "Unsupported Format", "Can't open this book"].includes(book.chapters[0]?.title ?? "Error");
}

/** True when the book is in the cache now. */
export function writeCachedBook(file: string, book: BookContentV2, outline: BookOutline, limits = { total: MAX_TOTAL_BYTES, book: MAX_BOOK_BYTES }): boolean {
  // Image books are mostly pixels the archive already holds.
  if (book.isImageBook || isNotice(book)) return false;
  try {
    const parts: Buffer[] = [];
    const offsets = [0];
    for (const c of book.chapters) {
      const part = pack(c);
      parts.push(part);
      offsets.push(offsets[offsets.length - 1] + part.length);
      if (offsets[offsets.length - 1] > limits.book) return false;
    }
    const header = pack({ outline, offsets } satisfies Header);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(header.length);
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, Buffer.concat([length, header, ...parts]));
    fs.renameSync(tmp, file);
    prune(dir, limits.total, file);
    return true;
  } catch (err) {
    console.warn("[book-cache] write failed", err);
    return false;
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
