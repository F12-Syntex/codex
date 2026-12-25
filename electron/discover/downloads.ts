/**
 * Downloads novels one at a time, oldest first (electron/discover.test.ts).
 *
 * Every chapter is saved as it arrives, so stopping, a lost connection or closing Codex costs
 * nothing. A chapter the site doesn't have is marked in the book and can be looked for again; when
 * the site stops answering, the download stops too, rather than make a book full of holes.
 */

import type { InstallerDownloadRow } from "../database";
import { freePath, NO_TEXT, writeEpub } from "./epub";
import type { PartStore } from "./parts";
import { PATIENT_TRIES, type PoliteFetcher } from "./polite-fetch";
import { readOldBook } from "./rewrite";
import { siteById, type NovelSite } from "./sites";
import { SiteError, type ChapterLink, type DownloadProgressEvent, type NovelInfo } from "./types";

export interface DownloadStore {
  add(d: { sourceId: string; novelTitle: string; novelAuthor: string | null; novelUrl: string; thumbnail: string | null; chaptersJson: string; totalChapters: number }): number;
  get(id: number): InstallerDownloadRow | null;
  list(): InstallerDownloadRow[];
  progress(id: number, done: number): void;
  status(id: number, status: string, extra?: { error?: string; epubPath?: string }): void;
  remove(id: number): void;
}

export interface DownloadDeps {
  store: DownloadStore;
  parts: PartStore;
  fetcher: Pick<PoliteFetcher, "page" | "file">;
  /** Where finished books go. */
  booksDir: string;
  /** The book is ready: put it in the library. `filled`: chapters, from 1, that were empty in it before. */
  onBook: (file: string, filled: number[]) => Promise<void>;
  tell: (e: DownloadProgressEvent) => void;
  site?: (id: string) => NovelSite;
  now?: () => number;
}

/** This many chapters in a row with nothing in them means the site changed, not that they are missing. */
const TOO_MANY_MISSING = 5;
const isActive = (status: string) => status === "queued" || status === "downloading";

export class DownloadManager {
  private running: { id: number; stop: AbortController } | null = null;
  private working: Promise<void> | null = null;

  constructor(private readonly d: DownloadDeps) {}

  queue(sourceId: string, novel: NovelInfo): number {
    if (!novel.chapters.length) throw new Error("This novel has no chapters to download.");
    const id = this.d.store.add({
      sourceId,
      novelTitle: novel.title,
      novelAuthor: novel.author || null,
      novelUrl: novel.url,
      thumbnail: novel.thumbnail || null,
      chaptersJson: JSON.stringify(novel.chapters),
      totalChapters: novel.chapters.length,
    });
    this.tell(id, "queued", 0, novel.chapters.length);
    this.work();
    return id;
  }

  cancel(id: number): void {
    const row = this.d.store.get(id);
    if (!row || !isActive(row.status)) return;
    this.d.store.status(id, "cancelled");
    if (this.running?.id === id) this.running.stop.abort();
    this.tell(id, "cancelled", row.current_chapter, row.total_chapters);
  }

  /** Carries on with a stopped or failed download, or looks again for a finished book's missing chapters. */
  retry(id: number): void {
    const row = this.d.store.get(id);
    if (!row || isActive(row.status)) return;
    this.d.store.status(id, "queued");
    this.tell(id, "queued", row.current_chapter, row.total_chapters);
    this.work();
  }

  remove(id: number): void {
    this.cancel(id);
    this.d.store.remove(id);
    this.d.parts.remove(id);
  }

  /** Takes finished ones off the list. Stopped and failed ones stay: they can still be carried on. */
  clearFinished(): void {
    for (const row of this.d.store.list()) if (row.status === "completed") this.remove(row.id);
  }

  /** After a start: carry on with what was running when Codex closed. */
  resume(): void {
    const rows = this.d.store.list();
    this.d.parts.sweep(new Set(rows.map((r) => r.id)));
    for (const row of rows) if (row.status === "downloading") this.d.store.status(row.id, "queued");
    this.work();
  }

  /** Resolves when nothing is left to do (tests). */
  async idle(): Promise<void> {
    while (this.working) await this.working;
  }

  private work(): void {
    this.working ??= this.workThrough().finally(() => {
      this.working = null;
      // Queued between the last look and now.
      if (this.nextInLine()) this.work();
    });
  }

  private nextInLine(): InstallerDownloadRow | undefined {
    return this.d.store.list().filter((r) => r.status === "queued").sort((a, b) => a.id - b.id)[0];
  }

  private async workThrough(): Promise<void> {
    await Promise.resolve(); // `working` is set before anything runs
    for (let row = this.nextInLine(); row; row = this.nextInLine()) await this.download(row);
  }

