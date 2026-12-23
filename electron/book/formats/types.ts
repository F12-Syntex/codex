/** What the MOBI, FB2, TXT and HTML readers hand to `book-parser.ts`. */

export interface RawSection {
  /** "" when the section has no title of its own. */
  title: string;
  /** Unsanitized HTML; images already inlined as `data:` URIs. */
  html: string;
}

export interface RawBook {
  title: string;
  author: string;
  /** `data:image/…` URI, or "". */
  cover: string;
  sections: RawSection[];
}

export type RawBookInfo = Omit<RawBook, "sections">;

/** A problem worth telling the reader about in plain words (DRM, damaged file…). */
export class BookFormatError extends Error {}

const SIGNATURES: [string, (b: Buffer) => boolean][] = [
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8],
  ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ["image/gif", (b) => b.toString("latin1", 0, 4) === "GIF8"],
  ["image/bmp", (b) => b[0] === 0x42 && b[1] === 0x4d],
  ["image/webp", (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"],
];

/** Image type from the bytes themselves, or null when it isn't an image we can show. */
export function sniffImage(b: Buffer): string | null {
  if (b.length < 12) return null;
  return SIGNATURES.find(([, test]) => test(b))?.[0] ?? null;
}

export function imageDataUri(b: Buffer): string {
  const mime = sniffImage(b);
  return mime ? `data:${mime};base64,${b.toString("base64")}` : "";
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
