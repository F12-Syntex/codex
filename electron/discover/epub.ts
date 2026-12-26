/** Makes a downloaded novel into an EPUB, off the main thread's back: yazl compresses in the background. */

import fs from "fs";
import path from "path";
import { pipeline } from "stream/promises";
import yazl from "yazl";
import { imageMime } from "../book/image-info";

export interface EpubInput {
  title: string;
  author: string;
  /** Where the novel came from: its identifier and source. */
  url: string;
  chapters: readonly { title: string; html: string }[];
  cover: Buffer | null;
  /** False: the cover is shown in the library but isn't a page of the book. */
  coverPage?: boolean;
}

/** Marks a chapter the site had nothing for. */
export const NO_TEXT = "had no text for this chapter when the book was made.";
/** Where chapter `n`, counted from 1, lies in the book. Its id comes from this, so it never changes. */
export const chapterFile = (n: number): string => `OEBPS/ch${n}.xhtml`;

const IMAGE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** Null for anything that isn't a picture a book can hold, whatever the site called it. */
export function coverKind(data: Buffer | null): { mime: string; ext: string } | null {
  const mime = data ? imageMime(data) : "";
  return IMAGE_EXT[mime] ? { mime, ext: IMAGE_EXT[mime] } : null;
}

const xml = (s: string) => s
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const pageOf = (title: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>${xml(title)}</title></head>
<body>
${body}
</body>
</html>`;

/** A name Windows accepts, short enough for its path limit. */
export function safeFileName(title: string): string {
  const name = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120).replace(/[. ]+$/, "");
  return !name || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `Novel ${name}`.trim() : name;
}

/** `<title>.epub`, or `<title> (2).epub`: another book is never written over. */
export function freePath(dir: string, title: string): string {
  const base = safeFileName(title);
  for (let n = 1; ; n++) {
    const file = path.join(dir, `${base}${n > 1 ? ` (${n})` : ""}.epub`);
    if (!fs.existsSync(file)) return file;
  }
}

/** Writes beside `file` and moves it into place once whole. `stopped` is asked just before the move. */
export async function writeEpub(file: string, book: EpubInput, stopped: () => boolean = () => false): Promise<boolean> {
  const zip = new yazl.ZipFile();
  const add = (name: string, text: string) => zip.addBuffer(Buffer.from(text, "utf8"), name);
  zip.addBuffer(Buffer.from("application/epub+zip"), "mimetype", { compress: false });
  add("META-INF/container.xml", `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);

  const manifest: string[] = [];
  const spine: string[] = [];
  const toc: string[] = [];
  const kind = coverKind(book.cover);
  if (book.cover && kind) {
    zip.addBuffer(book.cover, `OEBPS/cover.${kind.ext}`, { compress: false });
    manifest.push(`<item id="cover-image" href="cover.${kind.ext}" media-type="${kind.mime}"/>`);
    if (book.coverPage !== false) {
      add("OEBPS/cover.xhtml", pageOf("Cover", `<p><img src="cover.${kind.ext}" alt="Cover"/></p>`));
      manifest.push(`<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`);
      spine.push(`<itemref idref="cover"/>`);
    }
  }
  book.chapters.forEach((ch, i) => {
    const id = `ch${i + 1}`;
    add(chapterFile(i + 1), pageOf(ch.title, `<h1>${xml(ch.title)}</h1>\n${ch.html}`));
    manifest.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="${id}"/>`);
    toc.push(`<navPoint id="nav-${id}" playOrder="${i + 1}"><navLabel><text>${xml(ch.title)}</text></navLabel><content src="${id}.xhtml"/></navPoint>`);
  });

  add("OEBPS/content.opf", `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="BookId">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${xml(book.title)}</dc:title>
    <dc:creator opf:role="aut">${xml(book.author || "Unknown")}</dc:creator>
    <dc:language>en</dc:language>
    <dc:identifier id="BookId">${xml(book.url)}</dc:identifier>
    <dc:source>${xml(book.url)}</dc:source>${kind ? `\n    <meta name="cover" content="cover-image"/>` : ""}
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    ${manifest.join("\n    ")}
  </manifest>
  <spine toc="ncx">
    ${spine.join("\n    ")}
  </spine>
</package>`);
  add("OEBPS/toc.ncx", `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${xml(book.url)}"/></head>
  <docTitle><text>${xml(book.title)}</text></docTitle>
  <navMap>
    ${toc.join("\n    ")}
  </navMap>
</ncx>`);

  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  try {
    zip.end();
    await pipeline(zip.outputStream, fs.createWriteStream(tmp));
    if (stopped()) return false;
    fs.renameSync(tmp, file);
    return true;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
