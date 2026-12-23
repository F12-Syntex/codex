import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import AdmZip from "adm-zip";
import { openSqlJsDb } from "./db/sqljs";
import { parseBookContentV2 } from "./book-parser";
import { extractMetadata } from "./metadata";
import { detectContainer, openComicArchive, removeComicTemp } from "./book/comic-archive";
import {
  closeAllComics, comicCover, comicManifest, comicPageResponse, comicSeriesKey, comicSizes, getComicView, parseComicInfo, prepareComicPlaces, setComicView,
} from "./book/comic-store";
import { imageMime, imageSize } from "./book/image-info";
import {
  buildSections, buildSpreads, comparePagePaths, DEFAULT_COMIC_VIEW, initialComicView, isPagePath, normalizeComicView, sectionIndexOf, spreadIndexOf,
} from "./shared/comic/layout";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "codex-comic-test-"));
after(() => { closeAllComics(); removeComicTemp(); fs.rmSync(TMP, { recursive: true, force: true }); });

// Three PNGs named 10, 1, 2 (stored in that order) whose width is their number.
const RAR = "UmFyIRoHAQAzkrXlCgEFBgAFAQGAgADt5FsRJAIDC8UABMUApIMCvDAOg4AAAQYxMC5wbmcKAxNx/itr6UcbDIlQTkcNChoKAAAADUlIRFIAAAAKAAAADwgAAAAA+JQB0gAAAAxJREFUeJxjYBgCAAAApQABTTHY6wAAAABJRU5ErkJggkHG/YojAgMLxAAExACkgwKJTIXVgAABBTEucG5nCgMTcf4ra+1LFAyJUE5HDQoaCgAAAA1JSERSAAAAAQAAAAYIAAAAACd7q+0AAAALSURBVHicY2BAAAAADAABfExEwgAAAABJRU5ErkJggrA6zcYjAgMLxAAExACkgwIbKDv/gAABBTIucG5nCgMTcf4ra87fFgyJUE5HDQoaCgAAAA1JSERSAAAAAgAAAAcIAAAAAAcQw0sAAAALSURBVHicY2DAAgAAFQABqmWXxAAAAABJRU5ErkJggh13VlEDBQQA";
const RAR_SOLID = "UmFyIRoHAQAgtvoRCgEFBgQFAQGAgABJ2GYsIwIDC/YABMQApIMCiUyF1YAbAQUxLnBuZwoDE3H+K2vtSxQMxexzIERWI/ZgNPmURgyJJTAhOAy6cDkh9CT4kURHgCCPB0Fqa29BpbWlQeDIrwJqeDo3tz5H31aDxf34033sN5TuGmZXuGBoZxeBZX4ml1SIQiZvpVxygNbdw2J2dmvyN5i+WHI2mfAo4Zvvfy0neN7VLP6ZfF+57lIkAgMLlwAExQCkgwK8MA6DwBsBBjEwLnBuZwoDE3H+K2vpRxsMQgwU1Rj78QcIULD/w/TYKZMwKd7bsYDN77wiIwIDC5QABMQApIMCGyg7/8AbAQUyLnBuZwoDE3H+K2vO3xYMRg0R1QH6RBR5VftEGgDmGlbirxgdd1ZRAwUEAA==";
const RAR_LOCKED = "UmFyIRoHAQAzkrXlCgEFBgAFAQGAgAAcZ5l7VAIDPOAABMQApIMCy6iXf4ADAQUxLnBuZzABAAMPX8XuMJMTrY81ng+3rxPFN9SyijDGc5tMRDYNeZ/sidY2SLEhigleOgI+32AKAxNx/itr7UsUDJH348NEAlNUFWcEjLd2FEUr1ZIE9Nm7kFl04/1ziOlKgH3HQFCqxO3/YH3cTxuwx6x4ifHzeGmqW9DRAF3h7kqVH+yhyVrSrye19kIGZSLCKRIhSmEyl6Do6uZnG10NgB13VlEDBQQA";

