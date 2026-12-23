/** Automatic reading status, live progress events and bulk edits with undo. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openSqlJsDb } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import type { SqlDb } from "./db/sql";
import { libraryMigrations } from "./library/schema";
import { LibraryStore } from "./library/store";
import { LibraryReading } from "./library/reading";
import { LibraryBulk } from "./library/bulk";
import type { LibraryEvent } from "./shared/library/types";

async function setup() {
  const db: SqlDb = await openSqlJsDb();
  db.exec(`
    CREATE TABLE items (id INTEGER PRIMARY KEY, title TEXT, author TEXT, filePath TEXT UNIQUE, section TEXT, view TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE reading_activity (id INTEGER PRIMARY KEY, filePath TEXT, timestamp TEXT);
    INSERT INTO reading_activity (filePath, timestamp) VALUES ('/a', '2026-01-01 00:00:00'), ('/a', '2026-01-02 00:00:00');
    INSERT INTO items VALUES (1, 'A', 'Ann', '/a', 'books', 'bookshelf'), (2, 'B', 'Bea', '/b', 'comic', 'read-later'),
      (3, 'C', 'Cat', '/c', 'books', 'dropped');
  `);
  const r = runMigrations(db, [{ area: "library", migrations: libraryMigrations }], () => {});
  assert.deepEqual(r.errors, []);
  const store = new LibraryStore(db, () => 5000);
  const events: LibraryEvent[] = [];
  let n = 0;
  const reading = new LibraryReading(db, { store, emit: (e) => events.push(e), now: () => 5000, newId: () => `u${++n}` });
  const bulk = new LibraryBulk(db, store, reading, () => `b${++n}`);
  const view = (id: number) => db.get<{ view: string }>("SELECT view FROM items WHERE id = ?", [id])!.view;
  /** What the reader does when a position is saved. */
  const at = (fp: string, chapter: number, total = 5) => {
    const raw = JSON.stringify({ chapter, page: 0, totalPages: 3, totalChapters: total });
    db.run("INSERT OR REPLACE INTO settings VALUES (?, ?)", [`readProgress:${fp}`, raw]);
    reading.progressSaved(fp, raw);
  };
  const move = (id: number, to: string) => {
    reading.manualMove(id, to);
    db.run("UPDATE items SET view = ? WHERE id = ?", [to, id]);
  };
  const lastShelved = () => {
    const e = events.filter((x) => x.type === "shelved").at(-1);
    assert.ok(e && e.type === "shelved");
    return e;
  };
  return { db, store, reading, bulk, events, view, at, move, lastShelved };
}

test("migration backfills the last read time from earlier activity", async () => {
  const { db, store } = await setup();
  db.run("INSERT INTO settings VALUES (?, ?)", ["readProgress:/a", '{"chapter":1,"page":2,"totalChapters":4}']);
  assert.deepEqual(store.readingProgress()["/a"], { chapter: 1, totalChapters: 4, lastReadAt: Date.UTC(2026, 0, 2) });
});

test("opening moves unread, saved-for-later and dropped books to Reading; the end finishes them", async () => {
  const { reading, view, at, events, lastShelved } = await setup();
  for (const [id, fp] of [[1, "/a"], [2, "/b"], [3, "/c"]] as const) {
    reading.opened(fp);
    assert.equal(view(id), "reading");
  }
  assert.equal(lastShelved().reason, "opened");
  at("/a", 4);
  reading.reachedEnd("/a");
  reading.reachedEnd("/b");
  assert.equal(view(1), "finished");
  assert.equal(view(2), "completed", "comics use their own finished shelf");
  const e = events.find((x) => x.type === "progress" && x.filePath === "/a");
  assert.ok(e?.type === "progress" && e.progress.chapter === 4 && e.progress.lastReadAt === 5000);
});

test("a finished book stays finished when reopened and re-read", async () => {
  const { reading, view, at } = await setup();
  reading.opened("/a");
  reading.reachedEnd("/a");
  reading.opened("/a");
  at("/a", 0);
  at("/a", 2);
  assert.equal(view(1), "finished");
});

