/** Import, watched folders, duplicates, backup and restore. The rule throughout: nothing a reader made is lost. */

import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import initSqlJs from "sql.js";
import type { Database as RawDb } from "sql.js";
import { wrapSqlJs } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import type { SqlDb } from "./db/sql";
import { OTHER_AREAS } from "./library/files/ipc";
import { ShelfStore } from "./library/shelf-store";
import { libraryFilesMigrations } from "./library/files/schema";
import { applyPendingRestore, BackupError, BackupService, type BackupDeps } from "./library/files/backup";
import { dismissDuplicates, findDuplicates, mergeDuplicates, normalizeAuthor, normalizeTitle } from "./library/files/duplicates";
import { Importer, moveMisfiledComics } from "./library/files/importer";
import { FolderWatcher } from "./library/files/watcher";
import { parseBookContent } from "./book-parser";
import { dataTables, mergeDatabase, moveBookData } from "./library/files/book-data";

let SQL: Awaited<ReturnType<typeof initSqlJs>>;
before(async () => { SQL = await initSqlJs(); });

/** The app's own base tables, taken from `database.ts` (which can't be loaded without Electron). */
const BASE = /db\.exec\(`([\s\S]*?)`\)/.exec(fs.readFileSync(path.join(__dirname, "..", "electron", "database.ts"), "utf8"))![1];

const migrate = (db: SqlDb) => {
  const quiet = () => {};
  const a = runMigrations(db, undefined, quiet);
  const b = runMigrations(db, [...OTHER_AREAS, { area: "library-files", migrations: libraryFilesMigrations }], quiet);
  assert.deepEqual([...a.errors, ...b.errors], []);
};

interface Lib { db: SqlDb; raw: RawDb; dir: string }
function lib(): Lib {
  const raw = new SQL.Database();
  const db = wrapSqlJs(raw);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(BASE);
  migrate(db);
  return { db, raw, dir: fs.mkdtempSync(path.join(os.tmpdir(), "codex-lib-")) };
}

/** A file-backed database: read on open, written back on close. */
function openFile(file: string): SqlDb {
  const raw = new SQL.Database(fs.readFileSync(file));
  const db = wrapSqlJs(raw);
  return { ...db, close() { fs.writeFileSync(file, raw.export()); raw.close(); } };
}

const importerFor = (l: Lib, isOpen?: (p: string) => boolean, comics?: boolean) =>
  new Importer({ db: l.db, isOpen, comics, readMetadata: (p) => ({ title: path.basename(p).replace(/\.\w+$/, ""), author: "A. Writer", cover: "" }) });

function backupFor(l: Lib, over: Partial<BackupDeps> = {}): BackupService {
  return new BackupService({
    db: l.db, dataDir: l.dir, booksDir: path.join(l.dir, "restored"), appVersion: "9.9.9", openFile, migrate,
    snapshot: (t) => { fs.writeFileSync(t, l.raw.export()); l.db.exec("PRAGMA foreign_keys = ON"); },
    ...over,
  });
}

const file = (dir: string, name: string, text: string): string => {
  const p = path.join(dir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  return p;
};
const items = (db: SqlDb) => db.all<{ id: number; filePath: string; section: string; view: string; title: string }>("SELECT * FROM items ORDER BY id");
const setting = (db: SqlDb, k: string) => db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [k])?.value;

/** Insert a row, filling every required column the test doesn't care about. */
function put(db: SqlDb, table: string, row: Record<string, string | number | null>): void {
  const full: Record<string, string | number | null> = { ...row };
  for (const c of db.all<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>(`PRAGMA table_info(${table})`)) {
    if (c.name in full || !c.notnull || c.dflt_value !== null || (c.pk && /INTEGER/i.test(c.type))) continue;
    full[c.name] = /INT|REAL|NUM/i.test(c.type) ? 1 : "x";
  }
  const cols = Object.keys(full);
  db.run(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, cols.map((c) => full[c]));
}
function giveNotes(db: SqlDb, p: string, tag: string, chapter: number): void {
  put(db, "bookmarks", { filePath: p, label: `mark ${tag}` });
  put(db, "quotes", { filePath: p, text: `quote ${tag}` });
  put(db, "wiki_entries", { file_path: p, id: "hero", name: `Hero ${tag}`, type: "character" });
  put(db, "wiki_details", { file_path: p, entry_id: "hero", content: `detail ${tag}` });
  db.run("INSERT INTO settings (key, value) VALUES (?, ?)", [`readProgress:${p}`, JSON.stringify({ chapter, totalChapters: 20 })]);
}
const texts = (db: SqlDb, p: string) => db.all<{ text: string }>("SELECT text FROM quotes WHERE filePath = ? ORDER BY text", [p]).map((r) => r.text);

