import { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, clipboard, nativeImage, webContents } from "electron";
import path from "path";
import fs from "fs";
import { pathToFileURL } from "url";
import { initUpdater } from "./updater";
import {
  initDatabase, getDb, openDatabaseFile, getAllItems, deleteItem, moveItem, transferItem, updateItemMeta,
  getSetting, setSetting, getAllSettings, getBookmarks, addBookmark, deleteBookmark,
  getQuotes, getAllQuotes, addQuote, updateQuote, deleteQuote,
  recordPageView, getReadingActivity, getReadingStats,
  // Wiki
  upsertWikiEntry, getWikiEntries, getWikiEntry, deleteWikiEntry, purgeNullWikiEntries,
  addWikiAliases, getWikiAliases,
  addWikiDetails, getWikiDetailsForEntry, supersedeWikiDetails,
  addWikiRelationship, getRelationshipsForEntry, getAllWikiRelationships,
  addWikiAppearance, getAppearancesForEntry, getAllAppearanceCounts,
  upsertChapterSummary, getChapterSummaries, getAllChapterSummaries,
  upsertArc, getActiveArcs, getAllArcs, addArcBeat, getArcBeats,
  addArcEntity, getArcEntities, deleteArc, mergeArcs,
  markChapterProcessed, unmarkChapterProcessed, getProcessedChapters,
  getWikiMeta, upsertWikiMeta,
  getEntityIndex, getRecentEntities,
  clearWiki, clearAllWiki, clearChapterWikiData, migrateJsonWiki,
  mergeWikiEntries, unmergeWikiEntries, getWikiMergeLog,
  getAllWikiAliases, clearSettingsByPrefix,
  upsertMCStat, getMCStats, setMCEntityId, getMCEntityId,
  // Simulate
  upsertBranch, getBranches, getBranchSegments, addSegment, deleteBranch,
} from "./database";
import { extractMetadata, type ExtractedMetadata } from "./metadata";
import { parseAnyFormat } from "./book-parser";
import { closeAllComics, comicCover, comicPageResponse } from "./book/comic-store";
import { removeComicTemp, removeStaleComicTemp } from "./book/comic-archive";
import { COMIC_PAGE_SCHEME } from "./shared/comic/types";
import { searchNovels, getNovelInfo, getDownloadManager, fetchImageAsDataUrl, getAvailableSources, type NovelInfo } from "./installer";
import { getDownloads, removeDownload, clearCompletedDownloads, getDownload } from "./database";
import { COVER_WIDTH, COVERS_PREFIX, CoverStore } from "./covers";
import { isSameApp, isWebUrl, resolveInside } from "./url-guard";
import { comicPageImages } from "./book/comic-vision";
import { createComicTranslateTask } from "./ai/tasks/comic-translate";
import { registerAll } from "./ipc/registry";
import { registerLibraryFiles, type FileFilter, type LibraryFiles } from "./library/files/ipc";
import { getAIRuntime, peekAIRuntime } from "./ai/runtime";
import { isPaidVoice } from "./shared/tts/voices";
import { getPaidVoices, speakPaid } from "./tts/service";
import { PROTECTED_SETTINGS, readLegacySetting, writeLegacySetting } from "./ai/legacy";
import { formatOf, isComicFormat } from "./shared/library/formats";
import { COMICS_ENABLED } from "./shared/features";
import { safeExternalUrl } from "./shared/pipeline/links";
import { getLibraryReading } from "./library/ipc";
import { configureReaderOpener, onBookLastWindowClosed, trackReaderWindow, untrackReaderWindow } from "./book/windows";
import { configureNotesIO } from "./book/notes";

let coverStore: CoverStore | null = null;
function covers(): CoverStore {
  return (coverStore ??= new CoverStore(path.join(app.getPath("userData"), "covers"), (data) => {
    const image = nativeImage.createFromBuffer(data);
    // Empty: a format nativeImage can't decode (WebP, GIF); the original is kept.
    if (image.isEmpty() || image.getSize().width <= COVER_WIDTH) return null;
    return image.resize({ width: COVER_WIDTH, quality: "good" }).toJPEG(82);
  }));
}

/** The item's stored cover, to release once the row is changed or gone. */
function coverOf(id: number): string | undefined {
  return getDb().get<{ cover: string }>("SELECT cover FROM items WHERE id = ?", [id])?.cover;
}

