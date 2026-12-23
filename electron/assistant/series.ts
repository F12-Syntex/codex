/**
 * Series catch-up planning: which earlier volumes of a book's series are in the library, how much
 * of each has actually been read, and how many AI requests a catch-up needs. No AI calls here.
 */

import type { SqlDb } from "../db/sql";
import type { SeriesPlan, SeriesPlanVolume, SeriesPosition, SeriesVolumeRef } from "../shared/assistant/types";
import type { SourceChapter } from "../shared/pipeline/types";
import { guessSeries, seriesKey, type SeriesGuess } from "../shared/library/series";
import { getFrontier } from "../knowledge/frontier";
import type { BookContentReader } from "./contracts";
import { isChapterRead, readFrontier } from "./reading-scope";

export interface LibraryBook {
  filePath: string;
  title: string;
}

/** What the library knows about series membership (`LibraryStore` satisfies it). */
export interface SeriesFacts {
  /** Accepted by the reader (number may be missing). */
  series(filePath: string): { name: string; number: number | null; status: string } | null;
  isDismissed(filePath: string, key: string): boolean;
}

/** Accepted series first, then the title / file name, then the AI suggestion. */
function membership(item: LibraryBook, facts: SeriesFacts): (SeriesGuess & { key: string }) | null {
  const known = facts.series(item.filePath);
  const local = guessSeries(item);
  const pick = known?.status === "accepted" ? { name: known.name, number: known.number ?? local?.number ?? null } : local ?? known;
  if (!pick) return null;
  const key = seriesKey(pick.name);
  if (!key || (known?.status !== "accepted" && facts.isDismissed(item.filePath, key))) return null;
  return { name: pick.name, number: pick.number, key };
}

export function findSeries(filePath: string, items: readonly LibraryBook[], facts: SeriesFacts): SeriesPosition | null {
  const me = items.find((i) => i.filePath === filePath);
  const mine = me && membership(me, facts);
  if (!mine || mine.number === null) return null;
  const earlier = new Map<number, SeriesVolumeRef>();
  for (const it of items) {
    if (it.filePath === filePath) continue;
    const m = membership(it, facts);
    if (!m || m.key !== mine.key || m.number === null || m.number >= mine.number || earlier.has(m.number)) continue;
    earlier.set(m.number, { filePath: it.filePath, title: it.title, number: m.number });
  }
  if (earlier.size === 0) return null;
  return { name: mine.name, number: mine.number, earlier: [...earlier.values()].sort((a, b) => a.number - b.number) };
}

const chars = (chs: SourceChapter[]) => chs.reduce((n, c) => n + c.paras.reduce((m, p) => m + (p.kind === "image" ? 0 : p.text.length), 0), 0);
/** Covers, title pages and contents pages are not chapters of the story. */
const isStory = (ch: SourceChapter) => chars([ch]) >= 300 && !/^\s*(?:table of contents|contents|toc)\s*$/i.test(ch.title);

export interface ReadVolume extends SeriesPlanVolume {
  /** Finished story chapters, in order. */
  chapters: SourceChapter[];
}

/** Chapter indexes whose summary would need a request (not summarised, not already processed). */
export function chaptersToSummarise(db: SqlDb, filePath: string, chapters: SourceChapter[], summarised: Set<number>): number[] {
  const done = new Set(
    db.all<{ chapter_index: number }>(
      `SELECT chapter_index FROM knowledge_runs WHERE file_path = ? AND status IN ('done', 'skipped')
       UNION SELECT chapter_index FROM wiki_processed WHERE file_path = ?`, [filePath, filePath],
    ).map((r) => Number(r.chapter_index)),
  );
  return chapters.filter((c) => !summarised.has(c.index) && !done.has(c.index)).map((c) => c.index);
}

export function summariesOf(db: SqlDb, filePath: string): Map<number, string> {
  return new Map(
    db.all<{ chapter_index: number; summary: string }>("SELECT chapter_index, summary FROM wiki_chapter_summaries WHERE file_path = ? ORDER BY chapter_index", [filePath])
      .filter((r) => r.summary?.trim())
      .map((r) => [Number(r.chapter_index), r.summary.trim()]),
  );
}

/** Only chapters finished in Codex; a volume that was never opened contributes nothing. */
export async function readVolume(db: SqlDb, books: BookContentReader, v: SeriesVolumeRef): Promise<ReadVolume> {
  const none: ReadVolume = { ...v, chapters: [], chaptersRead: 0, chaptersTotal: 0, missingSummaries: 0, state: "unread" };
  // Always how far was read, whatever the spoiler setting (re-reading must not hide a finished book).
  const f = readFrontier({ getFrontier: (fp) => getFrontier(db, fp, "frontier") }, v.filePath);
  let story: SourceChapter[];
  try {
    story = (await books.getBook(v.filePath)).chapters.filter(isStory);
  } catch {
    return { ...none, state: "unreadable" };
  }
  if (story.length === 0) return { ...none, state: "unreadable" };
  const chapters = story.filter((c) => isChapterRead(f, c));
  const base = { ...none, chaptersTotal: story.length };
  if (chapters.length === 0) return base;
  const unread = story.filter((c) => !chapters.includes(c));
  return {
    ...base,
    chapters,
    chaptersRead: chapters.length,
    missingSummaries: chaptersToSummarise(db, v.filePath, chapters, new Set(summariesOf(db, v.filePath).keys())).length,
    // Notes and adverts after the last page don't make a finished book "partly read".
    state: chars(unread) <= chars(story) * 0.02 ? "read" : "partial",
  };
}

export async function planSeries(db: SqlDb, books: BookContentReader, pos: SeriesPosition): Promise<SeriesPlan> {
  const volumes: SeriesPlanVolume[] = [];
  for (const v of pos.earlier) {
    const { chapters: _chapters, ...plan } = await readVolume(db, books, v);
    void _chapters;
    volumes.push(plan);
  }
  const missing = volumes.reduce((n, v) => n + v.missingSummaries, 0);
  return { ...pos, volumes, enough: volumes.some((v) => v.chaptersRead > 0), requests: { full: missing + 1, quick: 1 } };
}
