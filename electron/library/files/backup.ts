/**
 * One-file backups. A `.codexbackup` is a ZIP with:
 *   manifest.json   what is inside, and which version of Codex made it
 *   codex.db        a compact copy of the whole database, without API keys or search indexes
 *   books/…         the book files themselves, if asked for
 *
 * Restoring either adds what is missing ("merge", the default: nothing already here changes) or
 * swaps the whole library ("replace"). Both first keep a copy of the library as it is now in the
 * `backups` folder; those plain `.db` copies can be restored too.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { pipeline } from "stream/promises";
import yauzl from "yauzl";
import yazl from "yazl";
import type { SqlDb } from "../../db/sql";
import type { BackupPreview, BackupResult, RestoreMode, RestoreResult } from "../../shared/library/files";
import { localPictures } from "../../book/formats/html";
import { formatOf } from "../../shared/library/formats";
import { MACHINE_SETTINGS, mergeDatabase, relinkItem, SECRET_SETTINGS } from "./book-data";
import { fingerprintOf } from "./fingerprint";

export const BACKUP_EXT = "codexbackup";
const FORMAT_VERSION = 1;
const PENDING = "codex.restore.db";
const COPIES_DIR = "backups";
const KEEP_COPIES = 5;
const COVER_TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };

/** A problem to show as it is. */
export class BackupError extends Error {}

interface ManifestFile {
  path: string;
  entry: string;
  size: number;
  fingerprint: string;
  /** Web pages: pictures from the page's folder, with their path below it. */
  pictures?: { rel: string; entry: string; size: number }[];
}
interface Manifest {
  kind: "codex-backup";
  formatVersion: number;
  appVersion: string;
  createdAt: string;
  items: number;
  files: ManifestFile[];
}

export interface BackupDeps {
  db: SqlDb;
  /** Codex's data folder (holds `codex.db`). */
  dataDir: string;
  /** Where book files from a backup are put when they aren't on this computer. */
  booksDir: string;
  appVersion: string;
  /** Write a compact copy of the live database to a new file. */
  snapshot: (target: string) => void;
  openFile: (file: string) => SqlDb;
  /** Bring an older database up to this version's tables. */
  migrate: (db: SqlDb) => void;
  isOpen?: (filePath: string) => boolean;
  onProgress?: (done: number, total: number) => void;
}

const stamp = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
};

export function defaultBackupName(): string {
  return `Codex ${stamp().slice(0, 10)}.${BACKUP_EXT}`;
}

const isFile = (p: string): boolean => {
  try { return fs.statSync(p).isFile(); } catch { return false; }
};

function friendly(err: unknown): Error {
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === "ENOSPC") return new BackupError("There isn't enough free disk space.");
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") return new BackupError("Codex isn't allowed to write there. Choose another folder.");
  return err instanceof Error ? err : new Error(String(err));
}

export class BackupService {
  private picked: { file: string; manifest: Manifest | null; dbFile: string } | null = null;
  private busy = false;

