/**
 * Main-side book content cache (owner: WS-C). Implements `BookContentReader` from
 * `electron/ai/registry.ts` (WS-A's TaskContext contract) — AI_AUDIT §4.5 layer 0.
 *
 * - Parses with `parseBookContentV2` (sanitized, ids, hashes); the format is resolved here
 *   (library row first, then the file extension), so secondary windows never guess it (S2-15).
 * - LRU keyed by filePath + mtime + size + parserVersion; a changed file is re-parsed.
 * - Concurrent requests for the same file share one parse.
 *
 * No top-level `electron` import; all I/O is injectable for tests.
 */

import fs from "fs";
import type { BookContentV2, BookOutline, SourceChapter } from "../shared/pipeline/types";
import type { BookContentReader } from "../ai/registry";
import { extensionOf, formatOf } from "../shared/library/formats";
import { PARSER_VERSION } from "../shared/pipeline/ids";
import { toSourceChapter } from "../shared/pipeline/source";
import { buildOutline, readOutline, writeOutline } from "./outline";

export interface ContentCacheDeps {
  /** `key` identifies this version of the file (path, mtime, size, parser version). */
  parse(filePath: string, format: string, key: string): Promise<BookContentV2>;
  /** Where the outline of this version of the file is kept; null: only in memory. */
  outlineFile?(key: string): string | null;
  /** Library format for the file (e.g. "EPUB"), or null if unknown. */
  lookupFormat?(filePath: string): string | null;
  /** Null when the file doesn't exist. */
  stat?(filePath: string): { mtimeMs: number; size: number } | null;
  /** Max books kept (default 4). */
  maxEntries?: number;
  /** Rough cap on cached html/text characters (default 300M). */
  maxChars?: number;
}

interface Entry {
  key: string;
  book: BookContentV2;
  chars: number;
}

export function formatFromExtension(filePath: string): string {
  return formatOf(filePath) ?? extensionOf(filePath).toUpperCase();
}

function defaultStat(filePath: string): { mtimeMs: number; size: number } | null {
  try {
    const s = fs.statSync(filePath);
    return { mtimeMs: s.mtimeMs, size: s.size };
  } catch {
    return null;
  }
}

function sizeOf(book: BookContentV2): number {
  let n = 0;
  for (const ch of book.chapters) {
    for (const p of ch.paras) n += p.html.length + p.text.length;
  }
  return n;
}

const MAX_OUTLINES = 40;

export class BookContentCache implements BookContentReader {
  private readonly entries = new Map<string, Entry>(); // filePath → entry, in LRU order
  private readonly pending = new Map<string, Promise<BookContentV2>>(); // cache key → parse
  private readonly outlines = new Map<string, { key: string; job: Promise<BookOutline> }>();
  private readonly maxEntries: number;
  private readonly maxChars: number;

  constructor(private readonly deps: ContentCacheDeps) {
    this.maxEntries = Math.max(1, deps.maxEntries ?? 4);
    this.maxChars = deps.maxChars ?? 300_000_000;
  }

  resolveFormat(filePath: string): string {
    let fmt: string | null = null;
    try {
      fmt = this.deps.lookupFormat?.(filePath) ?? null;
    } catch {
      fmt = null;
    }
    return (fmt || formatFromExtension(filePath)).toUpperCase();
  }

  private keyOf(filePath: string): string {
    const st = (this.deps.stat ?? defaultStat)(filePath);
    if (!st) throw new Error(`Book file not found: ${filePath}`);
    return `${filePath}|${st.mtimeMs}|${st.size}|${PARSER_VERSION}`;
  }

  async getBook(filePath: string): Promise<BookContentV2> {
    const key = this.keyOf(filePath);
    const hit = this.entries.get(filePath);
    if (hit && hit.key === key) {
      this.entries.delete(filePath);
      this.entries.set(filePath, hit); // refresh LRU position
      return hit.book;
    }
    const inflight = this.pending.get(key);
    if (inflight) return inflight;

    const p = this.deps.parse(filePath, this.resolveFormat(filePath), key).then(
      (book) => {
        this.pending.delete(key);
        // Only store if the file didn't change while parsing.
        if (this.safeKey(filePath) === key) this.store(filePath, { key, book, chars: sizeOf(book) });
        return book;
      },
      (err) => {
        this.pending.delete(key);
        throw err;
      },
    );
    this.pending.set(key, p);
    return p;
  }

  /** The chapters without their text. Reads the book itself only the first time. */
  async getOutline(filePath: string): Promise<BookOutline> {
    const key = this.keyOf(filePath);
    const known = this.outlines.get(filePath);
    if (known?.key === key) return known.job;
    const file = this.deps.outlineFile?.(key) ?? null;
    const job = (async () => {
      const kept = file ? await readOutline(file) : null;
      if (kept) return kept;
      const outline = await buildOutline(await this.getBook(filePath));
      if (file) void writeOutline(file, outline);
      return outline;
    })();
    this.outlines.set(filePath, { key, job });
    job.catch(() => { if (this.outlines.get(filePath)?.job === job) this.outlines.delete(filePath); });
    if (this.outlines.size > MAX_OUTLINES) this.outlines.delete(this.outlines.keys().next().value!);
    return job;
  }

  async getChapter(filePath: string, chapterIndex: number): Promise<SourceChapter> {
    const book = await this.getBook(filePath);
    const ch = book.chapters[chapterIndex];
    if (!Number.isInteger(chapterIndex) || !ch) {
      throw new RangeError(`Chapter ${chapterIndex} out of range (0..${book.chapters.length - 1}) for ${filePath}`);
    }
    return toSourceChapter(ch);
  }

  /** Drop one book (or everything). */
  invalidate(filePath?: string): void {
    if (filePath === undefined) this.entries.clear();
    else this.entries.delete(filePath);
  }

  /** Diagnostics/tests. */
  get size(): number {
    return this.entries.size;
  }

  private safeKey(filePath: string): string | null {
    try {
      return this.keyOf(filePath);
    } catch {
      return null;
    }
  }

  private store(filePath: string, e: Entry): void {
    this.entries.delete(filePath);
    this.entries.set(filePath, e);
    let total = 0;
    for (const x of this.entries.values()) total += x.chars;
    // Evict least recently used, but always keep the newest entry.
    for (const [fp, x] of this.entries) {
      if (this.entries.size <= 1) break;
      if (this.entries.size <= this.maxEntries && total <= this.maxChars) break;
      this.entries.delete(fp);
      total -= x.chars;
    }
  }
}

// ── Process-wide instance ───────────────────────────────────────────────────

let shared: BookContentCache | null = null;

/**
 * Configure the process-wide cache (called by `registerBook` with a library-backed format lookup).
 * Replaces any previous instance (and its cached books).
 */
export function configureBookContentCache(deps: ContentCacheDeps): BookContentCache {
  shared = new BookContentCache(deps);
  return shared;
}

/**
 * The `BookContentReader` other main-side modules use (TaskContext.books, knowledge search,
 * assistant tools). Lazily created with extension-based format detection if `registerBook`
 * hasn't configured it yet.
 */
export function getBookContentReader(): BookContentCache {
  if (!shared) {
    // Lazy require keeps adm-zip/pdf-parse out of modules that only need the type.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { parseBookContentV2 } = require("../book-parser") as typeof import("../book-parser");
    shared = new BookContentCache({ parse: parseBookContentV2 });
  }
  return shared;
}

/** Test helper. */
export function _resetBookContentCacheForTests(): void {
  shared = null;
}
