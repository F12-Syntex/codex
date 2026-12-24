/**
 * One query over many books, each limited to the part the reader may see. Runs against any
 * `SqlDb`: the search worker's read-only connection in the app, or the main one as a fallback.
 */

import type { SqlDb } from "../db/sql";
import { escLike, ID_SPAN, searchBackend, type IdRange } from "../knowledge/search";
import type { SnippetPart } from "../shared/search/types";
import { ftsQuery, isUnspaced, parseQuery, phraseRegex, snippetOf, type Phrase } from "./query";

/** Searchable part of a book. `readHi`: last id the reader has reached (marks unread hits). */
export interface BookScope extends IdRange {
  bookId: number;
  readHi: number;
}

export interface RawHit {
  id: number;
  chapterIndex: number;
  chapterId: string;
  chapterTitle: string;
  paraId: string;
  snippet: SnippetPart[];
  unread: boolean;
}

export interface RawResult {
  books: { bookId: number; count: number; hits: RawHit[] }[];
  total: number;
  matchedBooks: number;
  partial: boolean;
}

export interface LibraryQueryOptions {
  maxBooks?: number;
  hitsPerBook?: number;
}

const EMPTY: RawResult = { books: [], total: 0, matchedBooks: 0, partial: false };
/** Best-ranked paragraphs that decide the order of books. */
const RANKED = 400;

/** The matching half of the query for either backend: FROM/WHERE with `id` as the paragraph id. */
interface Matcher {
  from: string;
  where: string;
  params: string[];
  id: string;
  ranked: boolean;
}

function matcherFor(db: SqlDb, query: string, phrases: Phrase[], op: "AND" | "OR"): Matcher {
  if (searchBackend(db) === "fts5" && !isUnspaced(query)) {
    return { from: "search_fts", where: "search_fts MATCH ?", params: [ftsQuery(phrases, op)], id: "search_fts.rowid", ranked: true };
  }
  return {
    from: "search_paras",
    where: `(${phrases.map(() => "search_paras.text LIKE ? ESCAPE '\\'").join(` ${op} `)})`,
    params: phrases.map((p) => `%${escLike(p.tokens.join(" "))}%`),
    id: "search_paras.id",
    ranked: false,
  };
}

function setScope(db: SqlDb, scopes: readonly BookScope[]): void {
  db.exec("CREATE TEMP TABLE IF NOT EXISTS search_scope (book INTEGER PRIMARY KEY, lo INTEGER NOT NULL, hi INTEGER NOT NULL)");
  db.transaction(() => {
    db.run("DELETE FROM temp.search_scope");
    for (const s of scopes) if (s.hi >= s.lo) db.run("INSERT INTO temp.search_scope (book, lo, hi) VALUES (?, ?, ?)", [s.bookId, s.lo, s.hi]);
  });
}

// CROSS JOIN pins the order: walk the matches, look each book's limit up by key.
const scoped = (m: Matcher) =>
  `${m.from} CROSS JOIN temp.search_scope s ON s.book = ${m.id} / ${ID_SPAN} AND ${m.id} BETWEEN s.lo AND s.hi WHERE ${m.where}`;

function readHits(db: SqlDb, ids: readonly number[], re: RegExp, scopeOf: Map<number, BookScope>): Map<number, RawHit> {
  const out = new Map<number, RawHit>();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const rows = db.all<{ id: number; para_id: string; text: string }>(
      `SELECT id, para_id, text FROM search_paras WHERE id IN (${part.map(() => "?").join(",")})`,
      part,
    );
    for (const r of rows) {
      const id = Number(r.id);
      const bookId = Math.floor(id / ID_SPAN);
      const ch = db.get<{ chapter_index: number; chapter_id: string; title: string }>(
        "SELECT chapter_index, chapter_id, title FROM search_chapters WHERE book_id = ? AND first_id <= ? AND paras > 0 ORDER BY chapter_index DESC LIMIT 1",
        [bookId, id],
      );
      if (!ch) continue;
      out.set(id, {
        id,
        chapterIndex: Number(ch.chapter_index),
        chapterId: ch.chapter_id,
        chapterTitle: ch.title,
        paraId: r.para_id,
        snippet: snippetOf(r.text, re),
        unread: id > (scopeOf.get(bookId)?.readHi ?? -1),
      });
    }
  }
  return out;
}

