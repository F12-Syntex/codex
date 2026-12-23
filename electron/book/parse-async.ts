/**
 * Book parsing for the app: disk cache first, then a worker thread, so opening a long book never
 * freezes the windows. If the worker can't run, the book is parsed here as before.
 */

import path from "path";
import { Worker } from "worker_threads";
import type { BookContentV2 } from "../shared/pipeline/types";
import { IMAGE_FORMAT_RE } from "../shared/comic/types";
import { cacheFileFor, readCachedBook } from "./parse-disk-cache";

const WORKER = path.join(__dirname, "parse-worker.js");

function parseInWorker(filePath: string, format: string, cacheFile: string | null): Promise<BookContentV2> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { filePath, format, cacheFile } });
    worker.once("message", resolve);
    worker.once("error", reject);
    // After a message this is a no-op; it only matters when the worker died without answering.
    worker.once("exit", (code) => reject(new Error(`parse worker exited (${code})`)));
  });
}

/** `cacheDir: null` turns the disk cache off. `key` identifies this version of the file. */
export function createBookParser(cacheDir: string | null) {
  return async (filePath: string, format: string, key: string): Promise<BookContentV2> => {
    // Comics are only page links here, and the open archive is shared with the comic reader: in a
    // worker a RAR would be unpacked a second time.
    if (IMAGE_FORMAT_RE.test(format)) return (await import("../book-parser")).parseBookContentV2(filePath, format);
    const cacheFile = cacheDir ? cacheFileFor(cacheDir, `${key}|${format}`) : null;
    const cached = cacheFile ? await readCachedBook(cacheFile) : null;
    if (cached) return cached;
    try {
      return await parseInWorker(filePath, format, cacheFile);
    } catch (err) {
      console.warn("[book-parser] worker failed; parsing on the main thread", err);
      const { parseBookContentV2 } = await import("../book-parser");
      return parseBookContentV2(filePath, format);
    }
  };
}