  constructor(private readonly deps: BackupDeps) {}

  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (this.busy) throw new BackupError("A backup or restore is already running.");
    this.busy = true;
    try {
      return await fn();
    } catch (err) {
      throw friendly(err);
    } finally {
      this.busy = false;
    }
  }

  private temp(): string {
    return path.join(this.deps.dataDir, `codex-${crypto.randomBytes(6).toString("hex")}.tmp`);
  }

  // ── Create ──

  create(target: string, opts: { includeBooks: boolean }): Promise<BackupResult> {
    return this.exclusive(async () => {
      const dbFile = this.temp(), partial = `${target}.partial`;
      try {
        this.deps.snapshot(dbFile);
        const copy = this.deps.openFile(dbFile);
        let items: { filePath: string }[];
        try {
          copy.exec("PRAGMA journal_mode = DELETE");
          this.inlineCovers(copy);
          this.strip(copy);
          items = copy.all<{ filePath: string }>("SELECT filePath FROM items ORDER BY id");
        } finally {
          copy.close();
        }

        const files: ManifestFile[] = [];
        const pictures: { file: string; entry: string }[] = [];
        let skipped = 0;
        if (opts.includeBooks) {
          for (const [i, { filePath }] of items.entries()) {
            try {
              const p = await fingerprintOf(filePath);
              const id = String(i + 1).padStart(5, "0");
              const file: ManifestFile = { path: filePath, entry: `books/${id}${path.extname(filePath)}`, size: p.size, fingerprint: p.fingerprint };
              if (formatOf(filePath) === "HTML") {
                const found = localPictures(fs.readFileSync(filePath), path.dirname(filePath));
                if (found.length) file.pictures = found.map((x, n) => {
                  const entry = `books/${id}/${n + 1}${path.extname(x.file)}`;
                  pictures.push({ file: x.file, entry });
                  return { rel: x.rel, entry, size: fs.statSync(x.file).size };
                });
              }
              files.push(file);
            } catch {
              skipped++; // the file is missing; its notes are still in the database
            }
          }
        }
        const manifest: Manifest = {
          kind: "codex-backup", formatVersion: FORMAT_VERSION, appVersion: this.deps.appVersion,
          createdAt: new Date().toISOString(), items: items.length, files,
        };

        const zip = new yazl.ZipFile();
        const done = new Promise<void>((resolve, reject) => {
          (zip as unknown as NodeJS.EventEmitter).on("error", reject); // a book file vanished or can't be read
          pipeline(zip.outputStream, this.counter(files.reduce((n, f) => n + f.size + (f.pictures ?? []).reduce((m, x) => m + x.size, 0), 0)), fs.createWriteStream(partial)).then(resolve, reject);
        });
        zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), "manifest.json");
        zip.addFile(dbFile, "codex.db");
        for (const f of files) zip.addFile(f.path, f.entry, { compress: false }); // book files are already compressed
        for (const x of pictures) zip.addFile(x.file, x.entry, { compress: false });
        zip.end();
        await done;

        const check = await readManifest(partial);
        if (check.items !== items.length) throw new BackupError("The backup didn't come out right. Please try again.");
        await fs.promises.rename(partial, target);
        return { path: target, size: fs.statSync(target).size, items: items.length, bookFiles: files.length, skippedFiles: skipped };
      } finally {
        fs.rmSync(dbFile, { force: true });
        fs.rmSync(partial, { force: true });
      }
    });
  }

  private async *count(source: AsyncIterable<Buffer | string>, total: number): AsyncGenerator<Buffer | string> {
    let bytes = 0, last = 0;
    for await (const chunk of source) {
      bytes += chunk.length;
      if (total && Date.now() - last > 200) { last = Date.now(); this.deps.onProgress?.(Math.min(bytes, total), total); }
      yield chunk;
    }
  }
  private counter(total: number) {
    return (source: AsyncIterable<Buffer | string>) => this.count(source, total);
  }

  /**
   * Covers may be files in the data folder (`app://./covers/<name>`), which another computer
   * doesn't have and this one may delete later. Put the pictures themselves into the copy.
   */
  private inlineCovers(copy: SqlDb): void {
    copy.transaction(() => {
      for (const { id, cover } of copy.all<{ id: number; cover: string }>("SELECT id, cover FROM items WHERE cover LIKE 'app://./covers/%'")) {
        const name = path.basename(cover);
        const type = COVER_TYPES[path.extname(name).toLowerCase()];
        try {
          const data = fs.readFileSync(path.join(this.deps.dataDir, "covers", name));
          if (type) copy.run("UPDATE items SET cover = ? WHERE id = ?", [`data:${type};base64,${data.toString("base64")}`, id]);
        } catch { /* the picture is gone; the book still counts */ }
      }
    });
  }

  /** Take out API keys and everything Codex can rebuild. VACUUM leaves no trace in free pages. */
  private strip(copy: SqlDb): void {
    copy.exec("PRAGMA secure_delete = ON");
    for (const key of SECRET_SETTINGS) copy.run("DELETE FROM settings WHERE key = ?", [key]);
    const tables = copy.all<{ name: string; sql: string | null }>("SELECT name, sql FROM sqlite_master WHERE type = 'table'");
    const virtual = tables.filter((t) => /^\s*CREATE\s+VIRTUAL/i.test(t.sql ?? "")).map((t) => t.name);
    // Search text and bookkeeping go too, or a restored library would believe it is still indexed.
    const plain = tables.map((t) => t.name).filter((n) => /_fts_state$/.test(n) || n === "book_text" || n === "speech_audio" || /^search_(?!fts)/.test(n));
    const run = (sql: string): boolean => { try { copy.exec(sql); return true; } catch { return false; } };
    for (const n of virtual) {
      const t = `"${n.replace(/"/g, '""')}"`;
      // An index over another table's text is emptied with a command; one with its own text with DELETE.
      if (!run(`INSERT INTO ${t}(${t}) VALUES ('delete-all')`)) run(`DELETE FROM ${t}`);
    }
    for (const n of plain) run(`DELETE FROM "${n}"`);
    copy.exec("VACUUM");
  }

  // ── Look inside ──

  /** Open a backup for `restore()`. The file itself is only read. */
  pick(file: string): Promise<BackupPreview> {
    return this.exclusive(async () => {
      this.forget();
      const dbFile = this.temp();
      try {
        let manifest: Manifest | null = null;
        if (isSqlite(file)) fs.copyFileSync(file, dbFile);
        else {
          manifest = await readManifest(file);
          await extract(file, new Map([["codex.db", dbFile]]));
        }
        const src = this.openBackup(dbFile);
        try {
          this.deps.migrate(src);
          const here = new Set(this.deps.db.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath));
          const plan = this.plan(src, manifest);
          const items = src.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath);
          this.picked = { file, manifest, dbFile };
          return {
            name: path.basename(file),
            createdAt: manifest?.createdAt ?? fs.statSync(file).mtime.toISOString(),
            appVersion: manifest?.appVersion ?? null,
            items: items.length,
            newItems: items.filter((p) => !here.has(p) && !here.has(plan.paths.get(p) ?? p)).length,
            bookFiles: manifest?.files.length ?? 0,
          };
        } finally {
          src.close();
        }
      } catch (err) {
        fs.rmSync(dbFile, { force: true });
        throw err;
      }
    });
  }

  private openBackup(dbFile: string): SqlDb {
    const src = this.deps.openFile(dbFile);
    try {
      const ok = Object.values(src.get("PRAGMA quick_check") ?? {})[0];
      const tables = src.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
      if (ok !== "ok") throw new BackupError("This backup is damaged, so nothing was restored.");
      if (!tables.includes("items") || !tables.includes("settings")) throw new BackupError("This isn't a Codex backup.");
      return src;
    } catch (err) {
      src.close();
      if (err instanceof BackupError) throw err;
      throw new BackupError("This backup is damaged, so nothing was restored.");
    }
  }

  forget(): void {
    if (this.picked) fs.rmSync(this.picked.dbFile, { force: true });
    this.picked = null;
  }

  /** Where each book from the backup lives on this computer, and which files must be unpacked. */
  private plan(src: SqlDb, manifest: Manifest | null): { paths: Map<string, string>; unpack: ManifestFile[] } {
    const prints = (db: SqlDb) => db.all<{ file_path: string; fingerprint: string }>("SELECT file_path, fingerprint FROM library_files");
    const theirs = new Map(prints(src).map((r) => [r.file_path, r.fingerprint]));
    const packed = new Map((manifest?.files ?? []).map((f) => [f.path, f]));
    const here = new Set(this.deps.db.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath));
    const byPrint = new Map<string, string>();
    for (const r of prints(this.deps.db)) if (here.has(r.file_path) && isFile(r.file_path)) byPrint.set(r.fingerprint, r.file_path);

    const paths = new Map<string, string>();
    const unpack: ManifestFile[] = [];
    for (const { filePath } of src.all<{ filePath: string }>("SELECT filePath FROM items")) {
      if (isFile(filePath)) continue; // same place as before
      const twin = byPrint.get(packed.get(filePath)?.fingerprint ?? theirs.get(filePath) ?? "");
      const file = packed.get(filePath);
      if (twin) paths.set(filePath, twin);
      else if (file && formatOf(filePath)) unpack.push(file);
    }
    return { paths, unpack };
  }

  // ── Restore ──

  restore(mode: RestoreMode): Promise<RestoreResult> {
    return this.exclusive(async () => {
      const picked = this.picked;
      if (!picked) throw new BackupError("Choose a backup first.");
      const src = this.openBackup(picked.dbFile);
      const unpacked: string[] = [];
      let open = true;
      try {
        this.deps.migrate(src);
        const { paths, unpack: wanted } = this.plan(src, picked.manifest);
        const unpack: ManifestFile[] = [];
        for (const f of wanted) {
          // Unpacked by an earlier restore: use that file instead of making "Book (2)".
          const there = path.join(this.deps.booksDir, ...(f.pictures ? [folderName(f.path)] : []), safeName(f.path));
          const print = isFile(there) ? await fingerprintOf(there).catch(() => null) : null;
          if (print?.fingerprint === f.fingerprint) paths.set(f.path, there);
          else unpack.push(f);
        }
        const backedUp = src.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath);
        if (mode === "merge" && backedUp.some((p) => this.deps.isOpen?.(paths.get(p) ?? p))) {
          throw new BackupError("Close your open books first, then restore.");
        }
        if (unpack.length) {
          fs.mkdirSync(this.deps.booksDir, { recursive: true });
          const targets = new Map<string, string>();
          const taken = new Set<string>();
          for (const f of unpack) {
            if (f.pictures) {
              // A web page gets its own folder, with its pictures where it expects them.
              const home = freeName(this.deps.booksDir, folderName(f.path), taken);
              unpacked.push(home);
              targets.set(f.entry, path.join(home, safeName(f.path)));
              for (const x of f.pictures) {
                const to = path.join(home, ...x.rel.split("/").map(pictureName).filter(Boolean));
                fs.mkdirSync(path.dirname(to), { recursive: true });
                targets.set(x.entry, to);
              }
              continue;
            }
            const to = freeName(this.deps.booksDir, f.path, taken);
            targets.set(f.entry, to);
            unpacked.push(to);
          }
          await extract(picked.file, targets, (d) => this.deps.onProgress?.(d, targets.size));
          for (const f of unpack) {
            const to = targets.get(f.entry)!;
            if (!isFile(to) || (await fingerprintOf(to)).fingerprint !== f.fingerprint) throw new BackupError("A book inside this backup is damaged, so nothing was restored.");
            paths.set(f.path, to);
          }
        }
        const mapPath = (p: string) => paths.get(p) ?? p;
        const missingFiles = backedUp.filter((p) => !isFile(mapPath(p))).length;

        if (mode === "replace") {
          for (const [from, to] of paths) relinkItem(src, from, to);
          this.keepMachineSettings(src);
          src.exec("PRAGMA journal_mode = DELETE");
          src.close();
          open = false;
          // Swapped in by `applyPendingRestore` at the next start, before anything has the database open.
          fs.renameSync(picked.dbFile, path.join(this.deps.dataDir, PENDING));
          this.picked = null;
          return { items: backedUp.length, rows: 0, bookFiles: unpack.length, keptWikis: 0, missingFiles, restarting: true };
        }

        this.keepCopy("before restore");
        const report = this.deps.db.transaction(() => {
          // Books already here whose file is gone, and is in the backup: give them their file back.
          const here = new Set(this.deps.db.all<{ filePath: string }>("SELECT filePath FROM items").map((r) => r.filePath));
          for (const [from, to] of paths) if (here.has(from) && !here.has(to)) relinkItem(this.deps.db, from, to);
          const r = mergeDatabase(src, this.deps.db, mapPath);
          for (const f of src.all<{ file_path: string; size: number; mtime_ms: number; fingerprint: string }>("SELECT * FROM library_files")) {
            this.deps.db.run("INSERT OR IGNORE INTO library_files (file_path, size, mtime_ms, fingerprint) VALUES (?, ?, ?, ?)", [mapPath(f.file_path), f.size, f.mtime_ms, f.fingerprint]);
          }
          return r;
        });
        return { ...report, bookFiles: unpack.length, missingFiles, restarting: false };
      } catch (err) {
        for (const f of unpacked) fs.rmSync(f, { recursive: true, force: true });
        throw err;
      } finally {
        if (open) src.close();
        if (this.picked) this.forget();
      }
    });
  }

  /** API keys and folders belong to this computer, not to the backup. */
  private keepMachineSettings(pending: SqlDb): void {
    for (const key of MACHINE_SETTINGS) {
      pending.run("DELETE FROM settings WHERE key = ?", [key]);
      const mine = this.deps.db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
      if (mine) pending.run("INSERT INTO settings (key, value) VALUES (?, ?)", [key, mine.value]);
    }
  }

  // ── Copies kept on this computer ──

  get copiesDir(): string {
    return path.join(this.deps.dataDir, COPIES_DIR);
  }

  /** Keep the library as it is now, before a step that changes a lot of it. */
  keepCopy(why: string): string {
    fs.mkdirSync(this.copiesDir, { recursive: true });
    const file = freeName(this.copiesDir, `Library ${stamp()} ${why}.db`, new Set());
    this.deps.snapshot(file);
    const copy = this.deps.openFile(file);
    try {
      copy.exec("PRAGMA journal_mode = DELETE");
      this.inlineCovers(copy);
    } finally {
      copy.close();
    }
    pruneCopies(this.copiesDir);
    return file;
  }
}

