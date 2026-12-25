import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { BookContentCache } from "./book/content-cache";
import { cacheFileFor, openCachedBook, writeCachedBook } from "./book/parse-disk-cache";
import { buildOutline } from "./book/outline";
import { toBookContentV2 } from "./shared/pipeline/source";

const book = (fp: string) => toBookContentV2(fp, {
  isImageBook: false,
  toc: [{ label: "One", chapterIndex: 0 }, { label: "Two", chapterIndex: 1 }],
  chapters: [["One", "Hello there reader."], ["Two", "Bye now."]].map(([title, p]) => ({ title, paragraphs: [p], htmlParagraphs: [`<p>${p}</p>`] })),
});
const stat = () => ({ mtimeMs: 1, size: 1 });

/** A cache whose books live on disk, counting parses. */
function onDisk() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-outline-"));
  const file = cacheFileFor(dir, "k");
  const seen = { parses: 0 };
  const cache = new BookContentCache({
    stat,
    parse: async (fp) => {
      const kept = await openCachedBook(file);
      if (kept) return { stored: kept };
      seen.parses++;
      const b = book(fp);
      writeCachedBook(file, b, await buildOutline(b));
      return { stored: (await openCachedBook(file))! };
    },
  });
  return { cache, file, seen };
}

test("outline and chapter: read without the rest of the book", async () => {
  const { cache, seen } = onDisk();
  const [a, b] = await Promise.all([cache.getOutline("/a.epub"), cache.getOutline("/a.epub")]);
  assert.equal(a, b);
  assert.deepEqual(a.chapters.map((c) => [c.title, c.words, c.chars]), [["One", 3, 19], ["Two", 2, 8]]);
  assert.equal(a.chapters[0].paraId, book("/a.epub").chapters[0].paras[0].id);
  assert.ok(!JSON.stringify(a).includes("Hello"));
  assert.deepEqual(await cache.getChapter("/a.epub", 1), book("/a.epub").chapters[1]);
  await assert.rejects(cache.getChapter("/a.epub", 2), /out of range/);
  assert.equal(cache.size, 0, "the whole book was never loaded");
  assert.deepEqual(await cache.getBook("/a.epub"), book("/a.epub"));
  assert.equal(seen.parses, 1);
});

test("a cache file that went away is parsed again", async () => {
  const { cache, file, seen } = onDisk();
  await cache.getOutline("/a.epub");
  fs.rmSync(file);
  assert.equal((await cache.getChapter("/a.epub", 0)).title, "One");
  assert.equal(seen.parses, 2);
});

test("a failed read is tried again", async () => {
  let fail = true;
  const cache = new BookContentCache({ stat, parse: async (fp) => { if (fail) throw new Error("locked"); return book(fp); } });
  await assert.rejects(cache.getOutline("/a.epub"));
  fail = false;
  assert.equal((await cache.getOutline("/a.epub")).chapters.length, 2);
  assert.equal((await cache.getChapter("/a.epub", 0)).index, 0);
});
