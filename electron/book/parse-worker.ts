/** Worker entry: parse one book off the main thread and store the result. See `parse-async.ts`. */

import { parentPort, workerData } from "worker_threads";
import { parseBookContentV2 } from "../book-parser";
import { writeCachedBook } from "./parse-disk-cache";

const { filePath, format, cacheFile } = workerData as { filePath: string; format: string; cacheFile: string | null };

void parseBookContentV2(filePath, format).then((book) => {
  parentPort!.postMessage(book);
  if (cacheFile) writeCachedBook(cacheFile, book);
});
