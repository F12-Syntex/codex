/**
 * RPC handlers for importing, watched folders, duplicates and backups. Called once from `main.ts`
 * after `registerAll`. Dialogs and paths are injected, so nothing here imports `electron`.
 */

import type { AreaContext } from "../../ipc/context";
import { runMigrations } from "../../db/migrate";
import type { SqlDb } from "../../db/sql";
import { isBookOpen } from "../../book/windows";
import type { ExtractedMetadata } from "../../metadata";
import { COMICS_ENABLED } from "../../shared/features";
import { DIALOG_EXTENSIONS } from "../../shared/library/formats";
import type { ImportPlace } from "../../shared/library/files";
import { libraryMigrations } from "../schema";
import { heatMigrations } from "../../heat/schema";
import { speechMigrations } from "../../speech/schema";
import { statsMigrations } from "../../stats/schema";
import { BACKUP_EXT, BackupService, defaultBackupName } from "./backup";
import { dismissDuplicates, findDuplicates, mergeDuplicates } from "./duplicates";
import { Importer, moveMisfiledComics } from "./importer";
import { libraryFilesMigrations } from "./schema";
import { FolderWatcher } from "./watcher";

export interface FileFilter { name: string; extensions: string[] }

export interface LibraryFilesDeps {
  readMetadata: (filePath: string) => ExtractedMetadata | Promise<ExtractedMetadata>;
  /** Inline covers came in with a backup: move them to where covers are kept. */
  storeCovers?: () => void;
  /** These covers' books left the library. */
  releaseCovers?: (covers: string[]) => void;
  /** Each resolves to [] / null when the reader cancels. */
  chooseFiles: (title: string, filters: FileFilter[], many: boolean) => Promise<string[]>;
  chooseFolder: (title: string) => Promise<string | null>;
  chooseSave: (title: string, name: string, filters: FileFilter[]) => Promise<string | null>;
  showFolder: (dir: string) => void;
  relaunch: () => void;
  dataDir: string;
  booksDir: string;
  appVersion: string;
  openFile: (file: string) => SqlDb;
}

const AREA = [{ area: "library-files", migrations: libraryFilesMigrations }];
/** Areas that main registers outside `AREA_MIGRATIONS`. Older backups need them too: the stats area fills in days read from old activity. */
export const OTHER_AREAS = [
  { area: "library", migrations: libraryMigrations },
  { area: "stats", migrations: statsMigrations },
  { area: "speech", migrations: speechMigrations },
  { area: "heat", migrations: heatMigrations },
];
const BACKUP_FILTERS: FileFilter[] = [{ name: "Codex backup", extensions: [BACKUP_EXT, "db"] }];

export interface LibraryFiles { importer: Importer; watcher: FolderWatcher; backups: BackupService }