// ── Import ─────────────────────────────────────────────────────────────────

test("a folder import files comics under Comics and everything else under Books (comics on)", async () => {
  const l = lib();
  file(l.dir, "in/a.epub", "a"); file(l.dir, "in/deep/b.cbz", "b"); file(l.dir, "in/c.azw3", "c");
  file(l.dir, "in/readme.txt", "x"); file(l.dir, "in/._a.epub", "x"); file(l.dir, "in/pic.jpg", "x");
  const im = importerFor(l, undefined, true);
  const r = await im.importPaths([path.join(l.dir, "in")], { section: "books", view: "reading" });
  assert.deepEqual([r.added, r.books, r.comics, r.failed], [3, 2, 1, 0]);
  assert.deepEqual(items(l.db).map((i) => [path.basename(i.filePath), i.section, i.view]).sort(), [
    ["a.epub", "books", "reading"], ["b.cbz", "comic", "series"], ["c.azw3", "books", "reading"],
  ]);
  const again = await im.importPaths([path.join(l.dir, "in"), path.join(l.dir, "in/pic.jpg"), "/nope.epub"]);
  assert.deepEqual([again.added, again.existing, again.unsupported, again.failed], [0, 3, 1, 1]);
});

test("comics off: comic files are left out and counted, books still come in", async () => {
  const l = lib();
  file(l.dir, "in/a.epub", "a"); file(l.dir, "in/b.cbz", "b"); file(l.dir, "in/c.CBR", "c");
  const r = await importerFor(l, undefined, false).importPaths([path.join(l.dir, "in")]);
  assert.deepEqual([r.added, r.books, r.comics, r.comicsSkipped, r.unsupported], [1, 1, 0, 2, 0]);
  assert.deepEqual(items(l.db).map((i) => path.basename(i.filePath)), ["a.epub"]);
});

test("a moved file keeps its item, notes and place", async () => {
  const l = lib(), im = importerFor(l);
  const from = file(l.dir, "a.epub", "the same book");
  await im.importPaths([from]);
  giveNotes(l.db, from, "one", 7);
  const to = path.join(l.dir, "sub", "renamed.epub");
  fs.mkdirSync(path.dirname(to));
  fs.renameSync(from, to);
  // Not while a reader has it open.
  const blocked = await importerFor(l, (p) => p === from).importFound([{ path: to, size: 1, mtimeMs: 1 }]);
  assert.deepEqual([blocked.moved, blocked.added], [0, 0]);
  assert.deepEqual(items(l.db).map((i) => i.filePath), [from]);
  const r = await im.importFound([{ path: to, size: 1, mtimeMs: 1 }]);
  assert.deepEqual([r.moved, r.added], [1, 0]);
  assert.deepEqual(items(l.db).map((i) => i.filePath), [to]);
  assert.deepEqual(texts(l.db, to), ["quote one"]);
  assert.equal(JSON.parse(setting(l.db, `readProgress:${to}`)!).chapter, 7);
  assert.equal(setting(l.db, `readProgress:${from}`), undefined);
});

test("a book Codex wrote anew is still known when it moves", async () => {
  const l = lib(), im = importerFor(l);
  const from = file(l.dir, "a.epub", "with a gap");
  await im.importPaths([from]);
  file(l.dir, "a.epub", "with the gap filled in");
  await im.rewritten(from);
  const to = path.join(l.dir, "b.epub");
  fs.renameSync(from, to);
  assert.equal((await im.importFound([{ path: to, size: 1, mtimeMs: 1 }])).moved, 1);
  await im.rewritten(path.join(l.dir, "b.epub"));
  assert.equal(items(l.db).length, 1);
});

test("a removed book stays removed in scans, and returns when chosen by hand", async () => {
  const l = lib(), im = importerFor(l);
  const p = file(l.dir, "a.epub", "book");
  await im.importPaths([p]);
  l.db.run("DELETE FROM items");
  l.db.run("INSERT INTO excluded_paths (filePath) VALUES (?)", [p]);
  const moved = path.join(l.dir, "b.epub");
  fs.renameSync(p, moved);
  assert.equal((await im.importFound([{ path: moved, size: 4, mtimeMs: 1 }])).added, 0);
  assert.equal((await im.importPaths([moved])).added, 1);
});