  private tell(id: number, status: string, current: number, total: number, chapterTitle = "", eta: number | null = null): void {
    this.d.tell({ id, status, current, total, chapterTitle, eta });
  }

  private async download(row: InstallerDownloadRow): Promise<void> {
    const { id } = row;
    const { store } = this.d;
    const stop = new AbortController();
    this.running = { id, stop };
    let total = row.total_chapters;
    let done = 0;
    try {
      store.status(id, "downloading");
      const site = (this.d.site ?? siteById)(row.source_id);
      const chapters = JSON.parse(row.chapters_json) as ChapterLink[];
      total = chapters.length;
      const have = this.d.parts.read(id);
      const wanted = chapters.filter((c) => !have.has(c.url));
      done = total - wanted.length;
      store.progress(id, done);
      this.tell(id, "downloading", done, total);
      await this.fetchChapters(site, wanted, stop.signal, (chapter, html, eta) => {
        if (html) {
          this.d.parts.add(id, chapter.url, html);
          have.set(chapter.url, html);
          done++;
          store.progress(id, done);
        }
        this.tell(id, "downloading", done, total, chapter.title, eta);
      });
      if (!have.size) throw new SiteError("empty", `${site.name} has no text for these chapters.`);

      const missing = total - done;
      const old = readOldBook(row.epub_path);
      const cover = old?.cover ?? (await this.cover(site, row.thumbnail, stop.signal));
      const file = row.epub_path ?? freePath(this.d.booksDir, row.novel_title);
      const written = await writeEpub(file, {
        title: row.novel_title,
        author: row.novel_author ?? "",
        url: row.novel_url,
        cover,
        coverPage: old?.coverPage,
        chapters: chapters.map((c) => ({
          title: c.title,
          html: have.get(c.url) ?? `<p><em>${site.name} ${NO_TEXT}</em></p>`,
        })),
      }, () => stop.signal.aborted);
      if (!written || stop.signal.aborted) return;
      const note = missing ? `${missing} ${missing === 1 ? "chapter was" : "chapters were"} missing on ${site.name}` : undefined;
      store.status(id, "completed", { epubPath: file, error: note });
      if (!missing) this.d.parts.remove(id);
      await this.d.onBook(file, (old?.missing ?? []).filter((n) => have.has(chapters[n - 1]?.url))).catch((err) => console.error("[discover] could not add the book to the library", err));
      this.tell(id, "completed", done, total, "", 0);
    } catch (err) {
      // `cancel` has already said so.
      if (stop.signal.aborted) return;
      if (!(err instanceof SiteError)) console.error("[discover] download failed", err);
      store.status(id, "failed", { error: err instanceof SiteError ? err.message : `Codex couldn't save the book: ${err instanceof Error ? err.message : String(err)}` });
      this.tell(id, "failed", done, total);
    } finally {
      if (this.running?.stop === stop) this.running = null;
    }
  }

  /** `got` hears of each chapter, with "" for one the site doesn't have. Throws when the site gives up on us. */
  private async fetchChapters(site: NovelSite, chapters: readonly ChapterLink[], signal: AbortSignal, got: (c: ChapterLink, html: string, eta: number) => void): Promise<void> {
    const now = this.d.now ?? Date.now;
    const recent: number[] = [];
    let missingInARow = 0;
    for (let i = 0; i < chapters.length; i++) {
      signal.throwIfAborted();
      const started = now();
      const url = site.address(chapters[i].url);
      let html = "";
      try {
        if (url) html = site.chapter(await this.d.fetcher.page(url, site.name, PATIENT_TRIES, signal), chapters[i].title);
      } catch (err) {
        if (signal.aborted || !(err instanceof SiteError) || err.kind !== "gone") throw err;
      }
      signal.throwIfAborted();
      missingInARow = html ? 0 : missingInARow + 1;
      if (missingInARow >= TOO_MANY_MISSING) {
        throw new SiteError("changed", `${site.name} gave ${TOO_MANY_MISSING} chapters in a row without any text. What arrived is kept.`);
      }
      recent.push(now() - started);
      if (recent.length > 20) recent.shift();
      const each = recent.reduce((a, b) => a + b, 0) / recent.length;
      got(chapters[i], html, Math.round(((chapters.length - i - 1) * each) / 1000));
    }
  }

  /** A book without its cover is better than no book. */
  private async cover(site: NovelSite, url: string | null, signal: AbortSignal): Promise<Buffer | null> {
    if (!url || !/^https?:\/\//.test(url)) return null;
    try {
      return await this.d.fetcher.file(url, site.name, [2000, 8000], signal);
    } catch (err) {
      if (signal.aborted) throw err;
      return null;
    }
  }
}
