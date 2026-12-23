/**
 * Open comics: the manifest the reader works from, page bytes for the `codex-page://` scheme, and
 * the view settings saved per series.
 *
 * Only comics that were opened through `comicManifest` can be read over the scheme, and only their
 * image entries, so a window can't use it to read other files. An evicted comic is reopened on the
 * next request.
 *
 * No `electron` import.
 */

import fs from "fs";
import type { SqlDb } from "../db/sql";
import { buildSections, normalizeComicView } from "../shared/comic/layout";
import { COMIC_PAGE_SCHEME, type ComicDirection, type ComicManifest, type ComicPageSize, type ComicView } from "../shared/comic/types";
import { cleanFilename, guessSeries, seriesKey } from "../shared/library/series";
import { bookIdOf } from "../shared/pipeline/ids";
import type { BookContent } from "../book-parser";
import { openComicArchive, type ComicArchive } from "./comic-archive";
import { migrateComicPlaces } from "./comic-places";
import { imageMime } from "./image-info";
import { settingsKV } from "./lexicon-store";

interface Info { direction?: ComicDirection; series?: string }
interface OpenComic { stamp: string; archive: ComicArchive; manifest: ComicManifest; info: Info }

const MAX_OPEN = 4;
const paths = new Map<string, string>(); // bookId → filePath, for the page scheme
const open = new Map<string, { stamp: string; comic: Promise<OpenComic> }>(); // filePath → comic, LRU order

export function parseComicInfo(xml: string | null): Info {
  if (!xml) return {};
  const tag = (name: string) => new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, "i").exec(xml)?.[1];
  const manga = tag("Manga")?.toLowerCase();
  const series = tag("Series")?.replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"');
  return {
    ...(manga === "yesandrighttoleft" ? { direction: "rtl" as const } : manga === "no" ? { direction: "ltr" as const } : {}),
    ...(series ? { series } : {}),
  };
}

function stampOf(filePath: string): string {
  let s: fs.Stats;
  try {
    s = fs.statSync(filePath);
  } catch {
    throw new Error("The file has been moved or deleted.");
  }
  return `${Math.round(s.mtimeMs).toString(36)}-${s.size.toString(36)}`;
}

async function load(filePath: string, stamp: string): Promise<OpenComic> {
  const archive = await openComicArchive(filePath);
  const [sizes, xml] = await Promise.all([
    archive.slowSizes ? null : archive.sizes(),
    archive.comicInfo().catch(() => null),
  ]);
  const info = parseComicInfo(xml);
  const bookId = bookIdOf(filePath);
  const manifest: ComicManifest = {
    bookId,
    // The stamp makes a replaced file's pages new URLs, so cached images never go stale.
    pages: archive.names.map((name, i) => ({
      url: `${COMIC_PAGE_SCHEME}://${bookId}/${i}?v=${stamp}`, name, width: sizes?.[i].width ?? 0, height: sizes?.[i].height ?? 0,
    })),
    sections: buildSections(archive.names),
    ...(info.direction ? { direction: info.direction } : {}),
    sizesPending: archive.slowSizes,
  };
  return { stamp, archive, manifest, info };
}

function drop(filePath: string): void {
  const e = open.get(filePath);
  open.delete(filePath);
  void e?.comic.then((c) => c.archive.close(), () => undefined);
}

function openComic(filePath: string): Promise<OpenComic> {
  const stamp = stampOf(filePath);
  const hit = open.get(filePath);
  if (hit?.stamp === stamp) {
    open.delete(filePath);
    open.set(filePath, hit);
    return hit.comic;
  }
  if (hit) drop(filePath);
  const comic = load(filePath, stamp);
  open.set(filePath, { stamp, comic });
  paths.set(bookIdOf(filePath), filePath);
  comic.catch(() => { if (open.get(filePath)?.comic === comic) open.delete(filePath); });
  for (const fp of open.keys()) {
    if (open.size <= MAX_OPEN) break;
    drop(fp);
  }
  return comic;
}

export async function comicManifest(filePath: string): Promise<ComicManifest> {
  return (await openComic(filePath)).manifest;
}

/** Convert places saved by earlier versions. Must finish before a window reads them. */
export async function prepareComicPlaces(db: SqlDb, filePath: string): Promise<void> {
  const { archive, manifest } = await openComic(filePath);
  migrateComicPlaces(db, filePath, { entries: archive.entries, names: archive.names, sections: manifest.sections });
}

export async function comicSizes(filePath: string): Promise<ComicPageSize[]> {
  return (await openComic(filePath)).archive.sizes();
}

