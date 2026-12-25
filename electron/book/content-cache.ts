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
import { buildOutline } from "./outline";
import type { ParsedBook } from "./parse-async";
import type { StoredBook } from "./parse-disk-cache";

export interface ContentCacheDeps {
  /** `key` identifies this version of the file (path, mtime, size, parser version). */
  parse(filePath: string, format: string, key: string): Promise<ParsedBook>;
  /** Library format for the file (e.g. "EPUB"), or null if unknown. */
  lookupFormat?(filePath: string): string | null;
  /** Null when the file doesn't exist. */
  stat?(filePath: string): { mtimeMs: number; size: number } | null;
  /** Max books kept (default 4). */
  maxEntries?: number;
  /** Rough cap on cached html/text characters (default 300M). */
  maxChars?: number;
}

/** `key`: the version of the file the parse started from. */
interface Opened {
  key: string;
  job: Promise<ParsedBook>;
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

const MAX_OPENED = 40;

export class BookContentCache implements BookContentReader {
  private readonly entries = new Map<string, Entry>(); // filePath → entry, in LRU order
  private readonly pending = new Map<string, Promise<BookContentV2>>(); // cache key → parse
  private readonly opened = new Map<string, Opened>();
  private readonly outlines = new WeakMap<BookContentV2, Promise<BookOutline>>();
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

  /** Parse the file, or find it parsed on disk. Concurrent requests share it. */
  private open(filePath: string): Opened {
    const key = this.keyOf(filePath);
    const known = this.opened.get(filePath);
    if (known?.key === key) return known;
    const job = this.deps.parse(filePath, this.resolveFormat(filePath), key);
    const opened = { key, job };
    this.opened.set(filePath, opened);
    // Only a book on disk is worth holding on to here: its text isn't in it. `entries` has the rest.
    job.then((p) => { if (!("stored" in p)) this.forget(filePath, job); }, () => this.forget(filePath, job));
    if (this.opened.size > MAX_OPENED) this.opened.delete(this.opened.keys().next().value!);
    return opened;
  }

  private forget(filePath: string, job: Promise<ParsedBook>): void {
    if (this.opened.get(filePath)?.job === job) this.opened.delete(filePath);
  }

  /** Something from the parsed book. If its cache file went away meanwhile, the book is parsed again. */
  private async read<T>(filePath: string, stored: (b: StoredBook) => Promise<T> | T, whole: (b: BookContentV2) => Promise<T> | T): Promise<T> {
    const { key, job } = this.open(filePath);
    const parsed = await job;
    if (!("stored" in parsed)) return whole(this.keep(filePath, parsed, key));
    try {
      return await stored(parsed.stored);
    } catch {
      this.forget(filePath, job);
      const retry = this.open(filePath);
      const again = await retry.job;
      return "stored" in again ? stored(again.stored) : whole(this.keep(filePath, again, retry.key));
    }
  }

  private hit(filePath: string): BookContentV2 | null {
    const hit = this.entries.get(filePath);
    if (!hit || hit.key !== this.keyOf(filePath)) return null;
    this.entries.delete(filePath);
    this.entries.set(filePath, hit); // refresh LRU position
    return hit.book;
  }

  /** Keeps a book parsed from version `key`, unless the file changed meanwhile. */
  private keep(filePath: string, book: BookContentV2, key: string): BookContentV2 {
    if (this.safeKey(filePath) === key && this.entries.get(filePath)?.book !== book) this.store(filePath, { key, book, chars: sizeOf(book) });
    return book;
  }

  async getBook(filePath: string): Promise<BookContentV2> {
    const key = this.keyOf(filePath);
    const hit = this.hit(filePath);
    if (hit) return hit;
    const inflight = this.pending.get(key);
    if (inflight) return inflight;
    const p = this.read(filePath, (b) => b.book(), (b) => b)
      .then((book) => this.keep(filePath, book, key))
      .finally(() => this.pending.delete(key));
    this.pending.set(key, p);
    return p;
  }

  /** The book without its text. */
  async getOutline(filePath: string): Promise<BookOutline> {
    const hit = this.hit(filePath);
    if (!hit) return this.read(filePath, (b) => b.outline, (b) => this.outlineOf(b));
    return this.outlineOf(hit);
  }

  private outlineOf(book: BookContentV2): Promise<BookOutline> {
    let outline = this.outlines.get(book);
    if (!outline) this.outlines.set(book, (outline = buildOutline(book)));
    return outline;
  }

  /** One chapter. Doesn't load the rest of the book. */
  async getChapter(filePath: string, chapterIndex: number): Promise<SourceChapter> {
    const pick = <T>(chapters: readonly T[]): T => {
      const ch = Number.isInteger(chapterIndex) ? chapters[chapterIndex] : undefined;
      if (!ch) throw new RangeError(`Chapter ${chapterIndex} out of range (0..${chapters.length - 1}) for ${filePath}`);
      return ch;
    };
    const hit = this.hit(filePath);
    if (hit) return toSourceChapter(pick(hit.chapters));
    pick((await this.getOutline(filePath)).chapters);
    return this.read(filePath, (b) => b.chapter(chapterIndex), (b) => toSourceChapter(pick(b.chapters)));
  }

  /** Drop one book (or everything). */
  invalidate(filePath?: string): void {
    if (filePath === undefined) {
      this.entries.clear();
      this.opened.clear();
    } else {
      this.entries.delete(filePath);
      this.opened.delete(filePath);
    }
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
