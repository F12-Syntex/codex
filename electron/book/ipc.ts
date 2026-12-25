/**
 * Book content, read marks and lexicon RPC handlers (owner: WS-C).
 *
 *   book:content           → BookContentV2 (main-side cache; format resolved here)
 *   book:find              → literal whole-book search for the reader's Find panel (`find.ts`)
 *   book:readMarks:get/set → ParaId-anchored read marks (read_marks table)
 *   book:annotations:*     → user comments/highlights anchored by ParaRef (annotations table)
 *   book:notes:*           → highlights, notes, quotes, bookmarks as one list; export (`notes.ts`)
 *   book:card:*            → save / copy a share card PNG
 *   book:anchors:*         → ParaRefs of rows kept in legacy tables (quotes, bookmarks)
 *   lexicon:get/set        → word replacements; `set` broadcasts {type:"lexicon", version}
 *   book:reveal            → focus the book's reader and send it {type:"reveal", ref} (or open a
 *                            reader at the ref): citation chips in the Buddy and Wiki windows
 *
 * Every read of user anchors first awaits the book's one-time legacy migration
 * (`legacy-migrate.ts`), so old index-anchored data is never shown un-migrated.
 * Do not import `electron` at the top level; take what you need from `ctx` or inject it.
 */

import type { AreaContext } from "../ipc/context";
import { getKnowledgeService, provideKnowledgeBooks } from "../knowledge/ipc";
import { BookFinder } from "./find";
import { configureBookContentCache, type ContentCacheDeps } from "./content-cache";
import { createBookParser } from "./parse-async";
import { cacheFileFor } from "./parse-disk-cache";
import { LexiconStore, settingsKV } from "./lexicon-store";
import { getReadMarks, setReadMark } from "./read-marks";
import { addAnnotation, deleteAnchor, deleteAnnotation, listAnchors, listAnnotations, setAnchor, updateAnnotations } from "./anchors";
import { collectNotes, copyCard, exportNotes, positionOf, saveCard } from "./notes";
import { configureLegacyMigration, ensureBookMigrated } from "./legacy-migrate";
import { revealInReader } from "./windows";
import { comicManifest, comicSizes, getComicView, prepareComicPlaces, setComicView } from "./comic-store";
import { peekAIRuntime } from "../ai/runtime";

let lexiconStore: LexiconStore | null = null;

/** The process-wide lexicon store (null before `registerBook`). */
export function getLexiconStore(): LexiconStore | null {
  return lexiconStore;
}

