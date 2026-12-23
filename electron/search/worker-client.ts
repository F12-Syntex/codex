/** Main-side handle on `worker.ts`: started on first use, stopped when idle, restarted after a crash. */

import path from "path";
import { Worker } from "worker_threads";
import type { BookSourceChapter } from "../knowledge/search";
import type { BookScope, RawHit, RawResult } from "./library";

export interface ParsedBook {
  parserVersion: number;
  isImageBook: boolean;
  chapters: BookSourceChapter[];
}

type Op =
  | { op: "parse"; filePath: string; format: string }
  | { op: "search"; query: string; scopes: BookScope[] }
  | { op: "book"; query: string; scope: BookScope; partial: boolean };
export interface WorkerRequest { id: number; req: Op }
export interface WorkerResponse { id: number; value?: unknown; error?: string }

/** What the search service needs done off the main thread. Tests run it in-process. */
export interface SearchEngine {
  parse(filePath: string, format: string): Promise<ParsedBook>;
  search(query: string, scopes: BookScope[]): Promise<RawResult>;
  book(query: string, scope: BookScope, partial: boolean): Promise<RawHit[]>;
}

const IDLE_MS = 60_000;

class Channel {
  private worker: Worker | null = null;
  private seq = 0;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private readonly waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();

  constructor(private readonly dbPath: string) {}

  call<T>(req: Op): Promise<T> {
    if (this.idle) clearTimeout(this.idle);
    const worker = (this.worker ??= this.start());
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ id, req } satisfies WorkerRequest);
    });
  }

  private start(): Worker {
    const worker = new Worker(path.join(__dirname, "worker.js"), { workerData: { dbPath: this.dbPath } });
    worker.unref(); // never keeps the app from quitting
    worker.on("message", (res: WorkerResponse) => {
      const w = this.waiting.get(res.id);
      this.waiting.delete(res.id);
      if (res.error !== undefined) w?.reject(new Error(res.error));
      else w?.resolve(res.value);
      if (this.waiting.size === 0) {
        this.idle = setTimeout(() => this.stop(new Error("search worker idle")), IDLE_MS);
        this.idle.unref?.();
      }
    });
    const gone = (err: Error) => {
      if (this.worker === worker) this.stop(err);
    };
    worker.on("error", gone);
    worker.on("exit", (code) => gone(new Error(`search worker exited (${code})`)));
    return worker;
  }

  private stop(err: Error): void {
    const worker = this.worker;
    this.worker = null;
    for (const w of this.waiting.values()) w.reject(err);
    this.waiting.clear();
    void worker?.terminate();
  }
}

/** Two threads, so a query never waits for a long book to be parsed. */
export function createWorkerEngine(dbPath: string): SearchEngine {
  const parser = new Channel(dbPath);
  const reader = new Channel(dbPath);
  return {
    parse: (filePath, format) => parser.call({ op: "parse", filePath, format }),
    search: (query, scopes) => reader.call({ op: "search", query, scopes }),
    book: (query, scope, partial) => reader.call({ op: "book", query, scope, partial }),
  };
}