test("comics an earlier version put in Books move once, and hand-filed ones stay", () => {
  const l = lib();
  put(l.db, "items", { title: "a", format: "CBZ", filePath: "/a.cbz", section: "books", view: "bookshelf" });
  put(l.db, "items", { title: "b", format: "CBR", filePath: "/b.cbr", section: "books", view: "reading" });
  put(l.db, "items", { title: "c", format: "EPUB", filePath: "/c.epub", section: "books", view: "bookshelf" });
  assert.equal(moveMisfiledComics(l.db), 1);
  assert.deepEqual(items(l.db).map((i) => `${i.section}/${i.view}`), ["comic/series", "books/reading", "books/bookshelf"]);
  l.db.run("UPDATE items SET section = 'books', view = 'bookshelf'");
  assert.equal(moveMisfiledComics(l.db), 0, "the reader's own choice afterwards is respected");
});

// ── Watched folders ────────────────────────────────────────────────────────

const until = async (ok: () => boolean, ms = 6000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 20)); }
};

test("a watched folder brings in new files once they are complete", async () => {
  const l = lib(), dir = path.join(l.dir, "w");
  fs.mkdirSync(dir);
  let told = 0;
  const w = new FolderWatcher({ db: l.db, importer: importerFor(l), onImported: () => { told++; }, settleMs: 60 });
  try {
    w.addFolder(dir);
    assert.deepEqual(w.state(), { enabled: true, folders: [{ path: dir, available: true }] });
    file(dir, "sub/late.pdf", "pdf");
    file(dir, "half.epub", "PK not finished");
    await until(() => items(l.db).length === 1);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(items(l.db).map((i) => path.basename(i.filePath)), ["late.pdf"], "the half-copied EPUB waits");
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50);
    fs.writeFileSync(path.join(dir, "half.epub"), Buffer.concat([Buffer.from("PK done"), end]));
    await until(() => items(l.db).length === 2);
    await until(() => told === 2);
    w.setEnabled(false);
    file(dir, "off.pdf", "off");
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(items(l.db).length, 2);
    assert.equal((await w.scanNow()).added, 1, "Scan now works while watching is off");
  } finally { w.stop(); }
});

test("a book moved while it is open follows once the reader closes", async () => {
  const l = lib(), dir = path.join(l.dir, "w");
  const from = file(dir, "a.pdf", "the book");
  let open = true;
  const w = new FolderWatcher({ db: l.db, importer: importerFor(l, () => open), onImported: () => {}, settleMs: 40, deferMs: 80 });
  try {
    await importerFor(l).importPaths([from]);
    w.addFolder(dir);
    const to = path.join(dir, "b.pdf");
    fs.renameSync(from, to);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(items(l.db).map((i) => i.filePath), [from]);
    open = false; // nothing changes on disk from here on
    await until(() => items(l.db)[0].filePath === to);
    assert.equal(items(l.db).length, 1);
  } finally { w.stop(); }
});

test("the library folder of earlier versions becomes the first watched folder", () => {
  const l = lib();
  l.db.run("INSERT INTO settings VALUES ('libraryPath', '/old/books'), ('autoScan', 'false')");
  const w = new FolderWatcher({ db: l.db, importer: importerFor(l), onImported: () => {} });
  assert.deepEqual(w.state(), { enabled: false, folders: [{ path: "/old/books", available: false }] });
  w.addFolder("/new");
  assert.deepEqual(w.folders(), ["/old/books", "/new"]);
  assert.equal(w.enabled, false, "adding a second folder doesn't switch watching on");
  w.removeFolder("/old/books"); w.removeFolder("/new");
  assert.deepEqual(w.folders(), []);
  w.stop();
});

// ── Duplicates ─────────────────────────────────────────────────────────────

test("titles and authors are compared loosely, but volumes stay apart", () => {
  assert.equal(normalizeTitle("The Lé Guin's Tale (Unabridged)"), normalizeTitle("le guins tale"));
  assert.notEqual(normalizeTitle("Berserk (Vol. 1)"), normalizeTitle("Berserk (Vol. 2)"));
  assert.equal(normalizeAuthor("Le Guin, Ursula K."), normalizeAuthor("Ursula K. Le Guin"));
});