function write(name: string, data: Buffer | string): string {
  const f = path.join(TMP, name);
  fs.writeFileSync(f, typeof data === "string" ? Buffer.from(data, "base64") : data);
  return f;
}

/** A PNG header is all the size reader needs; `width` identifies the page. */
function png(width: number, height = 100): Buffer {
  const b = Buffer.alloc(64);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function zip(name: string, files: Record<string, Buffer>): string {
  const z = new AdmZip();
  for (const [n, d] of Object.entries(files)) z.addFile(n, d);
  const f = path.join(TMP, name);
  z.writeZip(f);
  return f;
}

const widths = async (f: string) => (await comicManifest(f)).pages.map((p) => p.width);

test("pages sort by number, folder by folder, loose files first; litter is not a page", () => {
  const sorted = ["Ch 10/1.jpg", "Ch 2/10.jpg", "Ch 2/9.jpg", "cover.jpg", "Ch 2/10.5.jpg"].sort(comparePagePaths);
  assert.deepEqual(sorted, ["cover.jpg", "Ch 2/9.jpg", "Ch 2/10.jpg", "Ch 2/10.5.jpg", "Ch 10/1.jpg"]);
  assert.ok(isPagePath("a/001.JPG") && isPagePath("1.avif"));
  assert.ok(!isPagePath("__MACOSX/._1.jpg") && !isPagePath("a/._1.jpg") && !isPagePath("ComicInfo.xml"));
});

test("ZIP: 1, 2, 10 order; content lists page links, not image bytes", async () => {
  const f = zip("order.cbz", { "10.png": png(10), "2.png": png(2), "1.png": png(1), "__MACOSX/._1.png": png(99) });
  assert.deepEqual(await widths(f), [1, 2, 10]);
  const book = await parseBookContentV2(f, "CBZ");
  assert.equal(book.isImageBook, true);
  assert.equal(book.chapters[0].paras.length, 3);
  assert.ok(!JSON.stringify(book).includes("base64"));
  const m = await comicManifest(f);
  const res = await comicPageResponse(m.pages[2].url);
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "image/png");
  assert.deepEqual(res.body, png(10));
});

test("ZIP: the cover is page 1 by number", () => {
  const f = zip("cover.cbz", { "Ch 10/1.png": png(10), "Ch 2/1.png": png(2) });
  assert.equal(extractMetadata(f).cover, `data:image/png;base64,${png(2).toString("base64")}`);
});

test("RAR: a real .cbr opens in order, with sizes and a cover (plain and solid)", async () => {
  for (const [name, data] of [["plain.cbr", RAR], ["solid.cbr", RAR_SOLID]] as const) {
    const f = write(name, data);
    assert.equal(detectContainer(f), "rar");
    const m = await comicManifest(f);
    assert.deepEqual(m.pages.map((p) => p.name), ["1.png", "2.png", "10.png"]);
    assert.equal(m.sizesPending, true);
    // The last page first: it must not wait for a request order.
    const last = await comicPageResponse(m.pages[2].url);
    assert.equal(last.status, 200);
    assert.deepEqual(imageSize(last.body!), { width: 10, height: 15 });
    assert.deepEqual((await comicSizes(f)).map((s) => s.width), [1, 2, 10]);
    const cover = Buffer.from((await comicCover(f)).split(",")[1], "base64");
    assert.deepEqual(imageSize(cover), { width: 1, height: 6 });
    assert.equal((await parseBookContentV2(f, "CBR")).isImageBook, true);
  }
});

test("RAR: two archives unpacked at the same time don't mix up pages", async () => {
  const a = await openComicArchive(write("p1.cbr", RAR));
  const b = await openComicArchive(write("p2.cbr", RAR_SOLID));
  const [sa, sb, pa, pb] = await Promise.all([a.sizes(), b.sizes(), a.readPage(2), b.readPage(0)]);
  assert.deepEqual(sa, sb);
  assert.equal(imageSize(pa)?.width, 10);
  assert.equal(imageSize(pb)?.width, 1);
  a.close();
  b.close();
});