export function searchLibrary(db: SqlDb, query: string, scopes: readonly BookScope[], opts: LibraryQueryOptions = {}): RawResult {
  const phrases = parseQuery(query);
  if (phrases.length === 0 || scopes.length === 0) return EMPTY;
  const maxBooks = opts.maxBooks ?? 60;
  const perBook = opts.hitsPerBook ?? 3;
  setScope(db, scopes);

  let partial = false;
  let m = matcherFor(db, query, phrases, "AND");
  const countBooks = () =>
    db.all<{ book: number; n: number }>(`SELECT ${m.id} / ${ID_SPAN} AS book, COUNT(*) AS n FROM ${scoped(m)} GROUP BY book`, m.params);
  let counts = countBooks();
  if (counts.length === 0 && phrases.length > 1) {
    partial = true;
    m = matcherFor(db, query, phrases, "OR");
    counts = countBooks();
  }
  if (counts.length === 0) return EMPTY;

  const best = db.all<{ id: number }>(
    `SELECT ${m.id} AS id FROM ${scoped(m)} ORDER BY ${m.ranked ? "search_fts.rank" : m.id} LIMIT ${RANKED}`,
    m.params,
  );
  const picked = new Map<number, number[]>();
  for (const r of best) {
    const id = Number(r.id);
    const book = Math.floor(id / ID_SPAN);
    const list = picked.get(book);
    if (!list) picked.set(book, [id]);
    else if (list.length < perBook) list.push(id);
  }
  const countOf = new Map(counts.map((c) => [Number(c.book), Number(c.n)]));
  // Books whose matches all ranked below the cut still belong in the list.
  const rest = [...countOf].filter(([b]) => !picked.has(b)).sort((a, b) => b[1] - a[1]).map(([b]) => b);
  const order = [...picked.keys(), ...rest].slice(0, maxBooks);
  const scopeOf = new Map(scopes.map((s) => [s.bookId, s]));
  for (const book of order) {
    if (!picked.has(book)) picked.set(book, bookMatchIds(db, m, scopeOf.get(book)!, perBook));
  }
  const hits = readHits(db, order.flatMap((b) => picked.get(b)!), phraseRegex(phrases, !m.ranked), scopeOf);
  return {
    books: order.map((bookId) => ({
      bookId,
      count: countOf.get(bookId) ?? 0,
      hits: picked.get(bookId)!.map((id) => hits.get(id)).filter((h): h is RawHit => !!h),
    })),
    total: counts.reduce((n, c) => n + Number(c.n), 0),
    matchedBooks: counts.length,
    partial,
  };
}

function bookMatchIds(db: SqlDb, m: Matcher, s: IdRange, limit: number): number[] {
  return db
    .all<{ id: number }>(`SELECT ${m.id} AS id FROM ${m.from} WHERE ${m.where} AND ${m.id} BETWEEN ? AND ? ORDER BY ${m.id} LIMIT ?`, [...m.params, s.lo, s.hi, limit])
    .map((r) => Number(r.id));
}

/** Every match in one book, in reading order. Falls back to some of the words like `searchLibrary`. */
export function searchOneBook(db: SqlDb, query: string, scope: BookScope, partial: boolean, limit = 300): RawHit[] {
  const phrases = parseQuery(query);
  if (phrases.length === 0 || scope.hi < scope.lo) return [];
  const m = matcherFor(db, query, phrases, partial ? "OR" : "AND");
  const ids = bookMatchIds(db, m, scope, limit);
  const hits = readHits(db, ids, phraseRegex(phrases, !m.ranked), new Map([[scope.bookId, scope]]));
  return ids.map((id) => hits.get(id)).filter((h): h is RawHit => !!h);
}
