/**
 * Search inside books: query parsing, snippets, library-wide matching with the spoiler limit on both
 * backends (LIKE on sql.js, FTS5 on node:sqlite), background indexing and search-as-you-type.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openNodeSqliteDb } from "./db/nodesqlite";
import { openSqlJsDb } from "./db/sqljs";
import type { SqlDb } from "./db/sql";
import { AREA_MIGRATIONS, runMigrations } from "./db/migrate";
import { knowledgeMigrations } from "./knowledge/schema";
import { getFrontier, recordPosition } from "./knowledge/frontier";
import { ID_SPAN, ensureIndexed, searchBackend } from "./knowledge/search";
import { searchLibrary, searchOneBook } from "./search/library";
import { fold, ftsQuery, parseQuery, phraseRegex, snippetOf } from "./search/query";
import { SearchService } from "./search/service";
import type { SearchEngine } from "./search/worker-client";
import { fakeBooks, makeSourceChapter } from "./ai/testing";
import type { SourceChapter } from "./shared/pipeline/types";

const silent = () => {};

const KEEPER = [
  makeSourceChapter(0, ["The lighthouse keeper lit the lamp.", "Mara watched the harbour."], "One"),
  makeSourceChapter(1, ["A storm rolled over the harbour.", "Mara ran to the lighthouse."], "Two"),
  makeSourceChapter(2, ["Mara found the letter.", "It named the traitor: the harbour master."], "Three"),
];
const CAFE = [makeSourceChapter(0, ["The café faced the harbour.", "Nobody's lamp was lit."], "Arrival"), makeSourceChapter(1, ["The traitor paid for coffee."], "The Bill")];
const FILES: Record<string, SourceChapter[]> = { "/a.epub": KEEPER, "/b.epub": CAFE };

async function backends(): Promise<[string, SqlDb][]> {
  const out: [string, SqlDb][] = [["like", await openSqlJsDb()]];
  const node = openNodeSqliteDb();
  if (node) out.push(["fts5", node]);
  for (const [, db] of out) {
    db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, filePath TEXT, title TEXT, author TEXT, format TEXT, section TEXT, view TEXT)");
    assert.deepEqual(runMigrations(db, AREA_MIGRATIONS, silent).errors, []);
  }
  return out;
}

const addItem = (db: SqlDb, fp: string, view = "bookshelf", format = "EPUB") =>
  db.run("INSERT INTO items (filePath, title, author, format, section, view) VALUES (?, ?, 'Author', ?, 'books', ?)", [fp, `Title ${fp}`, format, view]);

interface Harness { svc: SearchService; parsed: string[]; sig: Record<string, number>; files: Record<string, SourceChapter[]> }

function harness(db: SqlDb, over: Partial<SearchEngine> = {}): Harness {
  const parsed: string[] = [];
  const sig: Record<string, number> = {};
  const files = { ...FILES };
  const engine: SearchEngine = {
    parse: async (fp) => {
      parsed.push(fp);
      return fakeBooks(files).getBook(fp);
    },
    search: async (q, scopes) => searchLibrary(db, q, scopes),
    book: async (q, scope, partial) => searchOneBook(db, q, scope, partial),
    ...over,
  };
  const svc = new SearchService({
    db, engine, restMs: 0,
    frontierOf: (fp) => getFrontier(db, fp),
    stat: async (fp) => (fp.startsWith("/gone") ? null : { mtimeMs: sig[fp] ?? 1, size: 1 }),
  });
  return { svc, parsed, sig, files };
}

test("query: words, quoted phrases, and a prefix only on the word being typed", () => {
  assert.deepEqual(parseQuery('Mara "harbour master" ligh'), [
    { tokens: ["mara"], prefix: false },
    { tokens: ["harbour", "master"], prefix: false },
    { tokens: ["ligh"], prefix: true },
  ]);
  assert.deepEqual(parseQuery("light ")[0].prefix, false, "a finished word is exact");
  assert.deepEqual(parseQuery("li")[0].prefix, false, "too short to be useful");
  assert.deepEqual(parseQuery('“the harbour ma'), [{ tokens: ["the", "harbour", "ma"], prefix: false }]);
  assert.deepEqual(parseQuery("Mara's -- * ) OR")[0], { tokens: ["mara", "s"], prefix: false });
  assert.deepEqual(parseQuery(' -- "" * '), []);
  assert.equal(ftsQuery(parseQuery('NEAR( "a b" col:lamp'), "AND"), '"near" AND "a b" AND "col lamp" *');
});

test("snippet: marks matches in the original text, accents and case included", () => {
  assert.equal(fold("Élan—ÇA").length, "Élan—ÇA".length);
  const parts = snippetOf("The Café was shut.", phraseRegex(parseQuery("cafe ")));
  assert.deepEqual(parts, [{ text: "The " }, { text: "Café", hit: true }, { text: " was shut." }]);
  const long = `${"filler words here ".repeat(40)}the lamp went out ${"and more text ".repeat(40)}`;
  const s = snippetOf(long, phraseRegex(parseQuery("lamp ")), 120);
  assert.equal(s.find((p) => p.hit)?.text, "lamp");
  assert.ok(s.map((p) => p.text).join("").length <= 124);
  assert.ok(s[0].text.startsWith("…") && s[s.length - 1].text.endsWith("…"));
  assert.deepEqual(snippetOf("a sealed letter, sealed", phraseRegex(parseQuery("sealed letter "))).filter((p) => p.hit).map((p) => p.text), ["sealed letter", "sealed"]);
  // "lamp" doesn't light up inside "lamplight" unless it is still being typed.
  assert.equal(snippetOf("lamplight", phraseRegex(parseQuery("lamp "))).some((p) => p.hit), false);
  assert.equal(snippetOf("lamplight", phraseRegex(parseQuery("lamp")))[0].text, "lamplight");
});

test("library: results never reach past what was read, unless asked", async () => {
  for (const [name, db] of await backends()) {
    assert.equal(searchBackend(db), name);
    addItem(db, "/a.epub");
    addItem(db, "/b.epub");
    const { svc } = harness(db);
    await svc.sync();

    // Nothing read: nothing found, and nothing hinted at.
    const none = (await svc.search({ query: "harbour" }))!;
    assert.deepEqual([none.books.length, none.total, none.searchedBooks], [0, 0, 0], name);

    // Chapter 1 finished, one paragraph into chapter 2.
    recordPosition(db, "/a.epub", { chapterIndex: 0, atChapterEnd: true, via: "page" });
    recordPosition(db, "/a.epub", { chapterIndex: 1, paraId: KEEPER[1].paras[0].id, atChapterEnd: false, via: "page" });
    const read = (await svc.search({ query: "harbour" }))!;
    assert.deepEqual(read.books.map((b) => [b.filePath, b.count]), [["/a.epub", 2]], name);
    assert.ok(read.books[0].hits.every((h) => !h.unread));
    assert.equal((await svc.search({ query: "traitor" }))!.total, 0, name);
    assert.equal((await svc.searchInBook("/a.epub", { query: "harbour" })).length, 2);

    // Asked for: found and marked.
    const all = (await svc.search({ query: "traitor", includeUnread: true }))!;
    assert.deepEqual(all.books.map((b) => b.filePath).sort(), ["/a.epub", "/b.epub"], name);
    assert.ok(all.books.every((b) => b.hits.every((h) => h.unread)));
    const hits = await svc.searchInBook("/a.epub", { query: "harbour", includeUnread: true });
    assert.deepEqual(hits.map((h) => [h.chapterTitle, h.chapterId, h.unread]), [["One", "c0", false], ["Two", "c1", false], ["Three", "c2", true]], name);

    // The Finished shelf counts as read.
    db.run("UPDATE items SET view = 'finished' WHERE filePath = '/b.epub'");
    const fin = (await svc.search({ query: "traitor" }))!;
    assert.deepEqual(fin.books.map((b) => [b.filePath, b.hits[0].unread]), [["/b.epub", false]], name);
    db.close();
  }
});

test("library: all words first, then some of them; phrases and prefixes", async () => {
  for (const [name, db] of await backends()) {
    addItem(db, "/a.epub", "finished");
    addItem(db, "/b.epub", "finished");
    const { svc } = harness(db);
    await svc.sync();
    const q = async (query: string) => (await svc.search({ query }))!;

    const both = await q("mara harbour ");
    assert.deepEqual([both.partial, both.total], [false, 1], name);
    const some = await q("mara coffee ");
    assert.deepEqual([some.partial, some.matchedBooks, some.total], [true, 2, 4], name);
    assert.equal((await svc.searchInBook("/a.epub", { query: "mara coffee ", partial: true })).length, 3, name);
    assert.equal((await q('"harbour master"')).total, 1, name);
    assert.equal((await q("lighth")).total, 2, name);
    assert.equal((await q("zebulon")).total, 0, name);
    assert.equal((await q("  ")).total, 0, name);
    if (name === "fts5") assert.equal((await q("cafe")).books[0].filePath, "/b.epub");
    db.close();
  }
});

test("library: finds words in Korean, Russian, Greek, Japanese and accented Latin", async () => {
  for (const [name, db] of await backends()) {
    addItem(db, "/w.epub", "finished");
    const h = harness(db);
    h.files["/w.epub"] = [makeSourceChapter(0, ["그는 한국 사람이다.", "Мой чай остыл.", "Ο άνθρωπος έφυγε.", "彼は学校がある町に住む。", "Señor Núñez left."])];
    await h.svc.sync();
    for (const [query, hit] of [["한국", "한국"], ["чай ", "чай"], ["άνθρωπος ", "άνθρωπος"], ["学校が", "学校が"], ["Núñez ", "Núñez"], ["Nu\u0301n\u0303ez ", "Núñez"]]) {
      if (name === "like" && /n/i.test(query)) continue; // LIKE doesn't fold accents
      const r = (await h.svc.search({ query }))!;
      assert.equal(r.total, 1, `${name} ${query}`);
      assert.equal(r.books[0].hits[0].snippet.find((p) => p.hit)?.text, hit, `${name} ${query}`);
    }
    db.close();
  }
});

test("index: files are checked again after a while, though the library list is the same", async () => {
  const [[, db]] = await backends();
  addItem(db, "/a.epub", "finished");
  const h = harness(db);
  await h.svc.sync();
  h.sig["/a.epub"] = 2;
  h.files["/a.epub"] = [makeSourceChapter(0, ["A fleet arrived."])];
  h.svc.syncIfDue();
  assert.equal(h.svc.status().running, false, "checked just now");
  const now = Date.now;
  Date.now = () => now() + 11 * 60_000;
  try {
    h.svc.syncIfDue();
  } finally {
    Date.now = now;
  }
  await h.svc.sync();
  assert.equal((await h.svc.search({ query: "fleet" }))!.total, 1);
  db.close();
});

test("index: unchanged files aren't parsed again; changed, removed and unreadable ones are handled", async () => {
  for (const [name, db] of await backends()) {
    addItem(db, "/a.epub", "finished");
    addItem(db, "/b.epub", "finished");
    addItem(db, "/broken.epub");
    addItem(db, "/gone.epub");
    addItem(db, "/pics.cbz", "series", "CBZ");
    const h = harness(db);
    const warn = console.warn;
    console.warn = silent;
    try {
      await h.svc.sync();
      assert.deepEqual(h.parsed.sort(), ["/a.epub", "/b.epub", "/broken.epub"], name);
      assert.deepEqual(h.svc.status(), { total: 4, indexed: 2, skipped: 1, running: false }, name);
      h.parsed.length = 0;
      await h.svc.sync();
      assert.deepEqual(h.parsed, [], name);

      h.files["/a.epub"] = [makeSourceChapter(0, ["A fleet arrived."])];
      h.sig["/a.epub"] = 2;
      db.run("DELETE FROM items WHERE filePath = '/b.epub'");
      await h.svc.sync();
      assert.deepEqual(h.parsed, ["/a.epub"], name);
      // A file that couldn't be read gets another try after a restart.
      const next = harness(db);
      next.files["/a.epub"] = h.files["/a.epub"];
      next.sig["/a.epub"] = 2;
      await next.svc.sync();
      assert.deepEqual(next.parsed, ["/broken.epub"], name);
    } finally {
      console.warn = warn;
    }
    assert.equal((await h.svc.search({ query: "fleet" }))!.total, 1, name);
    assert.equal((await h.svc.search({ query: "harbour" }))!.total, 0, name);
    // Replaced and removed text is really gone, also from the FTS index.
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM search_paras")!.n, 1, name);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM search_books")!.n, 1, name);
    if (name === "fts5") {
      assert.equal(db.all("SELECT rowid FROM search_fts WHERE search_fts MATCH 'harbour'").length, 0);
      db.exec("INSERT INTO search_fts (search_fts, rank) VALUES ('integrity-check', 1)");
    }
    db.close();
  }
});

test("index: a build cut off half way is never searched and is cleaned up", async () => {
  for (const [name, db] of await backends()) {
    addItem(db, "/a.epub", "finished");
    db.run("INSERT INTO search_books (id, file_path, source_key, ready, indexed_at) VALUES (7, '/a.epub', 'x', 0, 0)");
    db.run("INSERT INTO search_paras (id, para_id, text) VALUES (?, 'p', 'half a zeppelin')", [7 * ID_SPAN]);
    if (name === "fts5") db.run("INSERT INTO search_fts (rowid, text) VALUES (?, 'half a zeppelin')", [7 * ID_SPAN]);
    const { svc } = harness(db);
    assert.equal((await svc.search({ query: "zeppelin", includeUnread: true }))!.total, 0, name);
    await svc.sync();
    assert.equal(db.get("SELECT 1 FROM search_books WHERE id = 7"), undefined, name);
    assert.equal((await svc.search({ query: "lamp" }))!.total, 1, name);
    db.close();
  }
});

test("search as you type: of the searches waiting, only the newest runs", async () => {
  const [[, db]] = await backends();
  addItem(db, "/a.epub", "finished");
  const ran: string[] = [];
  let release = () => {};
  const { svc } = harness(db, {
    search: async (q) => {
      ran.push(q);
      if (q === "l") await new Promise<void>((r) => (release = r));
      return { books: [], total: 0, matchedBooks: 0, partial: false };
    },
  });
  const all = [svc.search({ query: "l" }), svc.search({ query: "la" }), svc.search({ query: "lam" })];
  await new Promise((r) => setImmediate(r));
  release();
  const [a, b, c] = await Promise.all(all);
  assert.ok(a && !b && c);
  assert.deepEqual(ran, ["l", "lam"]);
  db.close();
});

test("migration: replaces the old search tables whichever kind they were", async () => {
  const db = await openSqlJsDb();
  runMigrations(db, [{ area: "knowledge", migrations: knowledgeMigrations }], silent);
  assert.ok(db.get("SELECT 1 FROM sqlite_master WHERE name = 'book_text'"));
  assert.deepEqual(runMigrations(db, AREA_MIGRATIONS, silent).errors, []);
  assert.equal(db.get("SELECT 1 FROM sqlite_master WHERE name IN ('book_text', 'book_fts', 'book_fts_state')"), undefined);
  await ensureIndexed(db, "/a.epub", fakeBooks(FILES));
  db.close();
});

test("library: a contents page at the front is not searched, and later pages still are", async () => {
  for (const [name, db] of await backends()) {
    const h = harness(db);
    h.files["/toc.epub"] = [makeSourceChapter(0, ["The Lantern Stair"], "Table of Contents"), makeSourceChapter(1, ["She climbed the lantern stair."], "The Lantern Stair")];
    addItem(db, "/toc.epub");
    await h.svc.sync();
    const r = (await h.svc.search({ query: "lantern", includeUnread: true }))!;
    assert.equal(r.total, 1, name);
  }
});