test("identical files merge into one with everything from both", async () => {
  const l = lib(), im = importerFor(l);
  const a = file(l.dir, "one.epub", "same bytes"), b = file(l.dir, "two.epub", "same bytes");
  await im.importPaths([a, b]);
  giveNotes(l.db, a, "a", 3);
  giveNotes(l.db, b, "b", 9);
  const [g, ...rest] = await findDuplicates(l.db);
  assert.equal(rest.length, 0);
  assert.equal(g.kind, "same-file");
  assert.equal(g.suggestedKeepId, items(l.db)[1].id, "read further");
  const keep = items(l.db)[0];
  await mergeDuplicates(l.db, keep.id, [items(l.db)[1].id]);
  assert.deepEqual(items(l.db).map((i) => i.filePath), [a]);
  assert.deepEqual(texts(l.db, a), ["quote a", "quote b"]);
  assert.equal(JSON.parse(setting(l.db, `readProgress:${a}`)!).chapter, 9);
  assert.equal(l.db.get<{ name: string }>("SELECT name FROM wiki_entries WHERE file_path = ?", [a])!.name, "Hero a");
  assert.equal(l.db.get<{ n: number }>("SELECT COUNT(*) n FROM wiki_entries")!.n, 2, "the other wiki is kept, not deleted");
  assert.ok(fs.existsSync(b), "files on disk are never touched");
  assert.deepEqual(await findDuplicates(l.db), []);
});

test("another edition keeps its notes with its own file", async () => {
  const l = lib(), im = importerFor(l);
  const a = file(l.dir, "Harbour Tales.epub", "epub text"), b = file(l.dir, "Harbour Tales.azw3", "other bytes");
  await im.importPaths([a, b]);
  giveNotes(l.db, b, "b", 2);
  const twin = file(l.dir, "copy.azw3", "other bytes");
  await im.importPaths([twin]);
  l.db.run("UPDATE items SET title = 'Harbour Tales' WHERE filePath = ?", [twin]);
  const both = await findDuplicates(l.db);
  assert.deepEqual(both.map((x) => [x.kind, x.items.length]), [["same-file", 2], ["same-book", 2]], "a copy isn't listed twice");
  l.db.run("DELETE FROM items WHERE filePath = ?", [twin]);
  const [g] = await findDuplicates(l.db);
  assert.equal(g.kind, "same-book");
  const [ia, ib] = items(l.db);
  await mergeDuplicates(l.db, ia.id, [ib.id]);
  assert.deepEqual(texts(l.db, a), []);
  assert.deepEqual(texts(l.db, b), ["quote b"]);
  await im.importPaths([b]);
  assert.equal(items(l.db).length, 2, "adding it again brings it back with its notes");
  dismissDuplicates(l.db, items(l.db).map((i) => i.id));
  assert.deepEqual(await findDuplicates(l.db), []);
});

// ── Backup and restore ─────────────────────────────────────────────────────

const target = (l: Lib) => path.join(l.dir, "my.codexbackup");

test("backup leaves out API keys, and never leaves half a file", async () => {
  const l = lib();
  const secret = "sk-or-very-secret-value";
  l.db.run("INSERT INTO settings VALUES ('ai:key:v1', ?), ('openrouterApiKey', ?), ('theme', 'dark')", [secret, secret]);
  await importerFor(l).importPaths([file(l.dir, "a.epub", "book")]);
  const s = backupFor(l);
  l.db.run("INSERT INTO search_paras (id, para_id, text) VALUES (1, 'p1', 'words from the search index')");
  assert.ok(!dataTables(l.db).some((t) => t.name === "search_paras"), "indexes are rebuilt, not merged");
  const r = await s.create(target(l), { includeBooks: false });
  assert.deepEqual([r.items, r.bookFiles], [1, 0]);
  await s.pick(target(l));
  const inside = fs.readdirSync(l.dir).filter((n) => n.endsWith(".tmp"));
  assert.equal(inside.length, 1);
  assert.ok(!fs.readFileSync(path.join(l.dir, inside[0])).includes(secret));
  assert.ok(!fs.readFileSync(path.join(l.dir, inside[0])).includes("words from the search index"));
  s.forget();
  assert.deepEqual(fs.readdirSync(l.dir).filter((n) => /tmp|partial/.test(n)), []);
  assert.equal(setting(l.db, "ai:key:v1"), secret, "the live library is untouched");

  await assert.rejects(backupFor(l, { snapshot: () => { throw Object.assign(new Error("x"), { code: "ENOSPC" }); } }).create(target(l), { includeBooks: false }), /disk space/);
  assert.ok(fs.existsSync(target(l)), "a failed backup doesn't harm the previous one");
});

