import test from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import fs from "fs";
import os from "os";
import path from "path";
import { comicManifest } from "./book/comic-store";
import { parseBookContent } from "./book-parser";
import { extractMetadata } from "./metadata";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-robust-"));

function epub(name: string, body: string, opts: { title?: string; author?: string; label?: string; files?: Record<string, Buffer> } = {}): string {
  const zip = new AdmZip();
  zip.addFile("META-INF/container.xml", Buffer.from(`<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`));
  zip.addFile("c.opf", Buffer.from(`<package><metadata><dc:title>${opts.title ?? "T"}</dc:title><dc:creator>${opts.author ?? "A"}</dc:creator></metadata><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="a"/></spine></package>`));
  zip.addFile("toc.ncx", Buffer.from(`<ncx><navMap><navPoint id="1"><navLabel><text>${opts.label ?? "One"}</text></navLabel><content src="a.xhtml"/></navPoint></navMap></ncx>`));
  zip.addFile("a.xhtml", Buffer.from(`<html><body>${body}</body></html>`));
  for (const [n, data] of Object.entries(opts.files ?? {})) zip.addFile(n, data);
  const file = path.join(dir, name);
  zip.writeZip(file);
  return file;
}

test("a stray % in an image link doesn't make the book unreadable", () => {
  const file = epub("pct.epub", `<p>Before.</p><img src="50% off.png"/><img src="100%25.png"/><p>After.</p>`, { files: { "50% off.png": Buffer.from([1, 2, 3]) } });
  const last = parseBookContent(file, "EPUB").chapters.at(-1)!;
  assert.ok(last.paragraphs.includes("Before.") && last.paragraphs.includes("After."));
  assert.ok(last.htmlParagraphs.some((h) => h.includes("data:image/png")), "the image itself is found");
});

test("titles, authors and TOC labels are decoded once", () => {
  const file = epub("ent.epub", "<p>Hi.</p>", { title: "Tom &amp; Jerry&#x2019;s", author: "O&apos;Brien", label: "Don&#x2019;t &amp;lt; stop" });
  const meta = extractMetadata(file);
  assert.equal(meta.title, "Tom & Jerry’s");
  assert.equal(meta.author, "O'Brien");
  assert.ok(parseBookContent(file, "EPUB").toc.some((t) => t.label === "Don’t &lt; stop"));
});

test("CBZ pages without zero padding are read in order", async () => {
  const zip = new AdmZip();
  for (const n of [10, 2, 1, 11]) zip.addFile(`page${n}.png`, Buffer.from([n]));
  const file = path.join(dir, "c.cbz");
  zip.writeZip(file);
  assert.deepEqual((await comicManifest(file)).pages.map((p) => p.name), ["page1.png", "page2.png", "page10.png", "page11.png"]);
});
