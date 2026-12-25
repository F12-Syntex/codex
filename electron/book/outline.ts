/**
 * A book's chapters without their text: names, first paragraphs and word counts. Chapter lists outside
 * the reader use it, so they never copy a whole novel into the window (over a second for a long one).
 * Outlines are kept beside the parsed books, named by the same key, so a book is counted once.
 */

import fs from "fs";
import path from "path";
import type { BookContentV2, BookOutline } from "../shared/pipeline/types";
import { countWords } from "../shared/reading-pace";

/** Bump when the stored shape or the way words are counted changes. */
const VERSION = 1;
/** Counting gives way to other work this often. */
const SLICE_MS = 8;

export async function buildOutline(book: BookContentV2): Promise<BookOutline> {
  const chapters: BookOutline["chapters"] = [];
  let since = performance.now();
  for (const c of book.chapters) {
    chapters.push({ id: c.id, paraId: c.paras[0]?.id ?? "", title: c.title, words: c.paras.reduce((n, p) => n + countWords(p.text), 0) });
    if (performance.now() - since < SLICE_MS) continue;
    await new Promise((r) => setImmediate(r));
    since = performance.now();
  }
  return { isImageBook: book.isImageBook, toc: book.toc ?? [], chapters };
}

export async function readOutline(file: string): Promise<BookOutline | null> {
  try {
    const { version, outline } = JSON.parse(await fs.promises.readFile(file, "utf8")) as { version: number; outline: BookOutline };
    return version === VERSION && Array.isArray(outline?.chapters) ? outline : null;
  } catch {
    return null; // missing or damaged: counted again
  }
}

export async function writeOutline(file: string, outline: BookOutline): Promise<void> {
  // Comics have no words, and a file that couldn't be read comes back as a one-chapter notice.
  if (outline.isImageBook || outline.chapters.length <= 1) return;
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify({ version: VERSION, outline }));
    await fs.promises.rename(tmp, file);
  } catch (err) {
    console.warn("[book-outline] write failed", err);
  }
}
