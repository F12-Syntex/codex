/**
 * Search inside books: keeps every library book indexed in the background and answers queries
 * limited to what the reader has read.
 */

import fs from "fs";
import type { SqlDb } from "../db/sql";
import { dropIndex, ensureIndexed, purgeStale, signatureOf, visibleRange } from "../knowledge/search";
import type { Frontier } from "../shared/knowledge/types";
import { shownItems } from "../shared/features";
import type { TextHit, TextIndexStatus, TextSearchRequest, TextSearchResult } from "../shared/search/types";
import type { BookScope, RawHit } from "./library";
import type { SearchEngine } from "./worker-client";

export interface SearchServiceDeps {
  db: SqlDb;
  engine: SearchEngine;
  /** The book's reading frontier under the global spoiler mode. */
  frontierOf(filePath: string): Frontier;
  /** Null when the file can't be read. */
  stat?(filePath: string): Promise<{ mtimeMs: number; size: number } | null>;
  /** Rest between books, so indexing stays in the background. */
  restMs?: number;
  /** How often files are checked for changes, and missing ones looked for again. */
  recheckMs?: number;
}

interface Item {
  filePath: string;
  title: string;
  author: string;
  format: string;
  view: string;
}

const RECHECK_MS = 10 * 60_000;
const IMAGE_FORMATS = new Set(["CBZ", "CBR", "CB7", "CBT"]);
/** Shelves the user moves books to when they are done with them. */
const FINISHED_VIEWS = new Set(["finished", "completed"]);

const defaultStat = (fp: string) => fs.promises.stat(fp).then((s) => ({ mtimeMs: s.mtimeMs, size: s.size }), () => null);

export class SearchService {
  private syncing: Promise<void> | null = null;
  private again = false;
  private retried = false;
  private library = "";
  private checkedAt = 0;
  private queued: { run(): void; skip(): void } | null = null;
  private searching = false;

  constructor(private readonly deps: SearchServiceDeps) {}

  // ── Index ─────────────────────────────────────────────────────────────────

  /** Books that can hold text, the ones read most recently first. */
  private items(): Item[] {
    const rows = this.deps.db.all<Item>(
      `SELECT i.filePath, i.title, COALESCE(i.author, '') AS author, UPPER(i.format) AS format, i.view
       FROM items i LEFT JOIN reading_state r ON r.file_path = i.filePath
       WHERE ${shownItems("i")}
       ORDER BY r.last_opened_at IS NULL, r.last_opened_at DESC, i.id`,
    );
    return rows.filter((i) => !IMAGE_FORMATS.has(i.format));
  }