function pruneCopies(dir: string): void {
  const old = fs.readdirSync(dir)
    .filter((n) => /^Library .*\.db$/.test(n))
    .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(KEEP_COPIES);
  for (const { n } of old) fs.rmSync(path.join(dir, n), { force: true });
}

/**
 * Finish a "replace" restore. Runs at startup before the database is opened. The library it
 * replaces is moved to the `backups` folder, never deleted. `checkpoint` folds the write-ahead log
 * into the old file so that the copy is complete on its own.
 */
export function applyPendingRestore(dataDir: string, checkpoint: (dbFile: string) => void): boolean {
  const pending = path.join(dataDir, PENDING), live = path.join(dataDir, "codex.db");
  if (!isFile(pending)) return false;
  const copies = path.join(dataDir, COPIES_DIR);
  fs.mkdirSync(copies, { recursive: true });
  if (isFile(live)) {
    try { checkpoint(live); } catch (err) { console.warn("[library] could not tidy the old database before replacing it", err); }
    const kept = freeName(copies, `Library ${stamp()} before restore.db`, new Set());
    fs.renameSync(live, kept);
    for (const s of ["-wal", "-shm"]) if (fs.existsSync(live + s)) fs.renameSync(live + s, kept + s);
  }
  fs.renameSync(pending, live);
  pruneCopies(copies);
  return true;
}