export function closeAllComics(): void {
  for (const fp of [...open.keys()]) drop(fp);
}

/** Answers a `codex-page://<bookId>/<index>` request. */
export async function comicPageResponse(url: string): Promise<{ status: number; body: Buffer | null; headers: Record<string, string> }> {
  const fail = (status: number) => ({ status, body: null, headers: {} });
  let bookId: string;
  let index: number;
  try {
    const u = new URL(url);
    bookId = u.hostname;
    const m = /^\/(\d+)$/.exec(u.pathname);
    if (!m) return fail(404);
    index = Number(m[1]);
  } catch {
    return fail(400);
  }
  const filePath = paths.get(bookId);
  if (!filePath) return fail(404);
  try {
    const { archive } = await openComic(filePath);
    if (index >= archive.names.length) return fail(404);
    const body = await archive.readPage(index);
    return {
      status: 200,
      body,
      headers: {
        "content-type": imageMime(body, archive.names[index]),
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=31536000, immutable",
      },
    };
  } catch (err) {
    console.warn(`[comic] page ${index + 1} of "${filePath}" failed:`, err instanceof Error ? err.message : err);
    return fail(500);
  }
}

/** One page's file, for the translation task. */
export async function comicPageFile(filePath: string, index: number): Promise<{ body: Buffer; mime: string }> {
  const { archive } = await openComic(filePath);
  if (index >= archive.names.length) throw new Error(`comic: no page ${index + 1}`);
  const body = await archive.readPage(index);
  return { body, mime: imageMime(body, archive.names[index]) };
}

/** Cover image as a data URI (library import); "" when there is none. */
export async function comicCover(filePath: string): Promise<string> {
  let archive: ComicArchive | null = null;
  try {
    archive = await openComicArchive(filePath);
    const body = await archive.readPage(0);
    return `data:${imageMime(body, archive.names[0])};base64,${body.toString("base64")}`;
  } catch {
    return "";
  } finally {
    archive?.close();
  }
}

/** Book content for main-side readers (assistant, tagging): page links, never image bytes. */
export async function comicBookContent(filePath: string): Promise<BookContent> {
  const m = await comicManifest(filePath);
  const chapters = m.sections.map((s) => {
    const pages = m.pages.slice(s.start, s.start + s.count).map((_, k) => `${COMIC_PAGE_SCHEME}://${m.bookId}/${s.start + k}`);
    return { title: s.title, paragraphs: pages, htmlParagraphs: pages };
  });
  return { chapters, isImageBook: true, toc: chapters.map((c, i) => ({ label: c.title, chapterIndex: i })) };
}

// ── View settings per series ────────────────────────────────────────────────

const VIEW_PREFIX = "comicView:";
const DIRECTION_KEY = "comicDirection";

/** Accepted series, then ComicInfo, then the series read from the title or file name. */
export function comicSeriesKey(db: SqlDb, filePath: string, infoSeries?: string): string {
  const row = <T,>(sql: string): T | undefined => {
    try { return db.get<T>(sql, [filePath]); } catch { return undefined; } // table not created yet
  };
  const accepted = row<{ series_key: string }>("SELECT series_key FROM item_series WHERE file_path = ?")?.series_key;
  if (accepted) return accepted;
  const title = row<{ title: string }>("SELECT title FROM items WHERE filePath = ?")?.title || cleanFilename(filePath);
  const name = infoSeries || guessSeries({ filePath, title })?.name || cleanFilename(title);
  return seriesKey(name) || filePath;
}

async function keyFor(db: SqlDb, filePath: string): Promise<string> {
  return VIEW_PREFIX + comicSeriesKey(db, filePath, (await openComic(filePath)).info.series);
}

export async function getComicView(db: SqlDb, filePath: string): Promise<{ view: ComicView | null; lastDirection: ComicDirection | null }> {
  const kv = settingsKV(db);
  let view: ComicView | null = null;
  try {
    view = normalizeComicView(JSON.parse(kv.get(await keyFor(db, filePath)) ?? "null"));
  } catch { /* unreadable: start fresh */ }
  const last = kv.get(DIRECTION_KEY);
  return { view, lastDirection: last === "ltr" || last === "rtl" ? last : null };
}

export async function setComicView(db: SqlDb, filePath: string, raw: unknown): Promise<void> {
  const view = normalizeComicView(raw);
  if (!view) throw new Error("book:comic:view: invalid settings");
  const kv = settingsKV(db);
  kv.set(await keyFor(db, filePath), JSON.stringify(view));
  kv.set(DIRECTION_KEY, view.direction);
}
