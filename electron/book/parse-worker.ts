/** Worker entry: parse one book off the main thread and store the result. See `parse-async.ts`. */

import { parentPort, workerData } from "worker_threads";
import { parseBookContentV2 } from "../book-parser";
import { buildOutline } from "./outline";
import { writeCachedBook } from "./parse-disk-cache";

const { filePath, format, cacheFile } = workerData as { filePath: string; format: string; cacheFile: string | null };

void parseBookContentV2(filePath, format).then(async (book) => {
  // Null: it is in the cache. Handing a whole novel over would freeze the main process.
  parentPort!.postMessage(cacheFile && writeCachedBook(cacheFile, book, await buildOutline(book)) ? null : book);
});
