/**
 * Book parsing for the app: disk cache first, then a worker thread, so opening a long book never
 * freezes the windows. If the worker can't run, the book is parsed here as before.
 */

import path from "path";
import { Worker } from "worker_threads";
import type { BookContentV2 } from "../shared/pipeline/types";
import { IMAGE_FORMAT_RE } from "../shared/comic/types";
import { cacheFileFor, openCachedBook, type StoredBook } from "./parse-disk-cache";

const WORKER = path.join(__dirname, "parse-worker.js");

/** Null: the worker stored it in `cacheFile`. */
function parseInWorker(filePath: string, format: string, cacheFile: string | null): Promise<BookContentV2 | null> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { filePath, format, cacheFile } });
    worker.once("message", resolve);
    worker.once("error", reject);
    // After a message this is a no-op; it only matters when the worker died without answering.
    worker.once("exit", (code) => reject(new Error(`parse worker exited (${code})`)));
  });
}

/** What parsing gives: a book in the cache, to read piece by piece, or one that can't be kept there. */
export type ParsedBook = { stored: StoredBook } | BookContentV2;

/** `cacheDir: null` turns the disk cache off. `key` identifies this version of the file. */
export function createBookParser(cacheDir: string | null) {
  return async (filePath: string, format: string, key: string): Promise<ParsedBook> => {
    // Comics are only page links here, and the open archive is shared with the comic reader: in a
    // worker a RAR would be unpacked a second time.
    if (IMAGE_FORMAT_RE.test(format)) return (await import("../book-parser")).parseBookContentV2(filePath, format);
    const cacheFile = cacheDir ? cacheFileFor(cacheDir, `${key}|${format}`) : null;
    const cached = cacheFile ? await openCachedBook(cacheFile) : null;
    if (cached) return { stored: cached };
    try {
      const book = await parseInWorker(filePath, format, cacheFile);
      if (book) return book;
      const stored = await openCachedBook(cacheFile!);
      if (stored) return { stored };
      throw new Error("the parsed book can't be read back");
    } catch (err) {
      console.warn("[book-parser] worker failed; parsing on the main thread", err);
      const { parseBookContentV2 } = await import("../book-parser");
      return parseBookContentV2(filePath, format);
    }
  };
}
