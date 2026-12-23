/** Reading comfort: text presets, ruler lines and hyphenation. */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyPreset, hyphenateHtml, hyphenPoints, lineAt, linesOf, matchingPreset, rulerBand, HYPHEN_MARK, TEXT_PRESETS,
  type TextStyleSettings,
} from "./shared/reader-comfort";
import { DEFAULT_READER_FONT, READER_FONTS } from "./shared/reader-fonts";
import { tokenizeVisible } from "./shared/pipeline/speech";

const lora = READER_FONTS.find((f) => f.name === "Lora")!.stack;
const own: TextStyleSettings = {
  fontFamily: lora, fontSize: 19, lineHeight: 1.7, paraSpacing: 8, maxTextWidth: 700,
  letterSpacing: 0.01, wordSpacing: 0, textAlign: "left", hyphenate: false, paraIndent: "none",
};

test("presets: applied presets are recognised; the reader's typeface stays unless the preset has one", () => {
  assert.equal(matchingPreset(own), null);
  for (const p of TEXT_PRESETS) assert.equal(matchingPreset(applyPreset(p.id, own)), p.id);
  assert.equal(applyPreset("compact", own).fontFamily, lora);
  const easy = applyPreset("easy", own);
  assert.ok(READER_FONTS.some((f) => f.stack === easy.fontFamily && f.files.length > 0), "a bundled face");
  assert.equal(applyPreset("comfortable", easy).fontFamily, DEFAULT_READER_FONT.stack);
});

// Two 300px columns with a 48px gap: pitch 348. Lines are 24px boxes every 32px.
const box = (col: number, line: number, x = 0, w = 100) => ({ left: col * 348 + x, right: col * 348 + x + w, top: line * 32 + 4, bottom: line * 32 + 28 });

test("ruler: fragments merge into lines, drop caps don't, pictures count, columns in order", () => {
  const lines = linesOf(
    [box(1, 0), box(0, 0, 40), box(0, 0, 150), box(0, 1, 40), box(0, 2, 40), { left: 0, right: 38, top: 0, bottom: 92 }, { left: 348, right: 600, top: 40, bottom: 240 }],
    348, 48, 50,
  );
  assert.deepEqual(lines.map((l) => [l.column, l.top]), [[0, 4], [0, 36], [0, 68], [1, 4], [1, 40]]);
});

test("ruler: nearest line, own column first; the band never leaves its column", () => {
  const lines = linesOf([box(0, 0), box(0, 1), box(0, 2), box(1, 0), box(1, 1)], 348, 48, 50);
  assert.equal(lineAt(lines, 0, 45), 1);
  assert.equal(lineAt(lines, 0, 900), 2);
  assert.equal(lineAt(lines, 1, 900), 4);
  assert.equal(lineAt([], 0, 10), -1);
  assert.deepEqual(rulerBand(lines, 1, 1, 32), { column: 0, top: 32, bottom: 64 });
  assert.deepEqual(rulerBand(lines, 1, 3, 32), { column: 0, top: 0, bottom: 96 });
  assert.deepEqual(rulerBand(lines, 2, 3, 32), { column: 0, top: 0, bottom: 96 }, "last line of the column");
  assert.deepEqual(rulerBand(lines, 3, 5, 32), { column: 1, top: 0, bottom: 64 }, "a short column");
  assert.equal(rulerBand(lines, 9, 1, 32), null);
});

test("hyphenation: safe breaks in common words, none in short, silent or unsplittable ones", () => {
  const split = (w: string) => {
    let at = 0;
    const parts: string[] = [];
    for (const p of hyphenPoints(w)) { parts.push(w.slice(at, p)); at = p; }
    return [...parts, w.slice(at)].join("-");
  };
  for (const w of [
    "lan-tern", "whis-pered", "cap-tain", "win-dow", "hun-dred", "king-dom", "walk-ing", "run-ning", "fall-ing", "sta-tion",
    "dark-ness", "some-thing", "every-thing", "lit-tle", "han-dle", "un-known", "under-stand", "with-out", "quick-ly", "depart-ment", "long-ing",
    "walked", "string", "turned", "stones", "through", "thought", "strength", "chance", "sin-gle", "trusted", "mas-ter",
  ]) assert.equal(split(w.replace(/-/g, "")), w);
});

test("hyphenation: text, words, tags and entities are untouched", () => {
  const html = '<p class="lanterns">The lantern &hellip; &amp; <em>whispered</em> lanterns, Captain Lantern.</p>';
  const out = hyphenateHtml(html);
  assert.ok(out.includes(`lan${HYPHEN_MARK}tern`));
  assert.ok(out.includes('<p class="lanterns">') && out.includes("Captain Lantern."), "attributes and names stay whole");
  assert.equal(out.split(HYPHEN_MARK).join(""), html);
  assert.deepEqual(tokenizeVisible(out), tokenizeVisible(html), "read aloud still finds the same words");
});
