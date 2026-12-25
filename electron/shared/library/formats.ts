/**
 * The one list of file types Codex can import, and where each one belongs.
 *
 * PURE: no `electron`, Node or DOM imports. To support a new type, add it here and give
 * `electron/book-parser.ts` (content) and `electron/metadata.ts` (title, author, cover) a case.
 */

import { COMICS_ENABLED } from "../features";

/** Extension (lowercase, no dot) → the format label stored in `items.format`. */
const FORMAT_BY_EXT: Record<string, string> = {
  epub: "EPUB",
  pdf: "PDF",
  cbz: "CBZ",
  cbr: "CBR",
  mobi: "MOBI",
  prc: "MOBI",
  azw: "MOBI",
  azw3: "AZW3",
  kf8: "AZW3",
  fb2: "FB2",
  fbz: "FB2",
  "fb2.zip": "FB2",
  txt: "TXT",
  html: "HTML",
  htm: "HTML",
  xhtml: "HTML",
};

/** Formats that are always comics, whatever shelf is on screen. */
const COMIC_FORMATS: ReadonlySet<string> = new Set(["CBZ", "CBR"]);

export type LibrarySection = "books" | "comic";

/** Lowercase extension without the dot; `.fb2.zip` counts as one extension. "" when there is none. */
export function extensionOf(filePath: string): string {
  const name = filePath.slice(Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\")) + 1).toLowerCase();
  if (name.endsWith(".fb2.zip")) return "fb2.zip";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : "";
}

/** The format label for a file, or null when Codex can't open it. */
export function formatOf(filePath: string): string | null {
  const ext = extensionOf(filePath);
  return Object.prototype.hasOwnProperty.call(FORMAT_BY_EXT, ext) ? FORMAT_BY_EXT[ext] : null;
}

/** File name without its folder or (possibly double) extension. */
export function baseTitle(filePath: string): string {
  const name = filePath.slice(Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\")) + 1);
  const ext = extensionOf(filePath);
  return ext ? name.slice(0, -(ext.length + 1)) : name;
}

export function isComicFormat(format: string): boolean {
  return COMIC_FORMATS.has(format.toUpperCase());
}

export const SECTION_HOME: Record<LibrarySection, string> = { books: "bookshelf", comic: "series" };

/**
 * Section and shelf for a new file. Comic archives always go to Comics. Anything else goes where
 * the user is (`preferred`), or to Books when nothing is preferred (folder scans).
 */
export function placeFormat(
  format: string,
  preferred?: { section: string; view: string },
): { section: LibrarySection; view: string } {
  const comic = isComicFormat(format);
  if (preferred && (preferred.section === "books" || preferred.section === "comic")) {
    if (!comic || preferred.section === "comic") return { section: preferred.section, view: preferred.view || SECTION_HOME[preferred.section] };
  }
  const section: LibrarySection = comic ? "comic" : "books";
  return { section, view: SECTION_HOME[section] };
}

/** Extensions for the file dialog (dialogs only match the last part, so `fb2.zip` is left out). */
export const DIALOG_EXTENSIONS: string[] = Object.keys(FORMAT_BY_EXT).filter((e) => !e.includes(".") && (COMICS_ENABLED || !COMIC_FORMATS.has(FORMAT_BY_EXT[e])));

const JUNK_NAMES = /^(readme|license|licence|copying|changelog|changes|notice|authors|credits|install|requirements|robots|index|thumbs|desktop|log|debug|metadata|info)([-_. ]|$)/i;
/** Smallest TXT / HTML file a folder scan takes for a book. */
export const MIN_LOOSE_TEXT_BYTES = 8 * 1024;

/**
 * Plain text and web pages are often not books (readmes, logs, saved pages). A folder scan skips
 * the obvious ones; opening or dropping the file itself always imports it.
 */
export function looksLikeStrayText(filePath: string, size: number): boolean {
  const format = formatOf(filePath);
  if (format !== "TXT" && format !== "HTML") return false;
  return size < MIN_LOOSE_TEXT_BYTES || JUNK_NAMES.test(baseTitle(filePath));
}