// ── Files ───────────────────────────────────────────────────────────────────

/** The file name of a path that may come from another operating system, safe to use on this one. */
function safeName(from: string): string {
  return (from.split(/[\\/]/).pop() ?? "").replace(/[<>:"|?*\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(-180) || "book";
}

/** One step of a picture's path below its page. Kept as it is where this system allows it: the page asks for it by that name. */
function pictureName(step: string): string {
  const name = process.platform === "win32" ? step.replace(/[<>:"|?*\\\u0000-\u001f]/g, "_").replace(/[. ]+$/, "") : step.replace(/\u0000/g, "_");
  return name === "." || name === ".." ? "" : name;
}

function folderName(from: string): string {
  return safeName(from).replace(/\.[^.]+$/, "") || "book";
}

/** A name in `dir` that isn't taken. */
function freeName(dir: string, from: string, taken: Set<string>): string {
  const base = safeName(from);
  const dot = base.lastIndexOf("."), stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : "";
  for (let n = 1; ; n++) {
    const p = path.join(dir, n === 1 ? base : `${stem} (${n})${ext}`);
    if (!taken.has(p.toLowerCase()) && !fs.existsSync(p)) { taken.add(p.toLowerCase()); return p; }
  }
}

function isSqlite(file: string): boolean {
  const fd = fs.openSync(file, "r");
  try {
    const b = Buffer.alloc(16);
    fs.readSync(fd, b, 0, 16, 0);
    return b.toString("latin1") === "SQLite format 3\0";
  } finally {
    fs.closeSync(fd);
  }
}

const NOT_A_BACKUP = "This isn't a Codex backup, or it is only partly copied.";

function eachEntry(file: string, visit: (e: yauzl.Entry, open: () => Promise<NodeJS.ReadableStream>) => Promise<boolean>): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (err, zip) => {
      if (err || !zip) return reject(new BackupError(NOT_A_BACKUP));
      const fail = (e: unknown) => { zip.close(); reject(e); };
      zip.on("error", fail);
      zip.on("end", () => resolve());
      zip.on("entry", (entry: yauzl.Entry) => {
        const open = () => new Promise<NodeJS.ReadableStream>((ok, no) => zip.openReadStream(entry, (e, s) => (e || !s ? no(e) : ok(s))));
        visit(entry, open).then((more) => { if (more) zip.readEntry(); else { zip.close(); resolve(); } }, fail);
      });
      zip.readEntry();
    });
  });
}

