/** Command palette matching and ranking (`shared/library/palette.ts`). */

import { test } from "node:test";
import assert from "node:assert/strict";
import { fold, matchFields, rank, recencyBoost, withinOneEdit } from "./shared/library/palette";

interface Book { id: number; title: string; author: string }
const books: Book[] = [
  { id: 1, title: "Harry Potter and the Goblet of Fire", author: "J. K. Rowling" },
  { id: 2, title: "Dune Messiah", author: "Frank Herbert" },
  { id: 3, title: "Dune", author: "Frank Herbert" },
  { id: 4, title: "The Lord of the Rings", author: "J. R. R. Tolkien" },
  { id: 5, title: "Les Misérables", author: "Victor Hugo" },
  { id: 6, title: "Sand and Dunes", author: "A. Geologist" },
  { id: 7, title: "Dune", author: "Brian Herbert" },
];
const fields = (b: Book) => [{ text: b.title }, { text: b.author, weight: 0.8 }];
const ids = (q: string) => rank(q, books, fields).map((r) => r.item.id);

test("rank: exact, then start of title, then a later word; same titles both stay", () => {
  assert.deepEqual(ids("dune"), [3, 7, 2, 6]);
});

test("rank: words may match different fields, and every word must match", () => {
  assert.deepEqual(ids("dune brian"), [7]);
  assert.deepEqual(ids("herbert messiah"), [2]);
  assert.deepEqual(ids("dune tolkien"), []);
});

test("rank: accents, initials, typos and swapped letters", () => {
  assert.deepEqual(ids("miserables"), [5]);
  assert.equal(ids("lotr")[0], 4);
  assert.deepEqual(ids("hary poter"), [1]);
  assert.deepEqual(ids("tolkein"), [4]);
  assert.deepEqual(ids("hrary"), [1]);
});

test("rank: unrelated letters don't match", () => {
  assert.deepEqual(ids("zzz"), []);
  assert.deepEqual(ids("xqrt"), []);
});

test("rank: boost settles near-ties but can't beat a better kind of match", () => {
  const boosted = rank("dune", books, fields, { boost: (b) => (b.id === 7 || b.id === 6 ? 60 : 0) }).map((r) => r.item.id);
  assert.deepEqual(boosted, [7, 3, 2, 6]);
  assert.equal(rank("dune", books, fields, { limit: 2 }).length, 2);
  const now = Date.UTC(2026, 0, 31);
  assert.equal(recencyBoost(now, now), 60);
  assert.equal(recencyBoost(now - 40 * 86_400_000, now), 0);
  assert.equal(recencyBoost(undefined, now), 0);
});

test("matchFields: highlight ranges point into the original text", () => {
  const m = matchFields("miser hugo", fields(books[4]))!;
  const cut = (text: string, r: [number, number][]) => r.map(([s, e]) => text.slice(s, e));
  assert.deepEqual(cut(books[4].title, m.ranges[0]), ["Misér"]);
  assert.deepEqual(cut(books[4].author, m.ranges[1]), ["Hugo"]);
  assert.equal(fold("Ünïcode").length, 7);
  assert.equal(fold("İstanbul").length, 8);
});

test("matchFields: an empty query matches with no score", () => {
  assert.deepEqual(matchFields("  ", [{ text: "x" }]), { score: 0, ranges: [[]] });
});

test("withinOneEdit", () => {
  assert.ok(withinOneEdit("herbert", "herbret"));
  assert.ok(withinOneEdit("abcd", "abd"));
  assert.ok(withinOneEdit("abcd", "abxd"));
  assert.ok(!withinOneEdit("abcd", "axyd"));
  assert.ok(!withinOneEdit("abcd", "ab"));
});