export function registerLibraryFiles(ctx: AreaContext, deps: LibraryFilesDeps): LibraryFiles {
  const { db } = ctx;
  const report = runMigrations(db, AREA);
  if (report.errors.length) console.error("[library] file migrations failed", report.errors);
  const fixed = moveMisfiledComics(db);
  if (fixed) console.log(`[library] moved ${fixed} comics out of Books`);

  const changed = () => {
    for (const w of ctx.getWindows()) if (!w.isDestroyed()) w.webContents.send("library:items-changed");
  };
  const importer = new Importer({
    db,
    readMetadata: deps.readMetadata,
    isOpen: (p) => isBookOpen(p),
    onProgress: (done, total) => ctx.broadcast("library:event", { type: "import", done, total }),
  });
  const watcher = new FolderWatcher({
    db,
    importer,
    onImported: (result) => {
      changed();
      ctx.broadcast("library:event", { type: "watched", result });
    },
  });
  const backups = new BackupService({
    db,
    dataDir: deps.dataDir,
    booksDir: deps.booksDir,
    appVersion: deps.appVersion,
    snapshot: (target) => { db.run("VACUUM INTO ?", [target]); },
    openFile: deps.openFile,
    migrate: (d) => { runMigrations(d); runMigrations(d, [...OTHER_AREAS, ...AREA]); },
    isOpen: (p) => isBookOpen(p),
    onProgress: (done, total) => ctx.broadcast("library:event", { type: "backup", done, total }),
  });

  const placeArg = (p: unknown): ImportPlace | undefined => {
    const v = p as Partial<ImportPlace> | null;
    return v && typeof v.section === "string" && typeof v.view === "string" ? { section: v.section, view: v.view } : undefined;
  };
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : []);
  const numbers = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []);
  const pathOf = (id: number) => db.get<{ filePath: string }>("SELECT filePath FROM items WHERE id = ?", [id])?.filePath;

  ctx.handle("library:import:dialog", async (_m, place) => {
    const files = await deps.chooseFiles("Import files", [{ name: COMICS_ENABLED ? "Books and comics" : "Books", extensions: DIALOG_EXTENSIONS }, { name: "All files", extensions: ["*"] }], true);
    if (files.length === 0) return null;
    const r = await importer.importPaths(files, placeArg(place));
    changed();
    return r;
  });
  ctx.handle("library:import:paths", async (_m, paths, place) => {
    const r = await importer.importPaths(strings(paths), placeArg(place));
    changed();
    return r;
  });

  ctx.handle("library:watch:get", () => watcher.state());
  ctx.handle("library:watch:add", async () => {
    const folder = await deps.chooseFolder("Choose a folder to watch");
    if (!folder) return { state: watcher.state(), result: null };
    watcher.addFolder(folder);
    const result = await watcher.scanNow(folder);
    changed();
    return { state: watcher.state(), result };
  });
  ctx.handle("library:watch:remove", (_m, folder) => { watcher.removeFolder(String(folder)); return watcher.state(); });
  ctx.handle("library:watch:enable", (_m, on) => { watcher.setEnabled(on === true); return watcher.state(); });
  ctx.handle("library:watch:scan", async () => {
    const r = await watcher.scanNow();
    changed();
    return r;
  });

  ctx.handle("library:duplicates:find", () => findDuplicates(db));
  ctx.handle("library:duplicates:merge", async (_m, keepId, removeIds) => {
    const ids = numbers(removeIds);
    if (!Number.isInteger(keepId) || ids.length === 0) throw new Error("Choose which copy to keep.");
    if ([keepId, ...ids].some((id) => { const p = pathOf(id); return p !== undefined && isBookOpen(p); })) {
      throw new Error("One of these books is open. Close it first, then try again.");
    }
    backups.keepCopy("before removing duplicates");
    const covers = ids.map((id) => db.get<{ cover: string }>("SELECT cover FROM items WHERE id = ?", [id])?.cover ?? "").filter(Boolean);
    await mergeDuplicates(db, keepId, ids);
    deps.releaseCovers?.(covers);
    changed();
  });
  ctx.handle("library:duplicates:dismiss", (_m, ids) => dismissDuplicates(db, numbers(ids)));

  ctx.handle("library:backup:create", async (_m, opts) => {
    const target = await deps.chooseSave("Back up your library", defaultBackupName(), [BACKUP_FILTERS[0]]);
    return target ? backups.create(target, { includeBooks: opts?.includeBooks === true }) : null;
  });
  ctx.handle("library:backup:pick", async () => {
    const [file] = await deps.chooseFiles("Choose a backup", BACKUP_FILTERS, false);
    return file ? backups.pick(file) : null;
  });
  ctx.handle("library:backup:restore", async (_m, mode) => {
    const r = await backups.restore(mode === "replace" ? "replace" : "merge");
    if (r.restarting) setTimeout(deps.relaunch, 400); // let the answer reach the window first
    else {
      deps.storeCovers?.();
      changed();
    }
    return r;
  });
  ctx.handle("library:backup:show-copies", () => deps.showFolder(backups.copiesDir));

  return { importer, watcher, backups };
}
