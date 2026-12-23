/**
 * MOBI, AZW3, FB2, TXT and HTML readers. The fixtures are one small made-up book converted with
 * calibre: three chapters, an image, accents and CJK text.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { parseBookContent } from "./book-parser";
import { decodeText } from "./book/formats/encoding";
import { decompressPalmDoc, huffDecompressor, readMobi } from "./book/formats/mobi";
import { extractMetadata } from "./metadata";
import { baseTitle, formatOf, looksLikeStrayText, placeFormat } from "./shared/library/formats";

const FIXTURES = path.join(__dirname, "..", "electron", "book", "formats", "fixtures");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-formats-"));
const write = (name: string, data: string | Buffer): string => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, data);
  return p;
};

for (const [file, format] of [["old.mobi", "MOBI"], ["both.mobi", "MOBI"], ["kf8.azw3", "AZW3"], ["book.fb2", "FB2"]]) {
  test(`${file}: chapters, text, image and details`, () => {
    const p = path.join(FIXTURES, file);
    assert.equal(formatOf(p), format);
    const book = parseBookContent(p, format);
    const story = book.chapters.filter((c) => /END-OF-\d/.test(c.paragraphs.join(" ")));
    assert.deepEqual(story.map((c) => /END-OF-(\d)/.exec(c.paragraphs.join(" "))![1]), ["1", "2", "3"], "each chapter on its own, in order");
    assert.match(story[0].title, /The Harbour/);
    assert.match(story[0].paragraphs.join(" "), /Café déjà vu — “naïve” tilted words/);
    assert.match(story[2].paragraphs.join(" "), /第三章 日本語/);
    assert.match(story[1].htmlParagraphs.join(""), /<img[^>]+src="data:image\//);

    const meta = extractMetadata(p);
    assert.equal(meta.title, "The Salt & Lantern");
    assert.equal(meta.author, "Ida Müller");
    assert.match(meta.cover, /^data:image\//);
  });
}

test("Kindle books that can't be opened say why", () => {
  const buf = Buffer.from(fs.readFileSync(path.join(FIXTURES, "old.mobi")));
  const locked = Buffer.from(buf);
  locked.writeUInt16BE(2, locked.readUInt32BE(78) + 12); // encryption flag in the first record
  const text = parseBookContent(write("locked.mobi", locked), "MOBI").chapters[0];
  assert.match(text.paragraphs.join(" "), /DRM|protected/i);
  assert.match(parseBookContent(write("kfx.azw3", Buffer.concat([Buffer.from("CONT"), Buffer.alloc(200)])), "AZW3").chapters[0].paragraphs.join(" "), /KFX/);
  // Cut off or garbage: a notice, never a crash.
  for (const [i, b] of [buf.subarray(0, 60), buf.subarray(0, 900), buf.subarray(0, 9000), Buffer.from("not a book")].entries()) {
    assert.ok(parseBookContent(write(`cut${i}.mobi`, b), "MOBI").chapters.length >= 1);
    assert.equal(extractMetadata(path.join(tmp, `cut${i}.mobi`)).title.length > 0, true);
  }
  assert.throws(() => readMobi(Buffer.alloc(100)));
});

test("PalmDOC decompression", () => {
  // literal run, back reference (distance 3, length 3), space + char
  assert.equal(decompressPalmDoc(Buffer.from([0x03, 0x61, 0x62, 0x63, 0x80, 0x18, 0xe1])).toString(), "abcabc a");
});

test("HUFF/CDIC decompression, with a phrase made of other phrases", () => {
  // Every code is 8 bits; code c stands for phrase 255 - c.
  const huff = Buffer.alloc(24 + 256 * 4 + 32 * 8);
  huff.write("HUFF", 0, "latin1");
  huff.writeUInt32BE(24, 8);
  huff.writeUInt32BE(24 + 1024, 12);
  for (let i = 0; i < 256; i++) huff.writeUInt32BE(((255 << 8) | 0x80 | 8) >>> 0, 24 + i * 4);
  const code = (n: number) => 255 - n;
  const phrases: { data: Buffer; plain: boolean }[] = [
    { data: Buffer.from("river "), plain: true },
    { data: Buffer.from("stone "), plain: true },
    { data: Buffer.from([code(0), code(1), code(0)]), plain: false },
    { data: Buffer.from("!"), plain: true },
  ];
  const offsets = Buffer.alloc(phrases.length * 2);
  const parts: Buffer[] = [];
  let at = offsets.length;
  phrases.forEach((p, i) => {
    offsets.writeUInt16BE(at, i * 2);
    const head = Buffer.alloc(2);
    head.writeUInt16BE(p.data.length | (p.plain ? 0x8000 : 0));
    parts.push(head, p.data);
    at += 2 + p.data.length;
  });
  const head = Buffer.alloc(16);
  head.write("CDIC", 0, "latin1");
  head.writeUInt32BE(16, 4);
  head.writeUInt32BE(phrases.length, 8);
  head.writeUInt32BE(8, 12);
  const run = huffDecompressor([huff, Buffer.concat([head, offsets, ...parts])]);
  assert.equal(run(Buffer.from([code(2), code(3), code(2)])).toString(), "river stone river !river stone river ");
});

test("text encodings are recognised", () => {
  const ru = "Однажды весною, в час небывало жаркого заката, в Москве";
  const cp1251 = Buffer.from([...ru].map((c) => { const n = c.charCodeAt(0); return n >= 0x410 && n <= 0x44f ? n - 0x410 + 0xc0 : n; }));
  assert.equal(decodeText(cp1251), ru);
  assert.equal(decodeText(Buffer.from("Caf\xe9 d\xe9j\xe0 vu, and a long English sentence", "latin1")), "Café déjà vu, and a long English sentence");
  assert.equal(decodeText(Buffer.from("\ufeffHello there", "utf16le")), "Hello there");
  assert.equal(decodeText(Buffer.from("Hello without a mark", "utf16le")), "Hello without a mark");
  assert.equal(decodeText(Buffer.from("Naïve “quotes”")), "Naïve “quotes”");
  // 我们在这里，他说。你来了 (GB18030)
  assert.equal(decodeText(Buffer.from("ced2c3c7d4dad5e2c0efa3accbfbcbb5a1a3c4e3c0b4c1cb", "hex")), "我们在这里，他说。你来了");
  // これはほんのはなしです (Shift_JIS)
  assert.equal(decodeText(Buffer.from("82b182ea82cd82d982f182cc82cd82c882b582c582b7", "hex")), "これはほんのはなしです");
});

test("TXT: hard-wrapped lines are joined and chapters found", () => {
  const body = "It was a long evening and the harbour lay quiet under\nthe rain while the keeper counted his lamps one by\none and wrote each number down.\n\nNobody came.\n\n".repeat(8);
  const p = write("Ann Lee - The Keeper.txt", `Chapter 1\n\n${body}Chapter 2\n\n${body}`);
  const book = parseBookContent(p, "TXT");
  assert.deepEqual(book.chapters.map((c) => c.title), ["Table of Contents", "Chapter 1", "Chapter 2"]);
  assert.ok(book.chapters[1].paragraphs.includes("It was a long evening and the harbour lay quiet under the rain while the keeper counted his lamps one by one and wrote each number down."));
  assert.ok(book.chapters[0].htmlParagraphs.every((h) => !/<script/i.test(h)));
});

test("HTML: scripts are dropped, local images inlined, nothing outside the folder is read", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  fs.mkdirSync(path.join(tmp, "page"), { recursive: true });
  write("page/a.png", png);
  write("secret.png", png);
  const p = write("page/book.html", `<html><head><title>My Page</title></head><body><h1>One</h1><p>Hello <img src="a.png"></p><script>alert(1)</script><p onclick="x()">There <img src="../secret.png"></p><h1>Two</h1><p>End</p></body></html>`);
  const book = parseBookContent(p, "HTML");
  const html = book.chapters.flatMap((c) => c.htmlParagraphs).join("");
  assert.equal(html.match(/data:image\/png/g)?.length, 1);
  assert.doesNotMatch(html, /script|onclick|alert|secret/);
  assert.equal(extractMetadata(p).title, "My Page");
});

test("formats: extensions, titles and where files go", () => {
  assert.equal(formatOf("C:\\Books\\War.FB2.ZIP"), "FB2");
  assert.equal(baseTitle("/x/War.fb2.zip"), "War");
  assert.equal(formatOf("/x/photo.jpg"), null);
  assert.equal(formatOf("/x/constructor"), null);
  assert.deepEqual(placeFormat("CBZ"), { section: "comic", view: "series" });
  assert.deepEqual(placeFormat("CBR", { section: "books", view: "reading" }), { section: "comic", view: "series" });
  assert.deepEqual(placeFormat("EPUB", { section: "books", view: "reading" }), { section: "books", view: "reading" });
  assert.deepEqual(placeFormat("PDF"), { section: "books", view: "bookshelf" });
  assert.ok(looksLikeStrayText("/x/README.txt", 90_000));
  assert.ok(looksLikeStrayText("/x/note.txt", 200));
  assert.ok(!looksLikeStrayText("/x/Dracula.txt", 800_000));
});