test("restore on a new computer brings books, notes and place back", async () => {
  const old = lib();
  const a = file(old.dir, "lib/a.epub", "book a"), b = file(old.dir, "lib/b.epub", "book b");
  await importerFor(old).importPaths([a, b]);
  giveNotes(old.db, a, "a", 5);
  old.db.run("INSERT INTO settings VALUES ('theme', 'sepia'), ('watchFolders', '[\"/old\"]')");
  const made = await backupFor(old).create(target(old), { includeBooks: true });
  assert.equal(made.bookFiles, 2);
  fs.rmSync(path.join(old.dir, "lib"), { recursive: true });

  const now = lib();
  file(now.dir, "restored/a.epub", "something else with that name");
  const s = backupFor(now);
  const seen = await s.pick(target(old));
  assert.deepEqual([seen.items, seen.newItems, seen.bookFiles, seen.appVersion], [2, 2, 2, "9.9.9"]);
  const r = await s.restore("merge");
  assert.deepEqual([r.items, r.bookFiles, r.missingFiles], [2, 2, 0]);
  const path2 = path.join(now.dir, "restored", "a (2).epub");
  assert.equal(fs.readFileSync(path2, "utf8"), "book a");
  assert.equal(fs.readFileSync(path.join(now.dir, "restored/a.epub"), "utf8"), "something else with that name");
  assert.deepEqual(texts(now.db, path2), ["quote a"]);
  assert.equal(JSON.parse(setting(now.db, `readProgress:${path2}`)!).chapter, 5);
  assert.equal(setting(now.db, "theme"), "sepia");
  assert.equal(setting(now.db, "watchFolders"), undefined, "folders belong to the other computer");
  assert.equal(fs.readdirSync(path.join(now.dir, "backups")).length, 1);
  await assert.rejects(s.restore("merge"), /Choose a backup/);

  // Restoring again after clearing the library reuses the files unpacked the first time.
  now.db.run("DELETE FROM items");
  await s.pick(target(old));
  assert.equal((await s.restore("merge")).items, 2);
  assert.ok(items(now.db).some((i) => i.filePath === path.join(now.dir, "restored", "b.epub")));
  assert.ok(!fs.existsSync(path.join(now.dir, "restored", "b (2).epub")));
});

test("a web page is backed up with the pictures it shows", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const old = lib();
  const page = file(old.dir, "web/Tale.html", `<h1>Tale</h1><p>Once <img src="img/one%20a.png"> <img src=".pictures/two.png"> <img src="../private.png"> <img src="https://x.test/y.png"></p>`);
  fs.mkdirSync(path.join(old.dir, "web/img"));
  fs.writeFileSync(path.join(old.dir, "web/img/one a.png"), png);
  fs.mkdirSync(path.join(old.dir, "web/.pictures"));
  fs.writeFileSync(path.join(old.dir, "web/.pictures/two.png"), png);
  fs.writeFileSync(path.join(old.dir, "private.png"), png);
  await importerFor(old).importPaths([page]);
  await backupFor(old).create(target(old), { includeBooks: true });
  fs.rmSync(path.join(old.dir, "web"), { recursive: true });

  const now = lib(), s = backupFor(now);
  for (let i = 0; i < 2; i++) {
    await s.pick(target(old));
    await s.restore("merge");
    now.db.run(i === 0 ? "DELETE FROM items" : "SELECT 1");
  }
  const home = path.join(now.dir, "restored");
  assert.deepEqual(fs.readdirSync(home), ["Tale"], "restoring twice doesn't unpack twice, and nothing else was taken along");
  const [item] = items(now.db);
  assert.equal(item.filePath, path.join(home, "Tale", "Tale.html"));
  assert.equal(parseBookContent(item.filePath, "HTML").chapters.flatMap((c) => c.htmlParagraphs).join("").match(/data:image\/png/g)?.length, 2);
});

