import test from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import fs from "fs";
import os from "os";
import path from "path";
import { parseBookContentV2 } from "./book-parser";
import { createBookParser } from "./book/parse-async";
import { buildOutline } from "./book/outline";
import { cacheFileFor, openCachedBook, writeCachedBook } from "./book/parse-disk-cache";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-parse-"));

function makeEpub(): string {
  const zip = new AdmZip();
  zip.addFile("META-INF/container.xml", Buffer.from(`<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`));
  zip.addFile("c.opf", Buffer.from(`<package><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`));
  zip.addFile("a.xhtml", Buffer.from("<html><body><h1>One</h1><p>Hello there.</p></body></html>"));
  const file = path.join(dir, "a.epub");
  zip.writeZip(file);
  return file;
}

test("parse: the worker returns what the parser returns, and the next open reads the disk cache", async () => {
  const file = makeEpub();
  const cacheDir = path.join(dir, "cache");
  const expected = await parseBookContentV2(file, "EPUB");
  const parse = createBookParser(cacheDir);
  const whole = async () => {
    const parsed = await parse(file, "EPUB", "k1");
    assert.ok("stored" in parsed, "kept on disk");
    assert.deepEqual(parsed.stored.outline, await buildOutline(expected));
    assert.deepEqual(await parsed.stored.chapter(0), expected.chapters[0]);
    return parsed.stored.book();
  };
  assert.deepEqual(await whole(), expected);
  assert.ok(fs.existsSync(cacheFileFor(cacheDir, "k1|EPUB")));
  fs.rmSync(file);
  assert.deepEqual(await whole(), expected, "served without the book file");
  assert.deepEqual(await createBookParser(null)(makeEpub(), "EPUB", "k1"), expected, "no cache folder");
});

test("disk cache: failures, image books and corrupt files are not served", async () => {
  const cacheDir = path.join(dir, "cache2");
  const file = cacheFileFor(cacheDir, "k");
  const bad = await parseBookContentV2(path.join(dir, "missing.epub"), "EPUB");
  assert.equal(writeCachedBook(file, bad, await buildOutline(bad)), false);
  assert.equal(fs.existsSync(file), false);
  assert.equal(writeCachedBook(file, { ...bad, isImageBook: true }, await buildOutline(bad)), false);
  assert.equal(fs.existsSync(file), false);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, "garbage");
  assert.equal(await openCachedBook(file), null);
  const good = await parseBookContentV2(makeEpub(), "EPUB");
  assert.ok(writeCachedBook(file, good, await buildOutline(good)));
  fs.truncateSync(file, fs.statSync(file).size - 1);
  assert.equal(await openCachedBook(file), null, "cut short");
});

test("disk cache: the oldest books go first once over the cap", async () => {
  const cacheDir = path.join(dir, "cache3");
  const base = { bookId: "b", parserVersion: 1, isImageBook: false, toc: [], chapters: [] };
  const book = { ...base, chapters: [{ id: "c", index: 0, title: "T", sourceHash: "h", paras: [{ id: "p", index: 0, kind: "text" as const, html: "x".repeat(1000), text: "" }] }] };
  const outline = await buildOutline(book);
  const files = ["a", "b", "c"].map((k) => cacheFileFor(cacheDir, k));
  files.forEach((f, i) => {
    writeCachedBook(f, book, outline, { total: 3000, book: 2000 });
    if (fs.existsSync(f)) fs.utimesSync(f, i + 1, i + 1);
  });
  assert.deepEqual(files.map((f) => fs.existsSync(f)), [false, true, true]);
});
