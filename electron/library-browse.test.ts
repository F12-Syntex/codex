/** Sorting, filtering, remembered shelf preferences and in-memory shelf moves. */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addedMs, continueReading, filterItems, NO_FILTERS, parseShelfPrefs, shelfFacets, sortItems,
  type BrowseContext, type BrowseItem, type SortDir, type SortField,
} from "./shared/library/browse";
import { planVolumes } from "./shared/library/volumes";
import { patchShelves, viewInSection, type Shelves } from "./shared/library/shelves";

const item = (id: number, title: string, x: Partial<BrowseItem> = {}): BrowseItem => ({
  id, title, author: "Ann", format: "EPUB", filePath: `/b/${id}`, view: "bookshelf", size: 0, addedAt: "", ...x,
});
const items = [
  item(1, "Vol. 10", { author: "Bea", size: 10, addedAt: "2026-01-02 03:04:05" }),
  item(2, "Vol. 2", { author: "Unknown", size: 30, addedAt: "2026-01-05T00:00:00.000Z", format: "PDF" }),
  item(3, "élan", { author: "ann", size: 20, addedAt: "2025-12-31 00:00:00" }),
  item(4, "Zed", { view: "finished" }),
];
const progress: Record<number, number> = { 1: 40, 2: 5, 4: 99 };
const lastRead: Record<number, number> = { 1: 100, 2: 200, 4: 300 };
const series: Record<number, { name: string; number: number | null }> = { 1: { name: "Vol", number: 10 }, 2: { name: "Vol", number: 2 }, 3: { name: "Alps", number: null } };
const ctx: BrowseContext = {
  progress: (i) => progress[i.id] ?? null,
  lastRead: (i) => lastRead[i.id],
  finished: () => false,
  genres: (i) => (i.id === 1 ? ["Fantasy", "Horror"] : i.id === 3 ? ["fantasy"] : []),
  series: (i) => series[i.id],
};
const order = (f: SortField, d: SortDir) => sortItems(items, f, d, ctx).map((i) => i.id);

test("addedMs reads SQLite (UTC) and ISO dates", () => {
  assert.equal(addedMs("2026-01-02 03:04:05"), Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(addedMs("2026-01-02T03:04:05.000Z"), Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(addedMs("nonsense"), 0);
  assert.equal(addedMs(undefined), 0);
});

test("sort: natural titles, both directions, missing values always last", () => {
  assert.deepEqual(order("title", "asc"), [3, 2, 1, 4]);
  assert.deepEqual(order("title", "desc"), [4, 1, 2, 3]);
  assert.deepEqual(order("author", "asc"), [3, 4, 1, 2], "Unknown author last");
  assert.deepEqual(order("author", "desc"), [1, 3, 4, 2], "Unknown author still last");
  assert.deepEqual(order("added", "desc"), [2, 1, 3, 4]);
  assert.deepEqual(order("added", "asc"), [3, 1, 2, 4]);
  assert.deepEqual(order("lastRead", "desc"), [4, 2, 1, 3]);
  assert.deepEqual(order("lastRead", "asc"), [1, 2, 4, 3]);
  assert.deepEqual(order("progress", "desc"), [4, 1, 2, 3], "a finished shelf counts as 100%");
  assert.deepEqual(order("size", "asc"), [1, 3, 2, 4]);
  assert.deepEqual(order("series", "asc"), [3, 2, 1, 4], "volumes in order");
  assert.deepEqual(order("series", "desc"), [2, 1, 3, 4], "volumes still read 2, 10");
});

test("filter: OR inside a group, AND between groups, case-insensitive", () => {
  const f = (x: Partial<typeof NO_FILTERS>) => filterItems(items, { ...NO_FILTERS, ...x }, ctx).map((i) => i.id);
  assert.deepEqual(f({}), [1, 2, 3, 4]);
  assert.deepEqual(f({ states: ["unread"] }), [3]);
  assert.deepEqual(f({ states: ["started", "finished"] }), [1, 2, 4]);
  assert.deepEqual(f({ genres: ["Fantasy"] }), [1, 3]);
  assert.deepEqual(f({ genres: ["Fantasy"], authors: ["Ann"] }), [3]);
  assert.deepEqual(f({ formats: ["PDF"], states: ["finished"] }), []);
});

test("facets: counts merge spellings; genres most common first", () => {
  const x = shelfFacets(items, ctx);
  assert.deepEqual(x.genres, [{ value: "Fantasy", count: 2 }, { value: "Horror", count: 1 }]);
  assert.deepEqual(x.authors.map((a) => `${a.value}:${a.count}`), ["ann:2", "Bea:1", "Unknown:1"]);
  assert.deepEqual(x.states.map((s) => s.count), [1, 2, 1]);
});

test("continue reading: started books only, last read first", () => {
  assert.deepEqual(continueReading(items, ctx).map((i) => i.id), [2, 1]);
  assert.deepEqual(continueReading(items, { ...ctx, finished: (i) => i.id === 2 }).map((i) => i.id), [1]);
});

test("shelf preferences survive a round trip and bad data", () => {
  const prefs = { "books:bookshelf": { sortField: "size" as const, sortDir: "asc" as const, filters: { ...NO_FILTERS, states: ["unread" as const], authors: ["Ann"] } } };
  assert.deepEqual(parseShelfPrefs(JSON.stringify(prefs)), prefs);
  assert.deepEqual(parseShelfPrefs("{oops"), {});
  assert.deepEqual(parseShelfPrefs("[]"), {});
  assert.deepEqual(parseShelfPrefs('{"a":{"sortField":"lastRead","sortDir":"up","filters":{"states":["nope",3],"genres":"x"}},"b":7}'), {
    a: { sortField: "lastRead", sortDir: "desc", filters: NO_FILTERS },
  });
});

test("patchShelves: an item is never on zero shelves, and unknown ids change nothing", () => {
  const lib: Shelves<BrowseItem> = { books: { bookshelf: [items[0], items[1]] }, comic: { series: [] } };
  const moved = patchShelves(lib, [{ id: 1, section: "comic", view: "series" }]);
  assert.deepEqual(moved.books.bookshelf!.map((i) => i.id), [2]);
  assert.deepEqual(moved.comic.series!.map((i) => [i.id, i.view]), [[1, "series"]]);
  assert.equal(lib.books.bookshelf!.length, 2, "input untouched");
  assert.equal(patchShelves(lib, [{ id: 99, view: "reading" }]), lib);
  assert.equal(patchShelves(patchShelves(lib, [{ id: 2, author: "New" }]), []).books.bookshelf![1].author, "New");
  const dropped = patchShelves(lib, [{ id: 1, view: "dropped" }]);
  assert.equal(dropped.books.dropped![0].id, 1, "a shelf this build doesn't list is tolerated");
});

test("viewInSection maps finished and default shelves", () => {
  assert.equal(viewInSection("finished", "comic"), "completed");
  assert.equal(viewInSection("series", "books"), "bookshelf");
  assert.equal(viewInSection("read-later", "comic"), "read-later");
});

test("planVolumes: in order, from titles, or unchanged", () => {
  const vols = [item(1, "Saga Vol. 3"), item(2, "Saga: Special"), item(3, "Saga Vol. 1")];
  const now = (fp: string) => (fp === "/b/2" ? 9 : null);
  assert.deepEqual(planVolumes(vols, "order", 4, now), { 1: 4, 2: 5, 3: 6 });
  assert.deepEqual(planVolumes(vols, "titles", 1, now), { 1: 3, 2: 9, 3: 1 });
  assert.deepEqual(planVolumes(vols, "keep", 1, now), { 1: null, 2: 9, 3: null });
});
