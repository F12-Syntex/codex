/** Reading pace: which page turns count, the estimate, word counts and time left. */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addPaceSample, autoTurnMs, countWords, DEFAULT_WPM, estimatePace, formatMinutes, MAX_SAMPLES, parsePace, serializePace,
  wordsBefore, AUTO_TURN_MIN_MS, AUTO_TURN_PICTURE_MS, type PaceSample,
} from "./shared/reading-pace";

const page = (words: number, wpm: number): PaceSample => ({ words, ms: (words / wpm) * 60_000 });

test("pace: idle gaps, rapid flipping and near-empty pages never count", () => {
  const none: PaceSample[] = [];
  assert.equal(addPaceSample(none, { words: 250, ms: 20 * 60_000 }), none, "left open for 20 minutes");
  assert.equal(addPaceSample(none, { words: 250, ms: 900 }), none, "flipped past");
  assert.equal(addPaceSample(none, { words: 8, ms: 3_000 }), none, "a chapter opening");
  assert.equal(addPaceSample(none, { words: NaN, ms: 3_000 }), none);
  assert.equal(addPaceSample(none, page(250, 240)).length, 1);
});

test("pace: the default until there is enough data, then the reader's own (robust) pace", () => {
  let s: PaceSample[] = [];
  assert.deepEqual(estimatePace(s), { wpm: DEFAULT_WPM, measured: false });
  for (let i = 0; i < 4; i++) s = addPaceSample(s, page(250, 300));
  assert.equal(estimatePace(s).measured, false, "four pages are not enough");
  s = addPaceSample(s, page(250, 300));
  assert.deepEqual(estimatePace(s), { wpm: 300, measured: true });
  s = addPaceSample(s, page(250, 60)); // one distracted page
  assert.equal(estimatePace(s).wpm, 300);
  for (let i = 0; i < 60; i++) s = addPaceSample(s, page(250, 180));
  assert.equal(s.length, MAX_SAMPLES);
  assert.equal(estimatePace(s).wpm, 180, "old pages drop out");
});

test("pace: saved samples round-trip; damaged data is ignored", () => {
  const s = [page(250, 300), page(180, 200)].map((x) => ({ words: x.words, ms: Math.round(x.ms) }));
  assert.deepEqual(parsePace(serializePace(s)), s);
  for (const bad of [null, "", "{oops", "{}", '{"samples":[["a",1],[250,1],null]}']) assert.deepEqual(parsePace(bad), []);
});

test("words: whitespace runs, lone dashes, no-break spaces and unspaced scripts", () => {
  assert.equal(countWords(""), 0);
  assert.equal(countWords("  The  lantern\n burned — low. "), 4);
  assert.equal(countWords("one\u00a0two"), 2);
  assert.equal(countWords("well-worn"), 1);
  assert.equal(countWords("彼は歩いた"), 3);
  assert.equal(wordsBefore([10, 20, 30], { index: 1, frac: 0.5 }), 20);
  assert.equal(wordsBefore([10, 20, 30], null), 60);
  assert.equal(wordsBefore([10], { index: 4, frac: 0 }), 10);
});

test("time left reads like a person would say it", () => {
  assert.equal(formatMinutes(0.4), "Under a minute");
  assert.equal(formatMinutes(12.3), "12 min");
  assert.equal(formatMinutes(59.7), "1 h");
  assert.equal(formatMinutes(198), "3 h 20 min");
  assert.equal(formatMinutes(120), "2 h");
});

test("auto page turn: paced by the words, never frantic, pictures get a moment", () => {
  assert.equal(autoTurnMs(250, 250), 60_000);
  assert.equal(autoTurnMs(250, 500), 30_000);
  assert.equal(autoTurnMs(3, 500), AUTO_TURN_MIN_MS);
  assert.equal(autoTurnMs(0, 200), AUTO_TURN_PICTURE_MS);
  assert.equal(autoTurnMs(600, 5_000), 60_000, "speed is capped");
});