test("the container is read from the bytes: ZIP named .cbr and RAR named .cbz both open", async () => {
  const z = zip("really-zip.cbr", { "1.png": png(1), "2.png": png(2) });
  assert.deepEqual(await widths(z), [1, 2]);
  assert.notEqual(extractMetadata(z).cover, "");
  assert.equal((await comicManifest(write("really-rar.cbz", RAR))).pages.length, 3);
});

test("unreadable comics say why", async () => {
  await assert.rejects(comicManifest(write("locked.cbr", RAR_LOCKED)), /password protected/);
  await assert.rejects(comicManifest(write("junk.cbz", Buffer.from("not an archive at all, sorry"))), /damaged or incomplete/);
  await assert.rejects(comicManifest(zip("empty.cbz", { "readme.txt": Buffer.from("hi") })), /no images/);
  await assert.rejects(comicManifest(path.join(TMP, "gone.cbz")), /moved or deleted/);
  const whole = Buffer.from(RAR, "base64");
  const cut = await comicManifest(write("cut.cbr", whole.subarray(0, whole.length - 40))).catch((e: Error) => e);
  if (!(cut instanceof Error)) assert.equal((await comicPageResponse(cut.pages[1].url)).status, 500);
  const v = await parseBookContentV2(path.join(TMP, "locked.cbr"), "CBR");
  assert.match(v.chapters[0].paras[0].text, /password protected/);
});

test("page links only reach images of comics that were opened", async () => {
  const f = zip("safe.cbz", { "1.png": png(1) });
  const { pages, bookId } = await comicManifest(f);
  assert.equal((await comicPageResponse(pages[0].url)).status, 200);
  for (const u of [`codex-page://${bookId}/1`, `codex-page://${bookId}/../1.png`, "codex-page://bnope/0", `codex-page://${bookId}/0/x`]) {
    assert.equal((await comicPageResponse(u)).status, 404, u);
  }
});

test("sections: chapter folders, else runs of 20", () => {
  assert.deepEqual(buildSections(["cover.jpg", "V/Ch 1/1.jpg", "V/Ch 1/2.jpg", "V/Ch 2/1.jpg"]), [
    { title: "Opening pages", start: 0, count: 1 }, { title: "Ch 1", start: 1, count: 2 }, { title: "Ch 2", start: 3, count: 1 },
  ]);
  const s = buildSections(Array.from({ length: 41 }, (_, i) => `${i}.jpg`));
  assert.deepEqual(s.map((x) => x.title), ["Pages 1–20", "Pages 21–40", "Page 41"]);
  assert.deepEqual([0, 19, 20, 40].map((p) => sectionIndexOf(s, p)), [0, 0, 1, 2]);
});

test("spreads: cover alone, wide pages alone, every page exactly once", () => {
  const p = (w: number) => ({ width: w, height: 150 });
  const pages = [p(100), p(100), p(100), p(100), p(200), p(100), p(100), p(100)];
  assert.deepEqual(buildSpreads(pages, { double: true, coverAlone: true }), [[0], [1, 2], [3], [4], [5, 6], [7]]);
  assert.deepEqual(buildSpreads(pages, { double: true, coverAlone: false }), [[0, 1], [2, 3], [4], [5, 6], [7]]);
  const single = buildSpreads(pages, { double: false, coverAlone: true });
  assert.equal(single.length, 8);
  assert.equal(spreadIndexOf([[0], [1, 2]], 2), 1);
});

test("a new series starts from the file: webtoon strips, manga direction, last direction used", () => {
  const page = (width: number, height: number) => ({ url: "", name: "", width, height });
  assert.equal(initialComicView({ pages: [page(800, 1200), page(800, 9000), page(800, 8000)] }, null).layout, "strip");
  assert.equal(initialComicView({ pages: [page(800, 1200)] }, null).layout, "single");
  assert.equal(initialComicView({ pages: [], direction: "rtl" }, "ltr").direction, "rtl");
  assert.equal(initialComicView({ pages: [] }, "rtl").direction, "rtl");
  assert.deepEqual(parseComicInfo("<ComicInfo><Series>A &amp; B</Series><Manga>YesAndRightToLeft</Manga></ComicInfo>"), { direction: "rtl", series: "A & B" });
  assert.equal(normalizeComicView(null), null);
  assert.deepEqual(normalizeComicView({ layout: "x", stripWidth: 900 }), { ...DEFAULT_COMIC_VIEW, stripWidth: 100 });
});