  /** Index new and changed books and forget removed ones. Joins a running pass. */
  sync(): Promise<void> {
    if (this.syncing) {
      this.again = true;
      return this.syncing;
    }
    this.syncing = (async () => {
      do {
        this.again = false;
        await this.pass();
      } while (this.again);
    })().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  /** `sync()` if books were added or removed, or the files themselves haven't been checked for a while. */
  syncIfDue(): void {
    if (this.fingerprint() !== this.library || Date.now() - this.checkedAt > (this.deps.recheckMs ?? RECHECK_MS)) void this.sync().catch((err) => console.warn("[search] indexing failed", err));
  }

  private fingerprint(): string {
    const r = this.deps.db.get<{ n: number; last: number | null }>("SELECT COUNT(*) AS n, MAX(id) AS last FROM items");
    return `${r?.n ?? 0}:${r?.last ?? 0}`;
  }

  private async pass(): Promise<void> {
    const { db, engine } = this.deps;
    const stat = this.deps.stat ?? defaultStat;
    this.library = this.fingerprint();
    this.checkedAt = Date.now();
    const items = this.items();

    const known = new Set(items.map((i) => i.filePath));
    for (const { file_path } of db.all<{ file_path: string }>("SELECT file_path FROM search_books WHERE ready = 1 UNION SELECT file_path FROM search_skipped")) {
      if (!known.has(file_path)) dropIndex(db, file_path);
    }
    await purgeStale(db);
    if (!this.retried) {
      // Once per start: an update may have taught the parser this format.
      this.retried = true;
      db.run("DELETE FROM search_skipped WHERE reason = 'unreadable'");
    }

    for (const item of items) {
      const st = await stat(item.filePath);
      // Missing for now (e.g. an unplugged drive): keep what is indexed and try again next time.
      if (!st) continue;
      const sig = signatureOf(st);
      const done = db.get<{ sig: string | null }>(
        "SELECT file_sig AS sig FROM search_books WHERE file_path = ? AND ready = 1 UNION ALL SELECT file_sig FROM search_skipped WHERE file_path = ?",
        [item.filePath, item.filePath],
      );
      if (done?.sig === sig) continue;
      let noText = false;
      try {
        await ensureIndexed(db, item.filePath, {
          getBook: async (fp) => {
            const book = await engine.parse(fp, item.format);
            if (book.isImageBook || !book.chapters.some((c) => c.paras.some((p) => p.text?.trim()))) {
              noText = true;
              throw new Error("no text");
            }
            return book;
          },
        }, { signature: sig });
      } catch (err) {
        if (!noText) console.warn(`[search] could not index ${item.filePath}`, err);
        dropIndex(db, item.filePath); // an old index of a changed file would point at wrong places
        db.run("INSERT OR REPLACE INTO search_skipped (file_path, file_sig, reason) VALUES (?, ?, ?)", [
          item.filePath, sig, noText ? "no text" : "unreadable",
        ]);
      }
      await new Promise((r) => setTimeout(r, this.deps.restMs ?? 200));
    }
  }

  status(): TextIndexStatus {
    const files = this.items().map((i) => i.filePath);
    const set = (table: string) => new Set(this.deps.db.all<{ file_path: string }>(`SELECT file_path FROM ${table}`).map((r) => r.file_path));
    const indexed = set("search_books WHERE ready = 1");
    const skipped = set("search_skipped");
    return {
      total: files.length,
      indexed: files.filter((f) => indexed.has(f)).length,
      skipped: files.filter((f) => skipped.has(f) && !indexed.has(f)).length,
      running: this.syncing !== null,
    };
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  private frontier(item: Item): Frontier {
    const f = this.deps.frontierOf(item.filePath);
    // Books on the Finished shelf count as read, even if they were read elsewhere.
    return f.mode === "frontier" && FINISHED_VIEWS.has(item.view) ? { ...f, mode: "off" } : f;
  }

  private scope(bookId: number, item: Item, includeUnread: boolean): BookScope {
    const read = visibleRange(this.deps.db, bookId, this.frontier(item));
    const range = includeUnread ? visibleRange(this.deps.db, bookId, { chapterIndex: -1, mode: "off" }) : read;
    return { bookId, ...range, readHi: read.hi };
  }

  /** Null when a newer search arrived while this one was waiting for its turn. */
  async search(req: TextSearchRequest): Promise<TextSearchResult | null> {
    if (!(await this.turn())) return null;
    try {
      const ids = new Map(this.deps.db.all<{ id: number; file_path: string }>("SELECT id, file_path FROM search_books WHERE ready = 1").map((r) => [r.file_path, Number(r.id)]));
      const items = new Map<number, Item>();
      const scopes: BookScope[] = [];
      for (const item of this.items()) {
        const id = ids.get(item.filePath);
        if (id === undefined) continue;
        const s = this.scope(id, item, req.includeUnread === true);
        if (s.hi < s.lo) continue;
        items.set(id, item);
        scopes.push(s);
      }
      const raw = await this.deps.engine.search(req.query, scopes);
      return {
        books: raw.books.map((b) => {
          const item = items.get(b.bookId)!;
          return { filePath: item.filePath, title: item.title, author: item.author, count: b.count, hits: b.hits.map(toHit) };
        }),
        total: raw.total,
        matchedBooks: raw.matchedBooks,
        partial: raw.partial,
        searchedBooks: scopes.length,
      };
    } finally {
      this.next();
    }
  }

  async searchInBook(filePath: string, req: TextSearchRequest & { partial?: boolean }): Promise<TextHit[]> {
    const book = this.deps.db.get<{ id: number }>("SELECT id FROM search_books WHERE file_path = ? AND ready = 1", [filePath]);
    const item = this.items().find((i) => i.filePath === filePath);
    if (!book || !item) return [];
    const scope = this.scope(Number(book.id), item, req.includeUnread === true);
    return (await this.deps.engine.book(req.query, scope, req.partial === true)).map(toHit);
  }

  /** One search at a time; of those waiting, only the newest runs (search as you type). */
  private turn(): Promise<boolean> {
    if (!this.searching) {
      this.searching = true;
      return Promise.resolve(true);
    }
    this.queued?.skip();
    return new Promise((resolve) => {
      this.queued = { run: () => resolve(true), skip: () => resolve(false) };
    });
  }

  private next(): void {
    const q = this.queued;
    this.queued = null;
    if (q) q.run();
    else this.searching = false;
  }
}

function toHit(h: RawHit): TextHit {
  return { chapterIndex: h.chapterIndex, chapterId: h.chapterId, chapterTitle: h.chapterTitle, paraId: h.paraId, snippet: h.snippet, unread: h.unread };
}