/** `opts.parse` is injectable for tests (default: disk cache in `cacheDir`, then a worker). */
export function registerBook(ctx: AreaContext, opts?: { parse?: ContentCacheDeps["parse"]; cacheDir?: string }): void {
  const lookupFormat = (filePath: string): string | null => {
    try {
      return ctx.db.get<{ format: string }>("SELECT format FROM items WHERE filePath = ?", [filePath])?.format ?? null;
    } catch {
      return null; // items table missing (tests)
    }
  };
  const parse = opts?.parse ?? createBookParser(opts?.cacheDir ?? null);
  const cacheDir = opts?.cacheDir;
  const cache = configureBookContentCache({
    parse, lookupFormat,
    outlineFile: cacheDir ? (key) => cacheFileFor(cacheDir, `${key}|outline`).replace(/\.v8$/, ".json") : undefined,
  });
  // TaskContext.books for every AI task (registerAI runs first in registerAll; null in unit tests).
  peekAIRuntime()?.provideServices({ books: cache });
  // Knowledge search indexing + story labels read the same content cache.
  provideKnowledgeBooks(cache);

  lexiconStore = new LexiconStore(settingsKV(ctx.db), (lex) => ctx.broadcast("ai:event", { type: "lexicon", version: lex.version }));
  const lexicon = lexiconStore;

  ctx.handle("book:content", (_meta, filePath) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:content: filePath required");
    return cache.getBook(filePath);
  });

  ctx.handle("book:outline", (_meta, filePath) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:outline: filePath required");
    return cache.getOutline(filePath);
  });
  ctx.handle("book:chapter", (_meta, filePath, index) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:chapter: filePath required");
    return cache.getChapter(filePath, index);
  });

  const finder = new BookFinder({
    getBook: (filePath) => cache.getBook(filePath),
    getLexicon: () => lexicon.get(),
    // Unknown frontier (service not up): nothing beyond the open page counts as read.
    getFrontier: (filePath) => getKnowledgeService()?.getFrontier(filePath) ?? { chapterIndex: -1, mode: "frontier" },
  });
  ctx.handle("book:find", (meta, filePath, req) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:find: filePath required");
    if (!req || typeof req.query !== "string") throw new Error("book:find: query required");
    return finder.find(meta.senderId, filePath, req);
  });
  ctx.handle("book:comic", async (_meta, filePath) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:comic: filePath required");
    await prepareComicPlaces(ctx.db, filePath);
    return { manifest: await comicManifest(filePath), ...(await getComicView(ctx.db, filePath)) };
  });
  ctx.handle("book:comic:sizes", (_meta, filePath) => comicSizes(filePath));
  ctx.handle("book:comic:view", (_meta, filePath, view) => setComicView(ctx.db, filePath, view));

  configureLegacyMigration({
    db: ctx.db,
    getBook: (filePath) => cache.getBook(filePath),
    getDefaults: () => peekAIRuntime()?.settings.get().defaults,
  });

  ctx.handle("book:readMarks:get", async (_meta, filePath) => {
    await ensureBookMigrated(filePath);
    return getReadMarks(ctx.db, filePath);
  });
  ctx.handle("book:readMarks:set", (_meta, filePath, chapterId, paraId) => setReadMark(ctx.db, filePath, chapterId, paraId));

  ctx.handle("book:annotations:list", async (_meta, filePath) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:annotations:list: filePath required");
    await ensureBookMigrated(filePath);
    return listAnnotations(ctx.db, filePath);
  });
  ctx.handle("book:annotations:add", async (_meta, a) => {
    // Cached while the book is open; a row without a position is placed later (`collectNotes`).
    const content = typeof a?.filePath === "string" && a.filePath ? await cache.getBook(a.filePath).catch(() => null) : null;
    return addAnnotation(ctx.db, a, Date.now(), content ? positionOf(content, a) : null);
  });
  ctx.handle("book:annotations:update", (_meta, ids, patch) => updateAnnotations(ctx.db, ids, patch));
  ctx.handle("book:annotations:delete", (_meta, id) => deleteAnnotation(ctx.db, id));
  ctx.handle("book:anchors:list", async (_meta, filePath) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:anchors:list: filePath required");
    await ensureBookMigrated(filePath);
    return listAnchors(ctx.db, filePath);
  });
  ctx.handle("book:anchors:set", (_meta, a) => setAnchor(ctx.db, a));
  ctx.handle("book:anchors:delete", (_meta, kind, refId) => deleteAnchor(ctx.db, kind, refId));

  const notes = { db: ctx.db, getBook: (filePath: string) => cache.getBook(filePath) };
  ctx.handle("book:notes:list", async (_meta, filePath) => {
    if (filePath !== undefined && (typeof filePath !== "string" || !filePath)) throw new Error("book:notes:list: filePath must be a string");
    if (filePath !== undefined) await ensureBookMigrated(filePath);
    return collectNotes(notes, filePath);
  });
  ctx.handle("book:notes:export", (meta, req) => exportNotes(notes, meta.senderId, req));
  ctx.handle("book:card:save", (meta, png, name) => saveCard(meta.senderId, png, name));
  ctx.handle("book:card:copy", (_meta, png) => copyCard(png));

  ctx.handle("book:reveal", (_meta, filePath, ref) => {
    if (typeof filePath !== "string" || !filePath) throw new Error("book:reveal: filePath required");
    const r = (ref ?? {}) as { chapterId?: unknown; paraId?: unknown; mark?: unknown };
    if (typeof r.chapterId !== "string" || typeof r.paraId !== "string") throw new Error("book:reveal: ref.chapterId and ref.paraId required");
    revealInReader(filePath, { filePath, chapterId: r.chapterId, paraId: r.paraId, ...(typeof r.mark === "string" && r.mark ? { mark: r.mark } : {}) });
  });

  ctx.handle("lexicon:get", () => lexicon.get());
  ctx.handle("lexicon:set", (_meta, entries) => {
    if (!Array.isArray(entries)) throw new Error("lexicon:set: entries must be an array");
    return lexicon.set(entries);
  });
}