test("view settings are remembered for every volume of a series, not for others", async () => {
  const db = await openSqlJsDb();
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE items (filePath TEXT, title TEXT)");
  const v1 = zip("Blade Garden v01.cbz", { "1.png": png(1) });
  const v2 = zip("Blade_Garden_v02_(2019).cbz", { "1.png": png(1) });
  const other = zip("Harbor Lights 01.cbz", { "1.png": png(1) });
  assert.deepEqual(await getComicView(db, v1), { view: null, lastDirection: null });
  const view = { ...DEFAULT_COMIC_VIEW, layout: "double" as const, direction: "rtl" as const };
  await setComicView(db, v1, view);
  assert.deepEqual((await getComicView(db, v2)).view, view);
  assert.deepEqual(await getComicView(db, other), { view: null, lastDirection: "rtl" });
  assert.equal(comicSeriesKey(db, "/x/Lone Book.cbz"), "lone book");
  await assert.rejects(setComicView(db, v1, "nope"), /invalid/);
});

test("places saved by earlier versions keep their page, once", async () => {
  const db = await openSqlJsDb();
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE bookmarks (id INTEGER PRIMARY KEY, filePath TEXT, chapterIndex INTEGER, paragraphIndex INTEGER)");
  const files: Record<string, Buffer> = { "__MACOSX/a/._1.jpg": png(1) };
  for (const ch of ["a", "b", "c"]) for (let i = 1; i <= 10; i++) files[`${ch}/${i}.png`] = png(1);
  const f = zip("old places.cbz", files);
  // What the old reader numbered: all images in text order, in runs of 20.
  const old = Object.keys(files).sort((a, b) => a.localeCompare(b));
  const at = (name: string) => [Math.floor(old.indexOf(name) / 20), old.indexOf(name) % 20];
  const marked = ["a/2.png", "b/10.png", "c/5.png"];
  marked.forEach((n, i) => db.run("INSERT INTO bookmarks VALUES (?, ?, ?, ?)", [i, f, ...at(n)]));
  const [chapter, page] = at("c/3.png");
  db.run("INSERT INTO settings VALUES (?, ?)", [`readProgress:${f}`, JSON.stringify({ chapter, page, totalChapters: 2 })]);

  const { pages, sections } = await comicManifest(f);
  const check = () => {
    const rows = db.all<{ chapterIndex: number; paragraphIndex: number }>("SELECT * FROM bookmarks ORDER BY id");
    assert.deepEqual(rows.map((r) => pages[sections[r.chapterIndex].start + r.paragraphIndex].name), marked);
    const p = JSON.parse(db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [`readProgress:${f}`])!.value);
    assert.deepEqual(p, { chapter: 2, page: 2, totalChapters: 3 });
  };
  await prepareComicPlaces(db, f);
  check();
  await prepareComicPlaces(db, f); // already converted: new places must not move
  check();
});

test("image headers: JPEG past its metadata, WebP, GIF; type from bytes", () => {
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x12]), Buffer.alloc(16)]);
  const sof = Buffer.from([0xff, 0xc2, 0x00, 0x11, 8, 0x07, 0x08, 0x04, 0xb0, 3]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof]);
  assert.deepEqual(imageSize(jpeg), { width: 1200, height: 1800 });
  assert.equal(imageSize(jpeg.subarray(0, 24)), null, "cut-off header");
  const gif = Buffer.from("GIF89a\x20\x03\x58\x02\0\0", "latin1");
  assert.deepEqual(imageSize(gif), { width: 800, height: 600 });
  assert.equal(imageMime(gif, "wrong.jpg"), "image/gif");
});
