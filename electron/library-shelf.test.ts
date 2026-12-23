/** Ratings, finish dates, collections (rules + store) and the Home rows. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openSqlJsDb } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import type { SqlDb } from "./db/sql";
import { libraryMigrations } from "./library/schema";
import { ShelfStore } from "./library/shelf-store";
import {
  collectionPaths, matchesCollection, matchesRule, normalizeRating, normalizeRules, parseDbTime, shelfOf, viewOf,
  type BookFacts, type CollectionRule,
} from "./shared/library/collections";
import { buildHome, continueReading, nextInSeries, recentlyAdded, type HomeBook } from "./shared/library/home";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 23);

/** The legacy tables the migration builds on, then library v1 + v2. */
async function appDb(seed?: (db: SqlDb) => void): Promise<SqlDb> {
  const db = await openSqlJsDb();
  db.exec(`
    CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, filePath TEXT UNIQUE NOT NULL, view TEXT NOT NULL);
    CREATE TABLE reading_activity (id INTEGER PRIMARY KEY, filePath TEXT NOT NULL, timestamp TEXT);
  `);
  seed?.(db);
  assert.deepEqual(runMigrations(db, [{ area: "library", migrations: libraryMigrations }], () => {}).errors, []);
  return db;
}

const facts = (over: Partial<BookFacts> = {}): BookFacts => ({
  filePath: "/a", title: "Dune", author: "Frank Herbert", format: "EPUB", section: "books", shelf: "library",
  genres: ["Science Fiction"], progress: 0, addedAt: NOW - 3 * DAY, ...over,
});
let nextId = 1;
const home = (filePath: string, over: Partial<HomeBook> = {}): HomeBook => ({
  ...facts({ filePath }), id: nextId++, started: false, ...over,
});
const rule = (field: CollectionRule["field"], op: CollectionRule["op"], value?: string | number): CollectionRule => ({
  field, op, ...(value !== undefined ? { value } : {}),
});

// ── Finish dates ───────────────────────────────────────────────────────────

test("finishing a book records the date; leaving Finished keeps it and the rating", async () => {
  const db = await appDb((d) => d.run("INSERT INTO items (title, filePath, view) VALUES ('A', '/a', 'reading'), ('B', '/b', 'series')"));
  const store = new ShelfStore(db);
  store.set("/a", { rating: 4.5 });
  const before = Date.now() - 1000;
  db.run("UPDATE items SET view = 'finished' WHERE filePath = '/a'");
  db.run("UPDATE items SET view = 'completed' WHERE filePath = '/b'");
  const a = store.get("/a");
  assert.equal(a.rating, 4.5);
  assert.ok(a.finishedAt! >= before && a.finishedAt! <= Date.now());
  assert.ok(store.get("/b").finishedAt);

  store.set("/a", { finishedAt: NOW });
  db.run("UPDATE items SET view = 'completed' WHERE filePath = '/a'"); // books → comics: still finished
  assert.equal(store.get("/a").finishedAt, NOW, "an edited date survives a section change");
  db.run("UPDATE items SET view = 'reading' WHERE filePath = '/a'");
  assert.equal(store.get("/a").finishedAt, NOW);
  db.run("UPDATE items SET title = 'A2' WHERE filePath = '/b'");
});

test("migration dates already finished books by their last page turn, and only those", async () => {
  const db = await appDb((d) => {
    d.run("INSERT INTO items (title, filePath, view) VALUES ('A', '/a', 'finished'), ('B', '/b', 'reading'), ('C', '/c', 'finished')");
    d.run("INSERT INTO reading_activity (filePath, timestamp) VALUES ('/a', '2026-01-02 03:04:05'), ('/a', '2026-02-02 03:04:05'), ('/b', '2026-03-01 00:00:00')");
  });
  const o = new ShelfStore(db).overview();
  assert.equal(o["/a"].finishedAt, Date.UTC(2026, 1, 2, 3, 4, 5));
  assert.deepEqual(o["/b"], { lastReadAt: Date.UTC(2026, 2, 1) });
  assert.equal(o["/c"], undefined, "no reading history: no invented date");
});