test("undo puts the book back and the same move doesn't return on its own", async () => {
  const { reading, view, at, lastShelved } = await setup();
  reading.opened("/a");
  assert.deepEqual(reading.undo(lastShelved().undoId), { id: 1, filePath: "/a", section: "books", view: "bookshelf" });
  reading.opened("/a");
  assert.equal(view(1), "bookshelf");
  at("/a", 4);
  reading.reachedEnd("/a");
  assert.equal(view(1), "finished", "finishing is new evidence");
  reading.undo(lastShelved().undoId);
  assert.equal(view(1), "bookshelf");
  reading.reachedEnd("/a");
  assert.equal(view(1), "bookshelf", "still on the last page: no second move");
  assert.equal(reading.undo("nope"), null);
});

test("manual moves win: pulled back from Reading, or taken off Finished", async () => {
  const { reading, view, at, move, lastShelved } = await setup();
  reading.opened("/a");
  const undoId = lastShelved().undoId;
  move(1, "read-later");
  assert.equal(reading.undo(undoId), null, "undo doesn't override a later move");
  reading.opened("/a");
  assert.equal(view(1), "read-later");
  move(1, "reading");
  reading.reachedEnd("/a");
  assert.equal(view(1), "reading", "re-shelved: needs reading from an earlier chapter first");
  at("/a", 1);
  at("/a", 4);
  reading.reachedEnd("/a");
  assert.equal(view(1), "finished");
  move(1, "reading");
  reading.reachedEnd("/a");
  assert.equal(view(1), "reading");
});

test("a book shelved for later (not pulled off Reading) still moves when opened", async () => {
  const { reading, view, at, move } = await setup();
  at("/a", 2);
  move(1, "read-later");
  reading.opened("/a");
  assert.equal(view(1), "reading");
});

test("the setting turns shelf moves off but keeps progress", async () => {
  const { db, reading, store, view, at, events } = await setup();
  db.run("INSERT INTO settings VALUES ('autoReadingStatus', 'false')");
  reading.opened("/a");
  at("/a", 4);
  reading.reachedEnd("/a");
  assert.equal(view(1), "bookshelf");
  assert.equal(store.progressOf("/a")?.finished, true);
  assert.ok(events.every((e) => e.type === "progress"));
});

test("books outside the library and malformed positions are ignored", async () => {
  const { reading, events } = await setup();
  reading.opened("/gone");
  reading.progressSaved("/a", "{bad");
  assert.equal(events.length, 0);
});

test("bulk edit changes only the given fields and undo restores them exactly", async () => {
  const { db, store, bulk, reading, at } = await setup();
  store.applySeries([{ filePath: "/a", name: "Old", number: 7 }]);
  store.applySeries([{ filePath: "/b", name: "Nope", status: "dismissed" }]);
  store.decide("/a", [{ tag: "Horror", kind: "genre" }], "accept");
  store.decide("/a", [{ tag: "Isekai", kind: "trope" }], "accept");
  reading.opened("/a");
  const dump = () => ({
    items: db.all("SELECT * FROM items ORDER BY id"),
    tags: db.all("SELECT * FROM item_tags ORDER BY file_path, tag"),
    series: db.all("SELECT * FROM item_series ORDER BY file_path"),
    dismissed: db.all("SELECT * FROM item_series_dismissed ORDER BY file_path"),
  });
  const before = dump();
  const r = bulk.apply({
    ids: [1, 2, 2, 999], author: "  New   Name ", series: { name: "Nope", numbers: { 1: 1, 2: 2 } },
    addGenres: ["Fantasy", "Fantasy"], removeGenres: ["Horror"], section: "comic", view: "finished",
  });
  assert.deepEqual(r.items, [
    { id: 1, author: "New Name", section: "comic", view: "completed" },
    { id: 2, author: "New Name", section: "comic", view: "completed" },
  ]);
  const o = store.overview();
  assert.deepEqual(o["/a"].genres, ["Fantasy"]);
  assert.deepEqual([o["/a"].series, o["/b"].series], [{ name: "Nope", number: 1 }, { name: "Nope", number: 2 }]);
  at("/a", 1);
  const back = bulk.undo(r.undoId);
  assert.equal(back.length, 2);
  assert.deepEqual(dump(), before);
  assert.equal(store.progressOf("/a")?.lastReadAt, 5000, "reading done in between is kept");
  assert.deepEqual(bulk.undo(r.undoId), []);
});

