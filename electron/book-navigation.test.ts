/** Back/forward history, "Go to" parsing and the image viewer's zoom (shared/find/*). */

import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_HISTORY, goBack, goForward, goToTargets, paraAtFraction, recordJump, type Place } from "./shared/find/navigation";
import { clampView, FIT, fittedSize, MAX_SCALE, zoomAt } from "./shared/find/zoom";

const at = (chapterIndex: number, page = 0, totalPages = 10, paraId: string | null = `p${chapterIndex}-${page}`): Place => ({ chapterIndex, page, totalPages, paraId });

test("history: back and forward retrace jumps", () => {
  let h = recordJump(EMPTY_HISTORY, at(1, 3));
  h = recordJump(h, at(5));
  const b1 = goBack(h, at(8, 2))!;
  assert.deepEqual(b1.to, at(5));
  const b2 = goBack(b1.history, b1.to)!;
  assert.deepEqual(b2.to, at(1, 3));
  assert.equal(goBack(b2.history, b2.to), null);
  const f1 = goForward(b2.history, b2.to)!;
  assert.deepEqual(f1.to, at(5));
  const f2 = goForward(f1.history, f1.to)!;
  assert.deepEqual(f2.to, at(8, 2), "forward returns to where Back was pressed");
  assert.deepEqual(recordJump(f1.history, f1.to).forward, [], "a new jump drops the forward list");
});

test("history: places that wouldn't move are skipped, repeats collapse, length is bounded", () => {
  let h = recordJump(recordJump(EMPTY_HISTORY, at(1)), at(1));
  assert.equal(h.back.length, 1);
  assert.equal(goBack(h, at(1)), null);
  // after a font change the page number means nothing; the paragraph does
  assert.equal(goBack(h, at(1, 4, 20, "p1-0")), null);
  assert.ok(goBack(h, at(1, 0, 20, "other")));
  for (let i = 0; i < 300; i++) h = recordJump(h, at(i));
  assert.equal(h.back.length, 100);
  assert.equal(h.back[99].chapterIndex, 299);
});

test("history: a place that was only looked at stays marked, until it is read", () => {
  const looked = { ...at(5), held: true };
  const h = recordJump(recordJump(EMPTY_HISTORY, at(1)), looked);
  const b = goBack(h, { ...at(8), held: true })!;
  assert.equal(b.to.held, true);
  assert.equal(goBack(b.history, b.to)!.to.held, undefined);
  assert.equal(goForward(b.history, b.to)!.to.held, true);
  const read = recordJump(h, at(5));
  assert.equal(read.back.length, 2);
  assert.equal(read.back[1].held, undefined);
});

const chapters = [
  { title: "Table of Contents", number: null }, { title: "Prologue", number: 1 }, { title: "Chapter 2: The Café", number: 2 },
  { title: "Storm at 12 Bells", number: 3 }, { title: "The Harbour", number: 4 }, { title: "Harbour’s End", number: 5 },
];
const go = (q: string) => goToTargets(q, chapters).map((t) => (t.kind === "percent" ? `${t.percent}%@${t.chapterIndex}+${t.within.toFixed(2)}` : t.chapterIndex));

test("go to: numbers, percentages and titles", () => {
  assert.deepEqual(go("4"), [4, "4%@0+0.24"]);
  assert.deepEqual(go("ch 4"), [4]);
  assert.deepEqual(go("Chapter 2"), [2]);
  assert.deepEqual(go("50%"), ["50%@3+0.00"]);
  assert.deepEqual(go("62,5 %"), ["62.5%@3+0.75"]);
  assert.deepEqual(go("100%"), ["100%@5+1.00"]);
  assert.deepEqual(go("0%"), ["0%@0+0.00"]);
  assert.deepEqual(go("140%"), []);
  assert.deepEqual(go("12"), ["12%@0+0.72", 3], "a number in a title still counts");
  assert.deepEqual(go("cafe"), [2]);
  assert.deepEqual(go("harbour"), [5, 4]);
  assert.deepEqual(go("harbour's"), [5]);
  assert.deepEqual(go("end harb"), [5]);
  assert.deepEqual(go("(nope"), []);
  assert.deepEqual(go("  "), []);
});

test("go to: paragraph at a fraction of the chapter, by text length", () => {
  const paras = [{ text: "a".repeat(99) }, { text: "" }, { text: "b".repeat(299) }];
  assert.equal(paraAtFraction(paras, 0), 0);
  assert.equal(paraAtFraction(paras, 0.5), 2);
  assert.equal(paraAtFraction(paras, 1), 2);
  assert.equal(paraAtFraction([], 0.5), 0);
});

test("zoom: fits, zooms around the pointer, stays within bounds", () => {
  const stage = { w: 1000, h: 800 };
  assert.deepEqual(fittedSize({ w: 2000, h: 800 }, stage), { w: 1000, h: 400 });
  assert.deepEqual(fittedSize({ w: 100, h: 50 }, stage), { w: 200, h: 100 }, "small images aren't blown up");
  const f = fittedSize({ w: 2000, h: 1600 }, stage);
  const z = zoomAt(FIT, 2, { x: 100, y: -50 }, f, stage);
  assert.deepEqual(z, { scale: 2, x: -100, y: 50 }, "the point under the pointer stays put");
  assert.deepEqual(zoomAt(z, 0.01, { x: 0, y: 0 }, f, stage), FIT);
  assert.equal(zoomAt(FIT, 999, { x: 0, y: 0 }, f, stage).scale, MAX_SCALE);
  assert.deepEqual(clampView({ scale: 2, x: 9999, y: -9999 }, f, stage), { scale: 2, x: 500, y: -400 });
});
