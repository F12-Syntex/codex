/**
 * Watched folders. File system events only say "look again": every change triggers a cheap walk of
 * the folder that compares paths with the library, so missed or doubled events don't matter.
 * A file is imported once it has stopped changing, so half-copied downloads are left alone.
 */

import fs from "fs";
import type { SqlDb } from "../../db/sql";
import type { ImportResult, WatchState } from "../../shared/library/files";
import { extensionOf } from "../../shared/library/formats";
import { emptyResult, walkFolder, type FoundFile, type Importer } from "./importer";

const FOLDERS_KEY = "watchFolders";
/** Existing settings key: "import new files automatically". */
const ENABLED_KEY = "autoScan";
const LEGACY_FOLDER_KEY = "libraryPath";

const SETTLE_MS = 1500;
/** Unreachable folders (unplugged, offline) are tried again this often. */
const RETRY_MS = 60_000;
/** Give up waiting for a file that never looks finished, and import it as it is. */
const MAX_WAITS = 40;

const ZIPPED = new Set(["epub", "cbz", "fbz", "fb2.zip"]);

/** A ZIP's index is at its very end, so a file still being copied doesn't have one. */
function zipLooksComplete(file: string): boolean {
  if (!ZIPPED.has(extensionOf(file))) return true;
  try {
    const fd = fs.openSync(file, "r");
    try {
      const size = fs.fstatSync(fd).size;
      const buf = Buffer.alloc(Math.min(size, 65_557));
      fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      return buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) >= 0;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false; // locked by the program that is writing it
  }
}

const isDir = (p: string): boolean => {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
};

export interface FolderWatcherDeps {
  db: SqlDb;
  importer: Importer;
  onImported: (r: ImportResult) => void;
  settleMs?: number;
  /** How soon to look again at a book that couldn't be moved because it was open. */
  deferMs?: number;
}

export class FolderWatcher {
  private readonly watchers = new Map<string, fs.FSWatcher>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** Files seen once, waiting to be the same size on the next look. */
  private readonly pending = new Map<string, { size: number; mtimeMs: number; waits: number }>();
  private retry: NodeJS.Timeout | null = null;
  private readonly settleMs: number;
  private readonly deferMs: number;

  constructor(private readonly deps: FolderWatcherDeps) {
    this.settleMs = deps.settleMs ?? SETTLE_MS;
    this.deferMs = deps.deferMs ?? 30_000;
  }

  // ── Settings ──

