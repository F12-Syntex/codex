/**
 * Library folder scan. Reading a book's metadata means opening its whole archive (~25 ms and a
 * cover's worth of base64 each), so known files are filtered out by path first and new ones are
 * read one at a time, yielding to the event loop so windows stay responsive.
 *
 * No `electron` import; everything is injected (electron/library-scan.test.ts).
 */

import fs from "fs";
import path from "path";

export const SUPPORTED_EXTENSIONS = [".epub", ".pdf", ".cbz", ".cbr", ".mobi"];

const BATCH = 20;

export interface ScanDeps<Row, Item> {
  /** Paths that must not be read again: already in the library (any section) or deleted by the user. */
  skip: () => ReadonlySet<string>;
  /** Read one file's metadata. A throw skips the file. */
  read: (filePath: string) => Row | Promise<Row>;
  /** Persist a batch; returns the rows actually added. */
  add: (rows: Row[]) => Item[];
}

/** Every supported book under `dir`, recursively. Unreadable folders are skipped. */
export async function listBookFiles(dir: string): Promise<string[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await listBookFiles(full));
    else if (SUPPORTED_EXTENSIONS.includes(path.extname(e.name).toLowerCase())) out.push(full);
  }
  return out;
}

/** Read and add `files`, in batches, giving the event loop a turn after each one. */
export async function addBookFiles<Row, Item>(files: readonly string[], deps: Pick<ScanDeps<Row, Item>, "read" | "add">): Promise<Item[]> {
  const added: Item[] = [];
  let batch: Row[] = [];
  for (const file of files) {
    try {
      batch.push(await deps.read(file));
    } catch (err) {
      console.warn(`[library] skipped "${file}":`, err);
    }
    if (batch.length >= BATCH) {
      added.push(...deps.add(batch));
      batch = [];
    }
    await new Promise((r) => setImmediate(r));
  }
  if (batch.length > 0) added.push(...deps.add(batch));
  return added;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Scan a folder and add what's new. Scans run one after another: the library scans the same folder
 * once per section at launch, and the second pass must see what the first one added.
 */
export function scanLibraryFolder<Row, Item>(dir: string, deps: ScanDeps<Row, Item>): Promise<Item[]> {
  const run = queue.then(async () => {
    const files = await listBookFiles(dir);
    const skip = deps.skip();
    return addBookFiles(files.filter((f) => !skip.has(f)), deps);
  });
  queue = run.catch(() => undefined);
  return run;
}