async function readManifest(file: string): Promise<Manifest> {
  let found: Manifest | null = null;
  await eachEntry(file, async (e, open) => {
    if (e.fileName !== "manifest.json") return true;
    if (e.uncompressedSize > 64 * 1024 * 1024) throw new BackupError(NOT_A_BACKUP);
    const parts: Buffer[] = [];
    for await (const c of await open()) parts.push(c as Buffer);
    try { found = JSON.parse(Buffer.concat(parts).toString("utf8")) as Manifest; } catch { /* reported below */ }
    return false;
  });
  const m = found as Manifest | null;
  if (m?.kind !== "codex-backup" || !Array.isArray(m.files)) throw new BackupError(NOT_A_BACKUP);
  if (m.formatVersion > FORMAT_VERSION) throw new BackupError("This backup was made by a newer version of Codex. Update Codex, then restore it.");
  return m;
}

/** Copy the named entries out. Names inside the ZIP are only looked up, never used as paths. */
async function extract(file: string, targets: Map<string, string>, onDone?: (n: number) => void): Promise<void> {
  let left = targets.size;
  await eachEntry(file, async (e, open) => {
    const to = targets.get(e.fileName);
    if (!to) return true;
    await pipeline(await open(), fs.createWriteStream(to));
    left--;
    onDone?.(targets.size - left);
    return left > 0;
  });
  if (left > 0) throw new BackupError(NOT_A_BACKUP);
}