  private setting(key: string): string | null {
    return this.deps.db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key])?.value ?? null;
  }
  private save(key: string, value: string): void {
    this.deps.db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, value]);
  }

  folders(): string[] {
    const raw = this.setting(FOLDERS_KEY);
    if (raw === null) {
      const legacy = this.setting(LEGACY_FOLDER_KEY); // the single "library folder" of earlier versions
      return legacy ? [legacy] : [];
    }
    try {
      const list = JSON.parse(raw) as unknown;
      return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string" && !!p) : [];
    } catch {
      return [];
    }
  }

  get enabled(): boolean {
    return this.setting(ENABLED_KEY) === "true";
  }

  state(): WatchState {
    return { enabled: this.enabled, folders: this.folders().map((p) => ({ path: p, available: isDir(p) })) };
  }

  addFolder(folder: string): void {
    const list = this.folders();
    if (!list.includes(folder)) list.push(folder);
    this.save(FOLDERS_KEY, JSON.stringify(list));
    // The first folder turns watching on: that is what adding a watched folder means.
    if (this.setting(ENABLED_KEY) === null || list.length === 1) this.save(ENABLED_KEY, "true");
    this.sync();
  }

  removeFolder(folder: string): void {
    this.save(FOLDERS_KEY, JSON.stringify(this.folders().filter((p) => p !== folder)));
    this.sync();
  }

  setEnabled(on: boolean): void {
    this.save(ENABLED_KEY, String(on));
    this.sync();
    if (on) for (const f of this.folders()) this.schedule(f, 0);
  }

  // ── Watching ──

  /** Start with the app: watch, and pick up whatever arrived while Codex was closed. */
  start(): void {
    this.sync();
    if (this.enabled) for (const f of this.folders()) this.schedule(f, 0);
  }

  stop(): void {
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    if (this.retry) clearInterval(this.retry);
    this.retry = null;
    this.pending.clear();
  }

  private sync(): void {
    const want = new Set(this.enabled ? this.folders() : []);
    for (const [folder, w] of this.watchers) {
      if (want.has(folder)) continue;
      w.close();
      this.watchers.delete(folder);
    }
    for (const folder of want) if (!this.watchers.has(folder)) this.watch(folder);
    if (want.size && !this.retry) {
      this.retry = setInterval(() => this.reconnect(), RETRY_MS);
      this.retry.unref?.();
    } else if (!want.size && this.retry) {
      clearInterval(this.retry);
      this.retry = null;
    }
  }

  private watch(folder: string): boolean {
    if (!isDir(folder)) return false;
    try {
      const w = fs.watch(folder, { recursive: true }, () => this.schedule(folder));
      w.on("error", () => { w.close(); this.watchers.delete(folder); });
      this.watchers.set(folder, w);
      return true;
    } catch (err) {
      console.warn(`[library] can't watch "${folder}"`, err);
      return false;
    }
  }

  private reconnect(): void {
    for (const folder of this.enabled ? this.folders() : []) {
      const w = this.watchers.get(folder);
      if (w && !isDir(folder)) { w.close(); this.watchers.delete(folder); }
      else if (!w && this.watch(folder)) this.schedule(folder, 0);
    }
  }

  private schedule(folder: string, delay = this.settleMs): void {
    clearTimeout(this.timers.get(folder));
    this.timers.set(folder, setTimeout(() => {
      this.timers.delete(folder);
      void this.look(folder);
    }, delay));
  }

  private async look(folder: string): Promise<void> {
    const found = await this.newFiles(folder);
    if (!this.enabled || !this.folders().includes(folder)) return;
    const ready: FoundFile[] = [];
    let waiting = false;
    for (const f of found) {
      const before = this.pending.get(f.path);
      const steady = !!before && before.size === f.size && before.mtimeMs === f.mtimeMs;
      if ((steady && zipLooksComplete(f.path)) || (before && before.waits >= MAX_WAITS)) {
        ready.push(f);
        this.pending.delete(f.path);
      } else {
        this.pending.set(f.path, { size: f.size, mtimeMs: f.mtimeMs, waits: (before?.waits ?? 0) + 1 });
        waiting = true;
      }
    }
    if (ready.length) {
      const r = await this.deps.importer.importFound(ready);
      if (r.added || r.moved) this.deps.onImported(r);
      // A moved book that is open in a reader waits until it is closed.
      if (r.existing && !waiting && !this.timers.has(folder)) this.schedule(folder, this.deferMs);
    }
    if (waiting && !this.timers.has(folder)) this.schedule(folder);
  }

  private async newFiles(folder: string): Promise<FoundFile[]> {
    const { db } = this.deps;
    const all = await walkFolder(folder);
    const skip = new Set([
      ...db.all<{ p: string }>("SELECT filePath AS p FROM items").map((r) => r.p),
      ...db.all<{ p: string }>("SELECT filePath AS p FROM excluded_paths").map((r) => r.p),
    ]);
    return all.filter((f) => !skip.has(f.path));
  }

  /** "Scan now": everything new in every folder, without waiting for files to settle. */
  async scanNow(only?: string): Promise<ImportResult> {
    const total = emptyResult();
    for (const folder of only ? [only] : this.folders()) {
      const r = await this.deps.importer.importFound(await this.newFiles(folder));
      total.paths.push(...r.paths);
      for (const k of ["added", "books", "comics", "comicsSkipped", "existing", "moved", "unsupported", "failed"] as const) total[k] += r[k];
    }
    return total;
  }
}
