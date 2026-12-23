/**
 * Worker thread for the two slow parts of text search, so neither can freeze the windows:
 * parsing whole books for the index, and queries (a common word can match most of the library).
 * It only reads the database; all writes stay on the main process's connection.
 */

import { parentPort, workerData } from "worker_threads";
import { wrapBetterSqlite, type SqlDb } from "../db/sql";
import { searchLibrary, searchOneBook } from "./library";
import type { ParsedBook, WorkerRequest, WorkerResponse } from "./worker-client";

let db: SqlDb | null = null;

function openDb(): SqlDb {
  if (!db) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Database = require("better-sqlite3") as typeof import("better-sqlite3");
    db = wrapBetterSqlite(new Database((workerData as { dbPath: string }).dbPath, { readonly: true, fileMustExist: true }));
  }
  return db;
}

type ParserBook = Awaited<ReturnType<typeof import("../book-parser")["parseBookContentV2"]>>;

async function parse(filePath: string, format: string): Promise<ParsedBook> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { parseBookContentV2 } = require("../book-parser") as typeof import("../book-parser");
  const book = await parseBookContentV2(filePath, format);
  if (isNotice(book)) throw new Error(book.chapters[0].paras[0].text);
  return toParsedBook(book);
}

/** The parser reports a file it can't read as a book with one "Error" page; don't index that. */
function isNotice(b: ParserBook): boolean {
  return b.chapters.length === 1 && b.toc.length === 0 && b.chapters[0].paras.length === 1
    && /^(Error|Unsupported Format|Empty)$/.test(b.chapters[0].title);
}

/** Only what the index stores: the html and legacy mirrors would double the copy to main. */
function toParsedBook(b: ParserBook): ParsedBook {
  return {
    parserVersion: b.parserVersion,
    isImageBook: b.isImageBook,
    chapters: b.isImageBook
      ? []
      : b.chapters.map((c) => ({
          index: c.index, id: c.id, title: c.title, sourceHash: c.sourceHash,
          paras: c.paras.map((p) => ({ id: p.id, kind: p.kind, text: p.text })),
        })),
  };
}

async function handle(req: WorkerRequest["req"]): Promise<unknown> {
  switch (req.op) {
    case "parse": return parse(req.filePath, req.format);
    case "search": return searchLibrary(openDb(), req.query, req.scopes);
    case "book": return searchOneBook(openDb(), req.query, req.scope, req.partial);
  }
}

parentPort?.on("message", ({ id, req }: WorkerRequest) => {
  handle(req).then(
    (value): WorkerResponse => ({ id, value }),
    (err): WorkerResponse => ({ id, error: err instanceof Error ? err.message : String(err) }),
  ).then((res) => parentPort!.postMessage(res));
});