test("covers kept as files travel inside backups and safety copies", async () => {
  const old = lib();
  file(old.dir, "covers/abc.jpg", "picture");
  put(old.db, "items", { title: "a", format: "EPUB", filePath: "/a.epub", section: "books", view: "bookshelf", cover: "app://./covers/abc.jpg" });
  put(old.db, "items", { title: "b", format: "EPUB", filePath: "/b.epub", section: "books", view: "bookshelf", cover: "app://./covers/gone.jpg" });
  const s = backupFor(old);
  await s.create(target(old), { includeBooks: false });
  const kept = openFile(s.keepCopy("test"));
  const inline = `data:image/jpeg;base64,${Buffer.from("picture").toString("base64")}`;
  const cover = (db: SqlDb) => db.get<{ cover: string }>("SELECT cover FROM items WHERE filePath = '/a.epub'")!.cover;
  assert.equal(cover(kept), inline);
  assert.equal(cover(old.db), "app://./covers/abc.jpg", "the live library is untouched");
  const now = lib(), n = backupFor(now);
  await n.pick(target(old));
  assert.equal((await n.restore("merge")).items, 2);
  assert.equal(cover(now.db), inline);
});

test("merge never changes what is already here, and is safe to repeat", async () => {
  const l = lib();
  const a = file(l.dir, "a.epub", "book a"), b = file(l.dir, "b.epub", "book b");
  await importerFor(l).importPaths([a, b]);
  giveNotes(l.db, a, "old", 2);
  await backupFor(l).create(target(l), { includeBooks: false });

  // Since the backup: read on, changed a note, added one, removed a book.
  l.db.run("UPDATE settings SET value = ? WHERE key = ?", [JSON.stringify({ chapter: 11, totalChapters: 20 }), `readProgress:${a}`]);
  put(l.db, "quotes", { filePath: a, text: "quote new" });
  l.db.run("UPDATE wiki_entries SET name = 'Hero edited'");
  l.db.run("UPDATE items SET title = 'My title' WHERE filePath = ?", [a]);
  l.db.run("DELETE FROM items WHERE filePath = ?", [b]);
  l.db.run("INSERT INTO excluded_paths (filePath) VALUES (?)", [b]);

  const s = backupFor(l);
  for (let i = 0; i < 2; i++) {
    await s.pick(target(l));
    const r = await s.restore("merge");
    assert.equal(r.items, i === 0 ? 1 : 0);
    assert.equal(r.rows, 0);
  }
  assert.equal(JSON.parse(setting(l.db, `readProgress:${a}`)!).chapter, 11);
  assert.deepEqual(texts(l.db, a), ["quote new", "quote old"]);
  assert.equal(l.db.get<{ name: string }>("SELECT name FROM wiki_entries")!.name, "Hero edited");
  assert.deepEqual(items(l.db).map((i) => i.title).sort(), ["My title", "b"]);
  assert.equal(l.db.all("PRAGMA foreign_key_check").length, 0);
});

test("rows whose numbers clash are added under new numbers", async () => {
  const x = lib(), y = lib();
  const a = file(x.dir, "a.epub", "book a"), b = file(y.dir, "b.epub", "book b");
  await importerFor(x).importPaths([a]); await importerFor(y).importPaths([b]);
  giveNotes(x.db, a, "x", 1); giveNotes(y.db, b, "y", 1);
  await backupFor(x).create(target(x), { includeBooks: false });
  const s = backupFor(y);
  await s.pick(target(x));
  await s.restore("merge");
  assert.deepEqual(texts(y.db, a), ["quote x"]);
  assert.deepEqual(texts(y.db, b), ["quote y"]);
  const details = y.db.all<{ file_path: string; content: string }>("SELECT file_path, content FROM wiki_details ORDER BY content");
  assert.deepEqual(details.map((d) => [d.file_path, d.content]), [[a, "detail x"], [b, "detail y"]]);
  assert.equal(y.db.all("PRAGMA foreign_key_check").length, 0);
});

test("collections keep their own books when their numbers clash", async () => {
  const x = lib(), y = lib();
  for (const [l, name] of [[x, "Winter"], [y, "Summer"]] as const) {
    put(l.db, "collections", { name, created_at: name.charCodeAt(0) });
    put(l.db, "collection_items", { collection_id: 1, file_path: `/${name}.epub` });
  }
  await backupFor(x).create(target(x), { includeBooks: false });
  const s = backupFor(y);
  await s.pick(target(x));
  await s.restore("merge");
  assert.deepEqual(
    y.db.all("SELECT c.name, i.file_path FROM collection_items i JOIN collections c ON c.id = i.collection_id ORDER BY c.name"),
    [{ name: "Summer", file_path: "/Summer.epub" }, { name: "Winter", file_path: "/Winter.epub" }],
  );
});

