/**
 * Find in book: the matcher (shared/find/matcher.ts) and the whole-book scan (book/find.ts).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { BookFinder, MAX_HITS, type FindDeps } from "./book/find";
import { compileFind, snippetOf } from "./shared/find/matcher";
import type { FindRequest } from "./shared/find/types";
import type { Frontier } from "./shared/knowledge/types";
import { EMPTY_LEXICON, makeLexicon } from "./shared/pipeline/lexicon";
import { toBookContentV2 } from "./shared/pipeline/source";
import type { BookContentV2 } from "./shared/pipeline/types";

const found = (q: string, text: string, opts: { matchCase?: boolean; wholeWord?: boolean } = {}) =>
  (compileFind(q, { matchCase: !!opts.matchCase, wholeWord: !!opts.wholeWord })?.all(text) ?? []).map((r) => text.slice(r.start, r.end));

test("matcher: case, accents and quotes", () => {
  assert.deepEqual(found("cafe", "A café, a Cafe, a cafe\u0301."), ["café", "Cafe", "cafe\u0301"]);
  assert.deepEqual(found("CAFÉ", "a cafe"), ["cafe"]);
  assert.deepEqual(found("Cafe", "a café, a Café", { matchCase: true }), ["Café"]);
  assert.deepEqual(found("smorrebrod", "Smørrebrød"), ["Smørrebrød"]);
  assert.deepEqual(found("don't", "don’t Don't don‘t"), ["don’t", "Don't", "don‘t"]);
  assert.deepEqual(found("“don’t”", "\"don't\""), ["\"don't\""]);
  assert.deepEqual(found("\"No", "“No,” she said."), ["“No"]);
  assert.deepEqual(found("well-known", "well‑known, well–known"), ["well‑known", "well–known"]);
  assert.deepEqual(found("wait...", "Wait… wait..."), ["Wait…", "wait..."]);
  assert.deepEqual(found("Straße", "STRAßE straße"), ["STRAßE", "straße"]);
});

test("matcher: whitespace, invisible characters, other scripts, regex characters", () => {
  assert.deepEqual(found("old  lamp", "old\nlamp old\u00a0lamp"), ["old\nlamp", "old\u00a0lamp"]);
  assert.deepEqual(found("harbour", "har\u00adbour"), ["har\u00adbour"]);
  assert.deepEqual(found("が", "かが"), ["が"]);
  assert.deepEqual(found("москва", "Москва"), ["Москва"]);
  assert.deepEqual(found("😀", "a😀b"), ["😀"]);
  assert.deepEqual(found("a.b*(c)", "axb a.b*(c)"), ["a.b*(c)"]);
  assert.deepEqual(found("[x]-^\\", "[x]-^\\"), ["[x]-^\\"]);
  for (const empty of ["", "   ", "\u200b"]) assert.equal(compileFind(empty, { matchCase: false, wholeWord: false }), null);
});

test("matcher: whole words", () => {
  const w = { wholeWord: true };
  assert.deepEqual(found("her", "Her other mother, her.", w), ["Her", "her"]);
  assert.deepEqual(found("ere", "où ère ere éere", w), ["ère", "ere"]);
  assert.deepEqual(found("lamp.", "the lamp.x", w), ["lamp."], "punctuation has no word edge");
  assert.deepEqual(found("a", "a_a a1 a", w), ["a"]);
});

test("matcher: matches don't overlap; limit is respected", () => {
  assert.deepEqual(found("aa", "aaaaa"), ["aa", "aa"]);
  assert.equal(compileFind("a", { matchCase: false, wholeWord: false })!.all("aaaa", 3).length, 3);
});

test("snippet: cut at word edges, one line", () => {
  const text = `${"word ".repeat(20)}the old\nlamp ${"tail ".repeat(40)}end`;
  const at = text.indexOf("lamp");
  const s = snippetOf(text, { start: at, end: at + 4 });
  assert.match(s.before, /^…word (word )+the old $/);
  assert.equal(s.match, "lamp");
  assert.match(s.after, /^ tail( tail)+…$/);
  assert.deepEqual(snippetOf("lamp", { start: 0, end: 4 }), { before: "", match: "lamp", after: "" });
});

const book = (chapters: string[][], titles?: string[]): BookContentV2 => toBookContentV2("/b.epub", {
  isImageBook: false, toc: [],
  chapters: chapters.map((ps, i) => ({ title: titles?.[i] ?? `Chapter ${i + 1}`, paragraphs: ps, htmlParagraphs: ps.map((p) => `<p>${p}</p>`), sourceKey: `c${i}` })),
});
const finder = (b: BookContentV2, over: Partial<FindDeps> = {}) =>
  new BookFinder({ getBook: async () => b, getLexicon: () => EMPTY_LEXICON, getFrontier: () => ({ chapterIndex: 99, mode: "frontier" }), ...over });
const run = (f: BookFinder, req: FindRequest) => f.find(1, "/b.epub", req);

test("find: grouped by chapter, with paragraph anchors; the contents page is skipped", async () => {
  const b = book([["The lamp"], ["A lamp and a lamp", "None", "Lamp"], ["none"], ["lamp"]], ["Table of Contents", "One", "Two", "Three"]);
  const r = await run(finder(b), { query: "lamp" });
  assert.equal(r.total, 4);
  assert.deepEqual(r.groups.map((g) => [g.chapterIndex, g.count]), [[1, 3], [3, 1]]);
  assert.deepEqual(r.groups[0].hits.map((h) => [h.paraIndex, h.nth, h.match]), [[0, 0, "lamp"], [0, 1, "lamp"], [2, 0, "Lamp"]]);
  assert.equal(r.groups[0].hits[2].paraId, b.chapters[1].paras[2].id);
  assert.equal((await run(finder(b), { query: "lamp", matchCase: true })).total, 3);
});

test("find: matches past the reading position are counted, not revealed", async () => {
  const b = book([["lamp one"], ["lamp two", "lamp three", "lamp four"], ["lamp five"]]);
  const at = (f: Frontier) => finder(b, { getFrontier: () => f });
  const mid = { chapterIndex: 0, paraId: b.chapters[1].paras[0].id, mode: "frontier" as const };
  let r = await run(at(mid), { query: "lamp" });
  assert.deepEqual([r.total, r.aheadCount], [2, 3]);
  assert.doesNotMatch(JSON.stringify(r), /three|four|five/);
  assert.deepEqual(r.groups.map((g) => g.chapterIndex), [0, 1]);

  // The open page counts as seen, but not the chapters skipped to get there.
  r = await run(at({ chapterIndex: -1, mode: "frontier" }), { query: "lamp", here: { chapterIndex: 1, paraIndex: 1 } });
  assert.deepEqual([r.groups.map((g) => [g.chapterIndex, g.count]), r.aheadCount], [[[1, 2]], 3]);

  r = await run(at(mid), { query: "lamp", includeAhead: true });
  assert.deepEqual([r.total, r.aheadCount], [5, 0]);
  assert.deepEqual(r.groups.flatMap((g) => g.hits.map((h) => h.ahead)), [false, false, true, true, true]);
  assert.equal((await run(at({ chapterIndex: -1, mode: "off" }), { query: "lamp" })).aheadCount, 0);
});

test("find: searches the text as displayed (word replacements)", async () => {
  const b = book([["The god slept."]]);
  const f = finder(b, { getLexicon: () => makeLexicon([{ from: "god", to: "Ascendant", scope: "display", match: "smart" }]) });
  assert.equal((await run(f, { query: "ascendant" })).total, 1);
  assert.equal((await run(f, { query: "god" })).total, 0);
});

test("find: a full response keeps counting; a chapter can be fetched whole", async () => {
  const b = book([Array(MAX_HITS - 5).fill("lamp"), Array(20).fill("lamp"), ["lamp"]]);
  const r = await run(finder(b), { query: "lamp" });
  assert.equal(r.total, MAX_HITS + 16);
  assert.deepEqual(r.groups.map((g) => [g.count, g.hits.length]), [[MAX_HITS - 5, MAX_HITS - 5], [20, 0], [1, 0]]);
  const one = await run(finder(b), { query: "lamp", chapterIndex: 1 });
  assert.deepEqual(one.groups.map((g) => [g.chapterIndex, g.hits.length]), [[1, 20]]);
});

test("find: a newer search from the same window cancels the running one", async () => {
  const b = book(Array.from({ length: 50 }, () => ["lamp"]));
  let t = 0;
  const f = finder(b, { now: () => (t += 20) }); // every chapter overruns its slice
  const [first, other, second] = await Promise.all([f.find(1, "/b.epub", { query: "l" }), f.find(2, "/b.epub", { query: "lamp" }), f.find(1, "/b.epub", { query: "lamp" })]);
  assert.equal(first.cancelled, true);
  assert.equal(first.total, 0);
  assert.equal(other.total, 50, "another window's search is left alone");
  assert.equal(second.total, 50);
});

test("find: stays fast on a 2,000-chapter web novel", async () => {
  const words = "the young cultivator raised his sword against heaven while old masters of the café whispered “don’t” and qi flowed through eight meridians".split(" ");
  let seed = 7;
  const word = () => words[(seed = (seed * 1103515245 + 12345) & 0x7fffffff) % words.length];
  const b = book(Array.from({ length: 2000 }, (_, c) => Array.from({ length: 45 }, (_, p) =>
    Array.from({ length: 50 }, word).join(" ") + (c % 100 === 0 && p === 0 ? " Moonlit Pavilion" : "."))));
  const chars = b.chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + p.text.length, 0), 0);
  let longest = 0;
  let last = 0;
  const f = finder(b, {
    getFrontier: () => ({ chapterIndex: -1, mode: "off" }),
    now: () => performance.now(),
    yield: async () => { longest = Math.max(longest, performance.now() - last); await new Promise<void>((r) => setImmediate(r)); last = performance.now(); },
  });
  const timings: string[] = [];
  for (const [query, opts, total] of [["moonlit pavilion", {}, 20], ["don't", { wholeWord: true }, null], ["the", {}, null], ["zzz", {}, 0]] as const) {
    const t0 = (last = performance.now());
    const r = await run(f, { query, ...opts });
    const ms = performance.now() - t0;
    timings.push(`${query}: ${Math.round(ms)}ms (${r.total})`);
    if (total !== null) assert.equal(r.total, total);
    assert.ok(ms < 3000, `"${query}" took ${Math.round(ms)}ms`);
  }
  console.log(`${(chars / 1e6).toFixed(1)}M characters: ${timings.join(", ")}; longest slice ${Math.round(longest)}ms`);
  assert.ok(longest < 250, `main was blocked for ${Math.round(longest)}ms`);
});