test("ratings clamp to half stars and clear with null", async () => {
  assert.equal(normalizeRating(3.3), 3.5);
  assert.equal(normalizeRating(9), 5);
  assert.equal(normalizeRating(0), null);
  assert.equal(normalizeRating("4"), null);
  const store = new ShelfStore(await appDb());
  assert.deepEqual(store.set("/a", { rating: 4, finishedAt: NOW }), { rating: 4, finishedAt: NOW });
  assert.deepEqual(store.set("/a", { rating: null }), { finishedAt: NOW });
  assert.deepEqual(store.set("/a", { finishedAt: null }), {});
});

// ── Rules ──────────────────────────────────────────────────────────────────

test("text, genre and choice rules ignore case", () => {
  const b = facts({ series: "Dune Saga" });
  const yes = (r: CollectionRule) => assert.equal(matchesRule(b, r, NOW), true, JSON.stringify(r));
  const no = (r: CollectionRule) => assert.equal(matchesRule(b, r, NOW), false, JSON.stringify(r));
  yes(rule("genre", "is", "science fiction"));
  no(rule("genre", "isNot", "Science Fiction"));
  yes(rule("genre", "isSet"));
  yes(rule("author", "contains", "HERBERT"));
  no(rule("author", "is", "Herbert"));
  yes(rule("series", "isSet"));
  yes(rule("format", "is", "EPUB"));
  yes(rule("type", "is", "books"));
  no(rule("shelf", "is", "dropped"));
});

test("unrated and unfinished books never match rating or finished ranges", () => {
  const b = facts();
  assert.equal(matchesRule(b, rule("rating", "atMost", 2), NOW), false);
  assert.equal(matchesRule(b, rule("rating", "isNotSet"), NOW), true);
  assert.equal(matchesRule(b, rule("finished", "notInLast", 30), NOW), false);
  assert.equal(matchesRule(b, rule("finished", "isNotSet"), NOW), true);
  assert.equal(matchesRule(facts({ rating: 4 }), rule("rating", "atLeast", 4), NOW), true);
  assert.equal(matchesRule(facts({ finishedAt: NOW - 10 * DAY }), rule("finished", "inLast", 30), NOW), true);
  assert.equal(matchesRule(b, rule("added", "inLast", 2), NOW), false);
  assert.equal(matchesRule(b, rule("added", "notInLast", 2), NOW), true);
});

test("all / any, and a smart collection without rules is empty", () => {
  const rules = [rule("genre", "is", "Science Fiction"), rule("rating", "atLeast", 4)];
  assert.equal(matchesCollection(facts(), "all", rules, NOW), false);
  assert.equal(matchesCollection(facts(), "any", rules, NOW), true);
  assert.equal(matchesCollection(facts(), "all", [], NOW), false);
});

test("normalizeRules drops incomplete and unknown rules and cleans values", () => {
  assert.deepEqual(
    normalizeRules([
      rule("author", "contains", "  Le Guin "), rule("author", "contains", " "), rule("genre", "atLeast", 3),
      rule("format", "is", "DOCX"), rule("rating", "atLeast", 4.2), rule("progress", "atMost", 140), rule("added", "inLast", 0),
      { field: "toString", op: "is", value: "x" }, null, rule("series", "isNotSet", "ignored"),
    ]),
    [rule("author", "contains", "Le Guin"), rule("rating", "atLeast", 4), rule("progress", "atMost", 100), rule("series", "isNotSet")],
  );
  assert.deepEqual(normalizeRules("nope"), []);
});