test("bulk edit: a genre dismissed earlier can be added by hand; bad shelves are rejected", async () => {
  const { store, bulk } = await setup();
  store.decide("/a", [{ tag: "Drama", kind: "genre" }], "dismiss");
  bulk.apply({ ids: [1], addGenres: ["Drama"] });
  assert.deepEqual(store.overview()["/a"].genres, ["Drama"]);
  assert.throws(() => bulk.apply({ ids: [1], view: "attic" }), /unknown shelf/);
});

test("bulk move across sections keeps the equivalent shelf", async () => {
  const { bulk } = await setup();
  assert.equal(bulk.apply({ ids: [1], section: "comic" }).items[0].view, "series");
  assert.equal(bulk.apply({ ids: [2], section: "books" }).items[0].view, "read-later");
});

test("undoing a bulk edit keeps tags, series and shelf holds changed after it", async () => {
  const { db, store, bulk, move } = await setup();
  const tags = () => db.all<{ tag: string }>("SELECT tag FROM item_tags WHERE file_path = '/a' AND status = 'accepted' ORDER BY tag").map((t) => t.tag);
  const series = (fp: string) => db.get<{ name: string }>("SELECT name FROM item_series WHERE file_path = ?", [fp])?.name;
  store.decide("/a", [{ tag: "Horror", kind: "genre" }], "accept");
  store.applySeries([{ filePath: "/a", name: "Old", number: 1 }, { filePath: "/b", name: "Old", number: 2 }]);

  const r = bulk.apply({ ids: [1, 2], series: { name: "Bulk" }, addGenres: ["Drama"], removeGenres: ["Horror"], view: "reading" });
  store.decide("/a", [{ tag: "Added later", kind: "genre" }], "accept");
  store.applySeries([{ filePath: "/a", name: "Newer", number: 3 }]);
  move(1, "read-later");
  bulk.undo(r.undoId);

  assert.deepEqual(tags(), ["Added later", "Horror"]);
  assert.equal(series("/a"), "Newer");
  assert.equal(series("/b"), "Old");
  assert.equal(db.get<{ h: number }>("SELECT hold_open AS h FROM item_reading WHERE file_path = '/a'")!.h, 1, "taken off Reading by hand since");
});

test("undo also puts the finish date back, in both directions", async () => {
  const { db, reading, bulk, lastShelved } = await setup();
  const date = (fp: string) => db.get<{ finished_at: number | null }>("SELECT finished_at FROM item_shelf WHERE file_path = ?", [fp])?.finished_at ?? null;

  reading.opened("/a");
  reading.reachedEnd("/a");
  assert.ok(date("/a"));
  reading.undo(lastShelved().undoId);
  assert.equal(date("/a"), null, "never finished, so no date");

  db.run("UPDATE items SET view = 'completed' WHERE id = 2");
  db.run("UPDATE item_shelf SET finished_at = 123 WHERE file_path = '/b'");
  const off = bulk.apply({ ids: [2], view: "reading" });
  bulk.undo(off.undoId);
  assert.equal(date("/b"), 123, "going back to Finished keeps the original date");

  const on = bulk.apply({ ids: [3], view: "finished" });
  db.run("UPDATE item_shelf SET finished_at = 456 WHERE file_path = '/c'");
  bulk.undo(on.undoId);
  assert.equal(date("/c"), 456, "a date edited since is the user's");
});

test("progress carries the chapter number the reader shows; a contents page has none", async () => {
  const { reading, events } = await setup();
  const place = (extra: object) => {
    reading.progressSaved("/a", JSON.stringify({ chapter: 1, page: 0, totalPages: 9, totalChapters: 15, ...extra }));
    const e = events.at(-1);
    assert.ok(e?.type === "progress");
    return [e.progress.number, e.progress.numbered];
  };
  assert.deepEqual(place({ number: 1, numbered: 14 }), [1, 14]);
  assert.deepEqual(place({ number: null, numbered: 14 }), [null, 14]);
  assert.deepEqual(place({}), [undefined, undefined]);
  assert.deepEqual(place({ number: "x", numbered: 0 }), [undefined, undefined]);
});
