import test from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import fs from "fs";
import os from "os";
import path from "path";
import { parseBookContentV2 } from "./book-parser";
import { createBookParser } from "./book/parse-async";
import { cacheFileFor, readCachedBook, writeCachedBook } from "./book/parse-disk-cache";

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

async function waitFor(file: string): Promise<void> {
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 20));
}

test("parse: the worker returns what the parser returns, and the next open reads the disk cache", async () => {
  const file = makeEpub();
  const cacheDir = path.join(dir, "cache");
  const expected = await parseBookContentV2(file, "EPUB");
  const parse = createBookParser(cacheDir);
  assert.deepEqual(await parse(file, "EPUB", "k1"), expected);

  await waitFor(cacheFileFor(cacheDir, "k1|EPUB"));
  fs.rmSync(file);
  assert.deepEqual(await parse(file, "EPUB", "k1"), expected, "served without the book file");
});

test("disk cache: failures, image books and corrupt files are not served", async () => {
  const cacheDir = path.join(dir, "cache2");
  const file = cacheFileFor(cacheDir, "k");
  const bad = await parseBookContentV2(path.join(dir, "missing.epub"), "EPUB");
  writeCachedBook(file, bad);
  assert.equal(fs.existsSync(file), false);
  writeCachedBook(file, { ...bad, isImageBook: true });
  assert.equal(fs.existsSync(file), false);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, "garbage");
  assert.equal(await readCachedBook(file), null);
});

test("disk cache: the oldest books go first once over the cap", async () => {
  const cacheDir = path.join(dir, "cache3");
  const base = { bookId: "b", parserVersion: 1, isImageBook: false, toc: [], chapters: [] };
  const book = { ...base, chapters: [{ id: "c", index: 0, title: "T", sourceHash: "h", paras: [{ id: "p", index: 0, kind: "text" as const, html: "x".repeat(1000), text: "" }] }] };
  const files = ["a", "b", "c"].map((k) => cacheFileFor(cacheDir, k));
  files.forEach((f, i) => {
    writeCachedBook(f, book, { total: 2500, book: 2000 });
    if (fs.existsSync(f)) fs.utimesSync(f, i + 1, i + 1);
  });
  assert.deepEqual(files.map((f) => fs.existsSync(f)), [false, true, true]);
});
