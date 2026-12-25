import test from "node:test";
import assert from "node:assert/strict";
import { placeAt, placeMarks } from "./shared/speech/progress";

const tokens = [{ start: 0 }, { start: 4 }, { start: 10 }];
const spans = [{ start: 100, end: 280, token: 0 }, { start: 300, end: 480, token: 1 }, { start: 500, end: 900, token: 2 }];

test("the place moves on evenly between words", () => {
  const m = placeMarks(spans, tokens, 0, 20);
  assert.equal(placeAt(m, 100), 0);
  assert.equal(placeAt(m, 200), 2);
  assert.equal(placeAt(m, 300), 4);
  assert.equal(placeAt(m, 400), 7);
  assert.equal(placeAt(m, 700), 15);
});

test("it stays within the clip and never goes back", () => {
  const m = placeMarks([...spans, { start: 950, end: 1000, token: 1 }, { start: 990, end: 1100, token: -1 }], tokens, 0, 20);
  let last = -1;
  for (let ms = -50; ms < 2000; ms += 7) {
    const at = placeAt(m, ms);
    assert.ok(at >= last && at >= 0 && at <= 20, `${ms}: ${at}`);
    last = at;
  }
  assert.equal(last, 20);
});

test("a clip inside a paragraph starts at its own place", () => {
  const m = placeMarks([{ start: 0, end: 200, token: 1 }], tokens, 4, 9);
  assert.equal(placeAt(m, 0), 4);
  assert.equal(placeAt(m, 100), 6.5);
  assert.equal(placeAt(m, 500), 9);
});

test("without timings it waits at the start", () => {
  assert.equal(placeAt(placeMarks([], tokens, 0, 20), 5000), 0);
  assert.equal(placeAt([], 10), 0);
});