test("a backup from before an edit doesn't bring the old version back as a second copy", async () => {
  const l = lib(), shelf = new ShelfStore(l.db);
  const p = file(l.dir, "a.epub", "book");
  await importerFor(l).importPaths([p]);
  const list = shelf.save({ name: "Winter", kind: "manual", match: "all", rules: [] });
  shelf.setMembers(list.id, [p], true);
  put(l.db, "annotations", { file_path: p, kind: "highlight", color: "yellow", start_offset: 3, created_at: 5 });
  await backupFor(l).create(target(l), { includeBooks: false });
  l.db.run("UPDATE collections SET name = 'Cold nights', updated_at = updated_at + 5");
  l.db.run("UPDATE annotations SET color = 'pink', text = 'note', updated_at = 9");
  const s = backupFor(l);
  await s.pick(target(l));
  await s.restore("merge");
  assert.deepEqual(shelf.collections().map((c) => [c.name, c.filePaths]), [["Cold nights", [p]]]);
  assert.deepEqual(l.db.all("SELECT color, text FROM annotations"), [{ color: "pink", text: "note" }]);
});

test("a book's shelf, rating, reading time and voices move with it", () => {
  const { db } = lib();
  const rows: Record<string, Record<string, string | number>> = {
    item_shelf: { rating: 4.5 }, item_reading: { last_read_at: 7 }, reading_days: { day: "2026-12-01", seconds: 90 },
    voice_cast: { name_key: "ada", voice: "v" }, collection_items: { collection_id: 1 }, quiz_results: { chapter_id: "c" }, wiki_scenes: { chapter_index: 2, seq: 0 },
  };
  for (const [t, r] of Object.entries(rows)) put(db, t, { file_path: "/old.epub", ...r });
  moveBookData(db, "/old.epub", "/new.epub");
  for (const [t, r] of Object.entries(rows)) {
    const got = db.get<Record<string, unknown>>(`SELECT * FROM ${t} WHERE file_path = '/new.epub'`);
    assert.ok(got, t);
    for (const [k, v] of Object.entries(r)) assert.equal(got[k], v, `${t}.${k}`);
  }
});

test("comic places with old and new page numbers are never mixed", async () => {
  type Side = { page?: number; marked?: boolean };
  const mark = "1";
  const fill = (db: SqlDb, p: string, s: Side) => {
    if (s.page !== undefined) {
      put(db, "bookmarks", { filePath: p, chapterIndex: s.page, label: `page ${s.page}` });
      db.run("INSERT INTO settings VALUES (?, ?)", [`readProgress:${p}`, JSON.stringify({ chapter: s.page })]);
    }
    if (s.marked) db.run("INSERT INTO settings VALUES (?, ?)", [`comicPlaces:${p}`, mark]);
  };
  const seen = (db: SqlDb, p: string) => ({
    marks: db.all<{ n: number }>("SELECT chapterIndex AS n FROM bookmarks WHERE filePath = ? ORDER BY n", [p]).map((r) => r.n),
    marked: setting(db, `comicPlaces:${p}`) === mark,
  });
  // incoming, already here, expected here
  const cases: [Side, Side, { marks: number[]; marked: boolean }][] = [
    [{ page: 1 }, { page: 5, marked: true }, { marks: [5], marked: true }],
    [{ page: 1, marked: true }, { page: 5 }, { marks: [5], marked: false }],
    [{ page: 1, marked: true }, { page: 5, marked: true }, { marks: [1, 5], marked: true }],
    [{ page: 1 }, { marked: true }, { marks: [1], marked: false }],
    [{ page: 1, marked: true }, {}, { marks: [1], marked: true }],
    [{ marked: true }, { page: 5 }, { marks: [5], marked: false }],
    [{ page: 1 }, { page: 5 }, { marks: [1, 5], marked: false }],
  ];
  for (const [i, [incoming, here, want]] of cases.entries()) {
    const l = lib(), other = lib();
    fill(other.db, "/c.cbz", incoming);
    fill(l.db, "/c.cbz", here);
    mergeDatabase(other.db, l.db, (p) => p);
    assert.deepEqual(seen(l.db, "/c.cbz"), want, `restore, case ${i}`);

    const m = lib();
    fill(m.db, "/a.cbz", incoming);
    fill(m.db, "/b.cbz", here);
    moveBookData(m.db, "/a.cbz", "/b.cbz");
    assert.deepEqual(seen(m.db, "/b.cbz"), want, `duplicate, case ${i}`);
    const all = m.db.all("SELECT 1 FROM bookmarks").length;
    assert.equal(all, [incoming, here].filter((s) => s.page !== undefined).length, "no bookmark is lost");
  }
});