/** Title, author and cover of a new file, with the cover stored on disk. */
async function readMetadata(file: string): Promise<ExtractedMetadata> {
  const meta = extractMetadata(file);
  // RAR comics can only be read asynchronously, so `extractMetadata` leaves their cover out.
  const cover = meta.cover || (isComicFormat(formatOf(file) ?? "") ? await comicCover(file) : "");
  return { ...meta, cover: covers().save(cover) };
}

/** Move inline covers to disk: libraries from before covers lived there, and restored backups. */
function storeCovers(): void {
  covers().migrate(getDb()).then(
    (n) => { if (n > 0) console.log(`[covers] moved ${n} covers to disk`); },
    (err) => console.warn("[covers] migration stopped", err),
  );
}

const isDev = process.env.NODE_ENV === "development";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
  // Comic pages, one image per request (electron/book/comic-store.ts).
  { scheme: COMIC_PAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
let libraryFiles: LibraryFiles | null = null;

function registerAreas() {
  const data = app.getPath("userData");
  return registerAll({
    db: getDb(),
    getWindows: () => BrowserWindow.getAllWindows(),
    ipcMain,
    bookCacheDir: path.join(data, "book-cache"),
    speechAudioDir: path.join(data, "speech-audio"),
  });
}

/**
 * `--generate-voice-previews [--limit=N] [--only=text] [--out=dir]` (dev builds only): pays once for
 * a short clip per premium voice into `public/voice-previews/`, then quits. See tts/voice-previews.ts.
 */
async function runVoicePreviewGenerator(): Promise<void> {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const outDir = path.resolve(arg("out") ?? path.join(process.cwd(), "public", "voice-previews"));
  const limit = arg("limit") ? Number(arg("limit")) : undefined;
  // Same startup as createWindow(): the key lives in the AI settings (safeStorage).
  initDatabase();
  registerAreas();
  const { ffmpegTranscoder, generateVoicePreviews, hasFfmpeg } = await import("./tts/voice-previews");
  const ffmpeg = await hasFfmpeg();
  console.log(`[voice-previews] → ${outDir}${ffmpeg ? "" : " (ffmpeg not found: keeping provider mp3s)"}`);
  try {
    const r = await generateVoicePreviews({
      paidVoices: getPaidVoices(),
      outDir,
      transcode: ffmpeg ? ffmpegTranscoder() : undefined,
      only: arg("only"),
      limit: Number.isFinite(limit) ? limit : undefined,
      log: (line) => console.log(`[voice-previews] ${line}`),
    });
    console.log(
      `[voice-previews] done: ${r.created} new, ${r.skipped} kept, ${r.failed.length} failed · ` +
        `$${r.costUsd.toFixed(3)} spent · ${(r.bytes / 1024 / 1024).toFixed(1)} MB on disk`,
    );
    process.exitCode = r.failed.length ? 1 : 0;
  } catch (err) {
    console.error(`[voice-previews] ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}

/** Import, watched folders, duplicates and backups, with this app's dialogs and folders. */
function startLibraryFiles(ctx: ReturnType<typeof registerAll>): LibraryFiles {
  const parent = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null);
  const open = async (options: Electron.OpenDialogOptions): Promise<string[]> => {
    const win = parent();
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled ? [] : r.filePaths;
  };
  return registerLibraryFiles(ctx, {
    readMetadata,
    storeCovers,
    releaseCovers: (list) => list.forEach((c) => covers().release(getDb(), c)),
    chooseFiles: (title: string, filters: FileFilter[], many: boolean) => open({ title, filters, properties: many ? ["openFile", "multiSelections"] : ["openFile"] }),
    chooseFolder: async (title) => (await open({ title, properties: ["openDirectory"] }))[0] ?? null,
    chooseSave: async (title, name, filters) => {
      const options = { title, filters, defaultPath: path.join(app.getPath("documents"), name) };
      const win = parent();
      const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    showFolder: (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      void shell.openPath(dir);
    },
    relaunch: () => {
      app.relaunch();
      app.exit(0);
    },
    dataDir: app.getPath("userData"),
    booksDir: path.join(app.getPath("documents"), "Codex Library"),
    appVersion: app.getVersion(),
    openFile: openDatabaseFile,
  });
}

function createAppWindow(
  route: string,
  params?: URLSearchParams,
  size?: { width: number; height: number; minWidth: number; minHeight: number },
): BrowserWindow {
  const win = new BrowserWindow({
    width: size?.width ?? 1000,
    height: size?.height ?? 700,
    minWidth: size?.minWidth ?? 600,
    minHeight: size?.minHeight ?? 400,
    frame: false,
    titleBarStyle: "hidden",
    icon: app.isPackaged
      ? path.join(process.resourcesPath, "icon.ico")
      : path.join(__dirname, "../build/icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const query = params ? `?${params.toString()}` : "";
  const prodRoute = route || "index";
  const appOrigin = isDev ? "http://localhost:3000/" : "app://./";
  // Links open in the browser. A page that isn't ours must never load with the preload API attached.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => {
    if (!isSameApp(event.url, appOrigin)) event.preventDefault();
  });
  win.loadURL(isDev ? `${appOrigin}${route}${query}` : `${appOrigin}${prodRoute}.html${query}`);
  win.on("maximize", () => win.webContents.send("window:maximized", true));
  win.on("unmaximize", () => win.webContents.send("window:maximized", false));
  return win;
}

type ReaderBookInfo = { id: number; title: string; author: string; filePath: string; cover: string; format: string };

/** The book `lastReader` points at, or null. */
function lastReaderBook(): ReaderBookInfo | null {
  try {
    return JSON.parse(getSetting("lastReader") || "null") as ReaderBookInfo | null;
  } catch {
    return null;
  }
}

type RevealRef = { chapterId: string; paraId: string; mark?: string };

/** Show a book in the main window (the renderer answers with `reader:attach`). */
function showBook(bookInfo: ReaderBookInfo, reveal?: RevealRef): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.send("reader:show", bookInfo, reveal ?? null);
}

/** The book to reopen at launch, handed over once. */
function takeRestoredBook(): ReaderBookInfo | null {
  if (restoredTaken) return null;
  restoredTaken = true;
  const last = lastReaderBook();
  if (!last?.filePath || hiddenComic(last.filePath)) return null;
  if (fs.existsSync(last.filePath)) return { ...last, cover: coverAt(last.filePath) };
  setSetting("lastReader", ""); // the file is gone
  return null;
}
let restoredTaken = false;

const hiddenComic = (filePath: string): boolean => !COMICS_ENABLED && isComicFormat(formatOf(filePath) ?? "");

/** `lastReader` is saved without its cover. */
function coverAt(filePath: string): string {
  try {
    return getDb().get<{ cover: string | null }>("SELECT cover FROM items WHERE filePath = ?", [filePath])?.cover ?? "";
  } catch {
    return "";
  }
}

function createWindow() {
  // Initialize database before setting up IPC
  initDatabase();
  // New RPC areas (ai:*, chapters:*, knowledge:*, book:*, assistant:*). Idempotent.
  const areas = registerAreas();
  // Here and not in the book area: preparing the picture needs Electron's image decoder.
  const { registry } = getAIRuntime();
  if (!registry.has("comic.translate")) registry.register(createComicTranslateTask({ page: comicPageImages }));
  if (!libraryFiles) {
    libraryFiles = startLibraryFiles(areas);
    // After the first paint: look for new files, then fingerprint books from earlier versions.
    setTimeout(() => {
      libraryFiles?.watcher.start();
      void libraryFiles?.importer.rememberExisting();
    }, 3000);
  }
  // Phase 2a: the new AI settings become the single source; the legacy key moves into safeStorage.
  try {
    const migrated = getAIRuntime().settings.activateMigration();
    if (migrated.settingsWritten || migrated.keyMoved) console.log("[ai] settings migrated", migrated);
  } catch (err) {
    console.warn("[ai] settings migration failed; legacy settings stay readable", err);
  }

  mainWindow = createAppWindow("", undefined, { width: 1440, height: 900, minWidth: 960, minHeight: 620 });

  ipcMain.on("window:minimize", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
  });
  ipcMain.on("window:maximize", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win?.isMaximized()) {
      win.unmaximize();
    } else {
      win?.maximize();
    }
  });
  ipcMain.on("window:close", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    // If it's NOT the main window, just close the child window — don't touch mainWindow
    if (win !== mainWindow) {
      win.destroy();
      return;
    }
    // If it IS the main window, close everything and quit
    isQuitting = true;
    BrowserWindow.getAllWindows().forEach((w) => {
      if (w !== mainWindow && !w.isDestroyed()) w.destroy();
    });
    win.close();
  });

  // ── Reader: the main window shows a book, or went back to the library ──────────
  ipcMain.handle("reader:attach", (event, bookInfo: ReaderBookInfo) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    trackReaderWindow(win, bookInfo.filePath);
    // Reopened at the next launch (the cover isn't needed for that).
    setSetting("lastReader", JSON.stringify({ ...bookInfo, cover: "" }));
    getLibraryReading()?.opened(bookInfo.filePath);
  });
  ipcMain.handle("reader:detach", (event) => {
    untrackReaderWindow(event.sender.id);
    setSetting("lastReader", "");
  });
  ipcMain.handle("reader:restored", () => takeRestoredBook());
  configureReaderOpener((filePath, ref) => {
    let row: { id: number; title: string; author: string; cover: string | null; format: string } | undefined;
    try {
      row = getDb().get("SELECT id, title, author, cover, format FROM items WHERE filePath = ?", [filePath]);
    } catch { /* items table unavailable */ }
    if (hiddenComic(filePath) || (!row && !fs.existsSync(filePath))) return;
    const fallbackTitle = path.basename(filePath).replace(/\.[^.]+$/, "");
    showBook({
      id: row?.id ?? 0,
      title: row?.title || fallbackTitle,
      author: row?.author ?? "",
      cover: row?.cover ?? "",
      format: row?.format ?? "",
      filePath,
    }, ref);
  });

  // ── Notes export and share cards: native dialog + image clipboard ──
  configureNotesIO({
    pickSavePath: async (senderId, opts) => {
      const sender = webContents.fromId(senderId);
      const win = sender ? BrowserWindow.fromWebContents(sender) : null;
      const options = { ...opts, defaultPath: path.join(app.getPath("documents"), opts.defaultPath) };
      const r = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options));
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    copyImage: (png) => {
      const image = nativeImage.createFromBuffer(png);
      if (image.isEmpty()) throw new Error("The image could not be read");
      clipboard.writeImage(image);
    },
  });

  // ── Reader: get book content ──────────────────────
  ipcMain.handle("reader:get-content", async (_event, filePath: string, format: string) => {
    try {
      return await parseAnyFormat(filePath, format);
    } catch (err) {
      console.error(`[main] reader:get-content — EXCEPTION:`, err);
      throw err;
    }
  });

  // ── Bookmarks ───────────────────────────────────────
  ipcMain.handle("bookmarks:get", (_event, filePath: string) => {
    return getBookmarks(filePath);
  });

  ipcMain.handle("bookmarks:add", (_event, filePath: string, chapterIndex: number, paragraphIndex: number, label: string) => {
    return addBookmark(filePath, chapterIndex, paragraphIndex, label);
  });

  ipcMain.handle("bookmarks:delete", (_event, id: number) => {
    return deleteBookmark(id);
  });

  // ── Quotes ──────────────────────────────────────────
  ipcMain.handle("quotes:get", (_event, filePath: string) => getQuotes(filePath));
  ipcMain.handle("quotes:get-all", () => getAllQuotes());
  ipcMain.handle("quotes:add", (_event, filePath: string, chapterIndex: number, paragraphIndex: number, text: string, chapterTitle: string, bookTitle: string) =>
    addQuote(filePath, chapterIndex, paragraphIndex, text, chapterTitle, bookTitle)
  );
  ipcMain.handle("quotes:update", (_event, id: number, fields: { speaker?: string; kind?: string; note?: string; aiEnhanced?: boolean }) =>
    updateQuote(id, fields)
  );
  ipcMain.handle("quotes:delete", (_event, id: number) => deleteQuote(id));

  // ── TTS: Edge TTS via @andresaya/edge-tts; premium voices in ./tts ─────────

  ipcMain.handle("tts:get-voices", async () => {
    const { EdgeTTS } = await import("@andresaya/edge-tts");
    const tts = new EdgeTTS();
    const voices = await tts.getVoices();
    // Return a serializable subset
    return voices.map((v: { Name: string; ShortName: string; Gender: string; Locale: string }) => ({
      name: v.Name,
      shortName: v.ShortName,
      gender: v.Gender,
      locale: v.Locale,
    }));
  });

  ipcMain.handle("tts:synthesize", async (_event, text: string, voice: string, rate: string, pitch?: string, volume?: string) => {
    if (isPaidVoice(voice)) return speakPaid(voice, text);

    const options: { rate: string; pitch?: string; volume?: string } = { rate };
    if (pitch) options.pitch = pitch;
    if (volume) options.volume = volume;

    // The Edge endpoint intermittently answers 429/503; a rejected synth stops playback, so
    // back off long enough (0.5s, 1s, 2s, 4s) for the rate limit to clear.
    const maxRetries = 5;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const { EdgeTTS } = await import("@andresaya/edge-tts");
        const tts = new EdgeTTS();
        await tts.synthesize(text, voice, options);
        const buffer = tts.toBuffer();
        const wordBoundaries = tts.getWordBoundaries();
        return { audio: buffer.toString("base64"), wordBoundaries };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt < maxRetries - 1 && (msg.includes("429") || msg.includes("503") || msg.includes("server"))) {
          await new Promise(r => setTimeout(r, 500 * 2 ** attempt));
          continue;
        }
        throw err;
      }
    }
  });

  // ── Shell: open external URL ─────────────────────

  ipcMain.handle("shell:open-external", (_event, url: unknown) => {
    // Book links reach this: only plain http(s) addresses may leave the app.
    const safe = safeExternalUrl(url);
    if (!safe) throw new Error("Only http and https links can be opened.");
    return shell.openExternal(safe);
  });

  ipcMain.handle("shell:show-item-in-folder", (_event, filePath: string) => {
    return shell.showItemInFolder(filePath);
  });

  // ── Library: get items from database ──────────────

  ipcMain.handle("library:get-items", (_event, section: string) => {
    return getAllItems(section);
  });

  // ── Library: delete item ──────────────────────────

  ipcMain.handle("library:delete-item", (_event, id: number) => {
    const cover = coverOf(id);
    deleteItem(id);
    covers().release(getDb(), cover);
  });

  // ── Library: move item (change view) ──────────────

  ipcMain.handle("library:move-item", (_event, id: number, targetView: string) => {
    getLibraryReading()?.manualMove(id, targetView);
    return moveItem(id, targetView);
  });

  // ── Library: transfer item (change section + view) ─

  ipcMain.handle("library:transfer-item", (_event, id: number, targetSection: string, targetView: string) => {
    getLibraryReading()?.manualMove(id, targetView);
    return transferItem(id, targetSection, targetView);
  });

  ipcMain.handle("library:update-item-meta", (_event, id: number, fields: { title?: string; author?: string; cover?: string }) => {
    if (!fields.cover) return updateItemMeta(id, fields);
    const old = coverOf(id);
    updateItemMeta(id, { ...fields, cover: covers().save(fields.cover) });
    covers().release(getDb(), old);
  });

  // ── Settings ──────────────────────────────────────

  // Legacy AI keys (`openrouterApiKey`, `ai-preset-overrides`) are answered from the new AI
  // settings (electron/ai/legacy.ts): the key stays in safeStorage, one source of truth.
  ipcMain.handle("library:get-setting", (_event, key: string) => {
    const rt = peekAIRuntime();
    const legacy = rt ? readLegacySetting(rt.settings, key) : undefined;
    return legacy !== undefined ? legacy : getSetting(key);
  });

  ipcMain.handle("library:set-setting", (_event, key: string, value: string) => {
    const rt = peekAIRuntime();
    if (rt && writeLegacySetting(rt.settings, (k) => rt.setApiKey(k), key, value)) return;
    setSetting(key, value);
    if (key.startsWith("readProgress:")) getLibraryReading()?.progressSaved(key.slice("readProgress:".length), value);
  });

  ipcMain.handle("library:get-all-settings", () => {
    const all = getAllSettings();
    for (const k of [...PROTECTED_SETTINGS, "openrouterApiKey"]) delete all[k];
    return all;
  });

  // ── Reading Activity ──────────────────────────────

  ipcMain.handle("activity:record-page", (_event, filePath: string, title: string, chapterIndex: number, chapterTitle: string, pageIndex: number, totalPages: number, totalChapters: number) => {
    return recordPageView(filePath, title, chapterIndex, chapterTitle, pageIndex, totalPages, totalChapters);
  });

  ipcMain.handle("activity:get", (_event, filePath?: string, limit?: number) => {
    return getReadingActivity(filePath, limit);
  });

  ipcMain.handle("activity:stats", () => {
    return getReadingStats();
  });

  // ── Wiki ────────────────────────────────────────────

  ipcMain.handle("wiki:upsert-entry", (_event, entry) => { return upsertWikiEntry(entry); });
  ipcMain.handle("wiki:get-entries", (_event, filePath: string) => getWikiEntries(filePath));
  ipcMain.handle("wiki:get-entry", (_event, filePath: string, entryId: string) => getWikiEntry(filePath, entryId));
  ipcMain.handle("wiki:delete-entry", (_event, filePath: string, entryId: string) => { return deleteWikiEntry(filePath, entryId); });
  ipcMain.handle("wiki:purge-null-entries", (_event, filePath: string) => purgeNullWikiEntries(filePath));

  ipcMain.handle("wiki:add-aliases", (_event, filePath: string, entryId: string, aliases: unknown[]) => { return addWikiAliases(filePath, entryId, aliases as Parameters<typeof addWikiAliases>[2]); });
  ipcMain.handle("wiki:get-aliases", (_event, filePath: string, entryId: string) => getWikiAliases(filePath, entryId));

  ipcMain.handle("wiki:add-details", (_event, filePath: string, entryId: string, details: { chapterIndex: number; category: string; content: string; relevance?: number; sourceText?: string }[]) => { return addWikiDetails(filePath, entryId, details); });
  ipcMain.handle("wiki:get-details", (_event, filePath: string, entryId: string, maxChapter?: number) => getWikiDetailsForEntry(filePath, entryId, maxChapter));
  ipcMain.handle("wiki:supersede-details", (_event, filePath: string, entryId: string, category: string, currentChapter: number) => { return supersedeWikiDetails(filePath, entryId, category, currentChapter); });

  ipcMain.handle("wiki:add-relationship", (_event, filePath: string, rel: { sourceId: string; targetId: string; relation: string; sinceChapter: number; description?: string }) => { return addWikiRelationship(filePath, rel); });
  ipcMain.handle("wiki:get-relationships", (_event, filePath: string, entryId: string, maxChapter?: number) => getRelationshipsForEntry(filePath, entryId, maxChapter));

  ipcMain.handle("wiki:add-appearance", (_event, filePath: string, entryId: string, chapterIndex: number) => { return addWikiAppearance(filePath, entryId, chapterIndex); });
  ipcMain.handle("wiki:get-appearances", (_event, filePath: string, entryId: string) => getAppearancesForEntry(filePath, entryId));
  ipcMain.handle("wiki:get-all-relationships", (_event, filePath: string) => getAllWikiRelationships(filePath));
  ipcMain.handle("wiki:get-all-appearance-counts", (_event, filePath: string) => getAllAppearanceCounts(filePath));

  ipcMain.handle("wiki:upsert-chapter-summary", (_event, filePath: string, summary: { chapterIndex: number; summary: string; keyEvents?: string; activeEntities?: string; mood?: string }) => { return upsertChapterSummary(filePath, summary); });
  ipcMain.handle("wiki:get-chapter-summaries", (_event, filePath: string, fromCh: number, toCh: number) => getChapterSummaries(filePath, fromCh, toCh));
  ipcMain.handle("wiki:get-all-chapter-summaries", (_event, filePath: string) => getAllChapterSummaries(filePath));

  ipcMain.handle("wiki:upsert-arc", (_event, filePath: string, arc: { id: string; name: string; description?: string; arcType?: string; status?: string; startChapter: number; endChapter?: number | null }) => { return upsertArc(filePath, arc); });
  ipcMain.handle("wiki:get-active-arcs", (_event, filePath: string) => getActiveArcs(filePath));
  ipcMain.handle("wiki:get-all-arcs", (_event, filePath: string) => getAllArcs(filePath));
  ipcMain.handle("wiki:add-arc-beat", (_event, filePath: string, arcId: string, beat: { chapterIndex: number; beatType: string; description: string }) => { return addArcBeat(filePath, arcId, beat); });
  ipcMain.handle("wiki:get-arc-beats", (_event, filePath: string, arcId: string) => getArcBeats(filePath, arcId));
  ipcMain.handle("wiki:add-arc-entity", (_event, filePath: string, arcId: string, entryId: string, role: string) => { return addArcEntity(filePath, arcId, entryId, role); });
  ipcMain.handle("wiki:get-arc-entities", (_event, filePath: string, arcId: string) => getArcEntities(filePath, arcId));
  ipcMain.handle("wiki:delete-arc", (_event, filePath: string, arcId: string) => { return deleteArc(filePath, arcId); });
  ipcMain.handle("wiki:merge-arcs", (_event, filePath: string, sourceArcIds: string[], targetArcId: string) => { return mergeArcs(filePath, sourceArcIds, targetArcId); });

  ipcMain.handle("wiki:mark-processed", (_event, filePath: string, chapterIndex: number) => { return markChapterProcessed(filePath, chapterIndex); });
  ipcMain.handle("wiki:unmark-processed", (_event, filePath: string, chapterIndex: number) => { return unmarkChapterProcessed(filePath, chapterIndex); });
  ipcMain.handle("wiki:get-processed", (_event, filePath: string) => getProcessedChapters(filePath));

  ipcMain.handle("wiki:get-meta", (_event, filePath: string) => getWikiMeta(filePath));
  ipcMain.handle("wiki:upsert-meta", (_event, filePath: string, bookTitle: string) => { return upsertWikiMeta(filePath, bookTitle); });

  ipcMain.handle("wiki:get-entity-index", (_event, filePath: string) => getEntityIndex(filePath));
  ipcMain.handle("wiki:get-recent-entities", (_event, filePath: string, lastN: number, currentChapter: number) => getRecentEntities(filePath, lastN, currentChapter));

  ipcMain.handle("wiki:clear", (_event, filePath: string) => { return clearWiki(filePath); });
  ipcMain.handle("wiki:clear-all", () => { return clearAllWiki(); });
  ipcMain.handle("wiki:clear-chapter-data", (_event, filePath: string, chapterIndex: number) => { return clearChapterWikiData(filePath, chapterIndex); });
  ipcMain.handle("wiki:get-all-aliases", (_event, filePath: string) => getAllWikiAliases(filePath));
  ipcMain.handle("settings:clear-prefix", (_event, prefix: string) => {
    // Never let a broad prefix wipe the AI settings or the stored key.
    if (typeof prefix !== "string" || !prefix || [...PROTECTED_SETTINGS].some((k) => k.startsWith(prefix))) return;
    return clearSettingsByPrefix(prefix);
  });
  ipcMain.handle("wiki:migrate-json", (_event, filePath: string) => migrateJsonWiki(filePath));

  ipcMain.handle("wiki:merge-entries", (_event, filePath: string, sourceId: string, targetId: string) => { return mergeWikiEntries(filePath, sourceId, targetId); });
  ipcMain.handle("wiki:unmerge-entries", (_event, filePath: string, mergeLogId: number) => { return unmergeWikiEntries(filePath, mergeLogId); });
  ipcMain.handle("wiki:get-merge-log", (_event, filePath: string) => getWikiMergeLog(filePath));

  ipcMain.handle("wiki:upsert-mc-stat", (_event, filePath: string, stat: Parameters<typeof upsertMCStat>[1]) => { return upsertMCStat(filePath, stat); });
  ipcMain.handle("wiki:get-mc-stats", (_event, filePath: string) => getMCStats(filePath));
  ipcMain.handle("wiki:set-mc-entity-id", (_event, filePath: string, entityId: string) => { return setMCEntityId(filePath, entityId); });
  ipcMain.handle("wiki:get-mc-entity-id", (_event, filePath: string) => getMCEntityId(filePath));

  // ── Simulate ────────────────────────────────────────

  ipcMain.handle("sim:upsert-branch", (_event, branch: { id: string; filePath: string; entityId: string; entityName: string; chapterIndex: number; truncateAfterPara: number }) => { return upsertBranch(branch); });
  ipcMain.handle("sim:get-branches", (_event, filePath: string) => getBranches(filePath));
  ipcMain.handle("sim:get-segments", (_event, filePath: string, branchId: string) => getBranchSegments(filePath, branchId));
  ipcMain.handle("sim:add-segment", (_event, segment: { filePath: string; branchId: string; segmentIndex: number; userInput: string; htmlParagraphs: string }) => addSegment(segment));
  ipcMain.handle("sim:delete-branch", (_event, filePath: string, branchId: string) => { return deleteBranch(filePath, branchId); });

  // ── Installer (dev-only) ──────────────────────────────

  ipcMain.handle("installer:sources", () => {
    return getAvailableSources();
  });

  ipcMain.handle("installer:search", async (_event, sourceId: string, keyword: string, page: number) => {
    return searchNovels(sourceId, keyword, page);
  });

  ipcMain.handle("installer:novel-info", async (_event, sourceId: string, url: string) => {
    return getNovelInfo(sourceId, url);
  });

  ipcMain.handle("installer:queue-download", async (_event, sourceId: string, novelInfo: NovelInfo) => {
    const mgr = getDownloadManager();
    const id = await mgr.queueDownload(sourceId, novelInfo);
    return id;
  });

  ipcMain.handle("installer:cancel-download", (_event, id: number) => {
    return getDownloadManager().cancelDownload(id);
  });

  ipcMain.handle("installer:retry-download", (_event, id: number) => {
    return getDownloadManager().retryDownload(id);
  });

  ipcMain.handle("installer:remove-download", (_event, id: number) => {
    return removeDownload(id);
  });

  ipcMain.handle("installer:get-downloads", () => {
    return getDownloads();
  });

  ipcMain.handle("installer:clear-completed", () => {
    return clearCompletedDownloads();
  });

  ipcMain.handle("installer:import-completed", async (_event, id: number) => {
    const row = getDownload(id);
    if (!row?.epub_path) return null;
    await libraryFiles?.importer.importPaths([row.epub_path], { section: "books", view: "bookshelf" });
    // Notify all windows so the bookshelf refreshes
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send("library:items-changed");
      }
    }
    return getAllItems("books").filter((item) => item.filePath === row.epub_path);
  });

  ipcMain.handle("installer:proxy-image", async (_event, url: string) => {
    return fetchImageAsDataUrl(url);
  });

  // Libraries from before covers lived on disk: move them once the window has settled.
  setTimeout(storeCovers, 5000);
  // Library cards show the final position once a book's reader is closed.
  onBookLastWindowClosed((filePath) => getLibraryReading()?.refresh(filePath));

  // Resume any interrupted downloads
  getDownloadManager().resumeOnStartup();

  // ── Window events ─────────────────────────────────

  mainWindow.on("closed", () => {
    const remainingWindows = BrowserWindow.getAllWindows();
    mainWindow = null;
    isQuitting = true;
    // When main window closes, destroy all reader windows too
    remainingWindows.forEach((win) => {
      if (!win.isDestroyed()) win.destroy();
    });
  });

  if (!isDev && mainWindow) {
    initUpdater(mainWindow);
  }
}

// Windows groups taskbar buttons by this id and takes the icon from the installed shortcut that has it.
// Run from source, use another id, or an older installed Codex would lend the window its icon.
app.setAppUserModelId(app.isPackaged ? "com.codex.app" : "com.codex.app.source");

app.on("before-quit", () => { isQuitting = true; });

// One instance only: a second one would share the database and resume the same downloads.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on("second-instance", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  if (!isFirstInstance) return;
  if (!app.isPackaged && process.argv.includes("--generate-voice-previews")) {
    await runVoicePreviewGenerator();
    app.exit(Number(process.exitCode ?? 0));
    return;
  }

  const outDir = path.join(__dirname, "../out");

  protocol.handle("app", (request) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith(COVERS_PREFIX)) {
      const file = resolveInside(covers().dir, url.pathname.slice(COVERS_PREFIX.length));
      if (!file || !fs.existsSync(file)) return new Response(null, { status: 404 });
      // Named by content hash, so they never change. CORS: in dev the pages come from localhost.
      return net.fetch(pathToFileURL(file).toString()).then((r) => new Response(r.body, {
        headers: {
          "Content-Type": r.headers.get("content-type") ?? "image/jpeg",
          "Cache-Control": "public, max-age=31536000, immutable",
          "Access-Control-Allow-Origin": "*",
        },
      }));
    }

    const fullPath = resolveInside(outDir, url.pathname);
    if (!fullPath) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(fullPath).toString());
  });

  protocol.handle(COMIC_PAGE_SCHEME, async (request) => {
    const { status, body, headers } = await comicPageResponse(request.url);
    return new Response(body ? new Uint8Array(body) : null, { status, headers });
  });
  removeStaleComicTemp();

  createWindow();

});

app.on("will-quit", () => {
  closeAllComics();
  removeComicTemp();
});

app.on("window-all-closed", () => {
  // Only quit when the main window has been closed, not when reader windows close
  if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) return;
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
