import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { BookContentCache } from "./book/content-cache";
import { toBookContentV2 } from "./shared/pipeline/source";

const book = (fp: string) => toBookContentV2(fp, {
  isImageBook: false,
  toc: [{ label: "One", chapterIndex: 0 }, { label: "Two", chapterIndex: 1 }],
  chapters: [["One", "Hello there reader."], ["Two", "Bye now."]].map(([title, p]) => ({ title, paragraphs: [p], htmlParagraphs: [`<p>${p}</p>`] })),
});

test("outline: chapters without their text, counted once and kept on disk", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-outline-"));
  let parses = 0;
  let mtimeMs = 1;
  const make = () => new BookContentCache({
    parse: async (fp) => { parses++; return book(fp); },
    stat: () => ({ mtimeMs, size: 1 }),
    outlineFile: (key) => path.join(dir, `${key.replace(/\W/g, "_")}.json`),
  });
  const cache = make();
  const [a, b] = await Promise.all([cache.getOutline("/a.epub"), cache.getOutline("/a.epub")]);
  assert.equal(a, b);
  assert.deepEqual(a.chapters.map((c) => [c.title, c.words]), [["One", 3], ["Two", 2]]);
  assert.equal(a.chapters[0].paraId, book("/a.epub").chapters[0].paras[0].id);
  assert.ok(!JSON.stringify(a).includes("Hello"));

  for (let i = 0; i < 100 && !fs.readdirSync(dir).some((f) => f.endsWith(".json")); i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await make().getOutline("/a.epub"), a);
  assert.equal(parses, 1, "the next start reads the outline, not the book");

  mtimeMs = 2;
  await make().getOutline("/a.epub");
  assert.equal(parses, 2, "a changed file is counted again");
});

test("outline: a failed read is tried again", async () => {
  let fail = true;
  const cache = new BookContentCache({ parse: async (fp) => { if (fail) throw new Error("locked"); return book(fp); }, stat: () => ({ mtimeMs: 1, size: 1 }) });
  await assert.rejects(cache.getOutline("/a.epub"));
  fail = false;
  assert.equal((await cache.getOutline("/a.epub")).chapters.length, 2);
});