test("shelf names map both ways per section; times parse as UTC", () => {
  assert.equal(shelfOf("completed"), "finished");
  assert.equal(shelfOf("series"), "library");
  assert.equal(viewOf("finished", "comic"), "completed");
  assert.equal(viewOf("library", "books"), "bookshelf");
  assert.equal(viewOf("dropped", "comic"), "dropped");
  assert.equal(parseDbTime("2026-01-02 03:04:05"), Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(parseDbTime("2026-01-02T03:04:05.000Z"), Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(parseDbTime("garbage"), null);
});

// ── Collections store ──────────────────────────────────────────────────────

test("manual collections keep added order, dedupe, rename and delete", async () => {
  let t = 1;
  const store = new ShelfStore(await appDb(), () => t++);
  const c = store.save({ name: "  Comfort   reads ", kind: "manual" });
  assert.equal(c.name, "Comfort reads");
  store.setMembers(c.id, ["/z", "/a"], true);
  store.setMembers(c.id, ["/a", "/m"], true);
  assert.deepEqual(store.collection(c.id).filePaths, ["/z", "/a", "/m"]);
  assert.deepEqual(store.setMembers(c.id, ["/a"], false).filePaths, ["/z", "/m"]);
  assert.deepEqual(store.save({ id: c.id, name: "Cosy", kind: "manual" }).filePaths, ["/z", "/m"], "renaming keeps the books");
  assert.deepEqual(collectionPaths(store.collection(c.id), [facts({ filePath: "/m" })], NOW), ["/m"], "missing books are skipped");
  store.remove(c.id);
  assert.deepEqual(store.collections(), []);
  assert.throws(() => store.setMembers(c.id, ["/a"], true), /no longer exists/);
});

test("smart collections store clean rules and refuse empty or hand-picked changes", async () => {
  const store = new ShelfStore(await appDb());
  assert.throws(() => store.save({ name: " ", kind: "manual" }), /name/);
  assert.throws(() => store.save({ name: "X", kind: "smart", rules: [rule("author", "contains", "")] }), /rule/);
  const c = store.save({ name: "Great SF", kind: "smart", match: "any", rules: [rule("rating", "atLeast", 4), rule("author", "is", "")] });
  assert.deepEqual([c.match, c.rules], ["any", [rule("rating", "atLeast", 4)]]);
  assert.throws(() => store.setMembers(c.id, ["/a"], true), /rules/);
  assert.throws(() => store.save({ id: c.id, name: "Great SF", kind: "manual" }), /can't change/);
  assert.deepEqual(collectionPaths(c, [facts(), facts({ filePath: "/b", rating: 5 })], NOW), ["/b"]);
});

// ── Home ───────────────────────────────────────────────────────────────────

test("Continue: started or on Reading, newest first, never finished or dropped", () => {
  const books = [
    home("/old", { started: true, lastReadAt: 100 }),
    home("/new", { started: true, lastReadAt: 900, shelf: "read-later" }),
    home("/shelved", { shelf: "reading" }),
    home("/done", { started: true, lastReadAt: 999, shelf: "finished" }),
    home("/dnf", { started: true, lastReadAt: 998, shelf: "dropped" }),
    home("/untouched"),
  ];
  assert.deepEqual(continueReading(books), ["/new", "/old", "/shelved"]);
});

test("Next in series: lowest unread volume after the last finished one", () => {
  const vol: Record<string, { name: string; number: number | null }> = {
    "/s1": { name: "The Saga", number: 1 }, "/s2": { name: "Saga", number: 2 }, "/s3": { name: "Saga", number: 3 }, "/s4": { name: "Saga", number: 4 },
    "/c3": { name: "Saga", number: 3 }, "/x1": { name: "Solo", number: 1 }, "/x2": { name: "Solo", number: null },
  };
  const of = (fp: string) => vol[fp];
  const base = [
    home("/s4"), home("/s3"), home("/s1", { shelf: "finished", finishedAt: 5 }), home("/s2", { shelf: "finished", finishedAt: 9 }),
    home("/c3", { section: "comic" }), home("/x1", { shelf: "finished" }), home("/x2"), home("/lone"),
  ];
  assert.deepEqual(nextInSeries(base, of), [{ filePath: "/s3", series: "Saga", number: 3, finishedNumber: 2 }]);
  const withS3 = (over: Partial<HomeBook>) => base.map((b) => (b.filePath === "/s3" ? { ...b, ...over } : b));
  assert.deepEqual(nextInSeries(withS3({ started: true }), of), [], "already reading the next one");
  assert.deepEqual(nextInSeries(withS3({ shelf: "dropped" }), of), [], "gave up on the series");
});

test("Recently added: newest first, import order breaks ties; rows are capped", () => {
  const books = [home("/1", { addedAt: 1 }), home("/2", { addedAt: 5 }), home("/3", { addedAt: 5 }), home("/4", { addedAt: null })];
  assert.deepEqual(recentlyAdded(books), ["/3", "/2", "/1", "/4"]);
  assert.equal(buildHome(Array.from({ length: 50 }, (_, i) => home(`/n${i}`)), () => undefined).recentlyAdded.length, 20);
});