test("replace swaps the library at the next start and keeps the old one", async () => {
  const l = lib();
  const a = file(l.dir, "a.epub", "book a");
  await importerFor(l).importPaths([a]);
  giveNotes(l.db, a, "then", 4);
  await backupFor(l).create(target(l), { includeBooks: false });
  l.db.run("INSERT INTO settings VALUES ('ai:key:v1', 'mine')");
  put(l.db, "quotes", { filePath: a, text: "quote now" });
  const live = path.join(l.dir, "codex.db");
  fs.writeFileSync(live, l.raw.export());
  l.db.exec("PRAGMA foreign_keys = ON");

  const s = backupFor(l);
  await s.pick(target(l));
  assert.equal((await s.restore("replace")).restarting, true);
  assert.deepEqual(texts(l.db, a), ["quote now", "quote then"], "nothing changes until the restart");

  assert.equal(applyPendingRestore(l.dir, () => {}), true);
  assert.equal(applyPendingRestore(l.dir, () => {}), false);
  const after = openFile(live);
  assert.deepEqual(texts(after, a), ["quote then"]);
  assert.equal(setting(after, "ai:key:v1"), "mine", "this computer's key stays");
  after.close();

  // And back again, from the copy that was kept.
  const [copy] = fs.readdirSync(path.join(l.dir, "backups"));
  const back = backupFor(l);
  const seen = await back.pick(path.join(l.dir, "backups", copy));
  assert.equal(seen.appVersion, null);
  await back.restore("replace");
  applyPendingRestore(l.dir, () => {});
  const again = openFile(live);
  assert.deepEqual(texts(again, a), ["quote now", "quote then"]);
  again.close();
});

test("damaged, foreign and newer files are refused without touching anything", async () => {
  const l = lib(), s = backupFor(l);
  const good = file(l.dir, "a.epub", "x".repeat(5000));
  await importerFor(l).importPaths([good]);
  await s.create(target(l), { includeBooks: true });
  const whole = fs.readFileSync(target(l));
  await assert.rejects(s.pick(file(l.dir, "cut.codexbackup", "")), BackupError);
  fs.writeFileSync(path.join(l.dir, "cut.codexbackup"), whole.subarray(0, whole.length - 400));
  await assert.rejects(s.pick(path.join(l.dir, "cut.codexbackup")), BackupError);
  await assert.rejects(s.pick(file(l.dir, "other.zip", "PK hello")), BackupError);
  const foreign = new SQL.Database(); foreign.run("CREATE TABLE x (y)");
  fs.writeFileSync(path.join(l.dir, "other.db"), foreign.export());
  await assert.rejects(s.pick(path.join(l.dir, "other.db")), /isn't a Codex backup/);

  // A book changed inside the backup: its checksum no longer fits.
  const at = whole.indexOf("x".repeat(5000));
  const bad = Buffer.from(whole); bad.write("yyyy", at + 100);
  fs.writeFileSync(path.join(l.dir, "bad.codexbackup"), bad);
  fs.rmSync(good); l.db.run("DELETE FROM items");
  await s.pick(path.join(l.dir, "bad.codexbackup"));
  await assert.rejects(s.restore("merge"));
  assert.equal(items(l.db).length, 0);
  assert.deepEqual(fs.readdirSync(path.join(l.dir, "restored")), [], "unpacked files are cleaned up");
});

test("every table that belongs to a book is covered", () => {
  const l = lib();
  const covered = new Set(dataTables(l.db).map((t) => t.name));
  const known = new Set(["library_files", "book_text", "search_books", "search_skipped"]);
  for (const { name } of l.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")) {
    const cols = l.db.all<{ name: string }>(`PRAGMA table_info(${name})`).map((c) => c.name);
    if ((cols.includes("file_path") || cols.includes("filePath")) && !covered.has(name) && !/fts/.test(name)) {
      assert.ok(known.has(name) || name === "items" || name === "excluded_paths", `${name} would be left out of merges and moves`);
    }
  }
});
