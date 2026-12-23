/**
 * Home page rows: Continue, Next in series, Recently added.
 * PURE: no `electron`, Node or DOM imports.
 */

import type { BookFacts } from "./collections";
import { seriesKey } from "./series";

export interface HomeBook extends BookFacts {
  /** Library row id: breaks ties between books imported in the same second. */
  id: number;
  /** The reader has a saved position for this book. */
  started: boolean;
  lastReadAt?: number;
}

export interface SeriesRef {
  name: string;
  number: number | null;
}

export interface NextInSeries {
  filePath: string;
  series: string;
  number: number;
  /** Highest volume finished so far. */
  finishedNumber: number;
}

export interface HomeRows {
  continueReading: string[];
  nextInSeries: NextInSeries[];
  recentlyAdded: string[];
}

export const HOME_ROW_LIMIT = 20;

const isClosed = (b: HomeBook) => b.shelf === "finished" || b.shelf === "dropped";
const inProgress = (b: HomeBook) => !isClosed(b) && (b.started || b.shelf === "reading");

export function continueReading(books: readonly HomeBook[], limit = HOME_ROW_LIMIT): string[] {
  return books
    .filter(inProgress)
    .sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0) || b.progress - a.progress || b.id - a.id)
    .slice(0, limit)
    .map((b) => b.filePath);
}

/**
 * For each series with a finished volume: the lowest later volume that hasn't been started.
 * Quiet when a later volume is already being read (it is in Continue) or was dropped.
 */
export function nextInSeries(
  books: readonly HomeBook[],
  seriesFor: (filePath: string) => SeriesRef | undefined,
  limit = HOME_ROW_LIMIT,
): NextInSeries[] {
  const groups = new Map<string, { name: string; volumes: { book: HomeBook; number: number }[] }>();
  for (const book of books) {
    const s = seriesFor(book.filePath);
    if (!s || s.number === null) continue;
    // A novel and its manga often share a title: keep them apart.
    const key = `${book.section}:${seriesKey(s.name)}`;
    const g = groups.get(key) ?? { name: s.name, volumes: [] };
    g.volumes.push({ book, number: s.number });
    groups.set(key, g);
  }

  const found: { next: NextInSeries; at: number }[] = [];
  for (const { name, volumes } of groups.values()) {
    const finished = volumes.filter((v) => v.book.shelf === "finished");
    if (finished.length === 0) continue;
    const last = Math.max(...finished.map((v) => v.number));
    const later = volumes.filter((v) => v.number > last).sort((a, b) => a.number - b.number);
    if (later.length === 0 || later.some((v) => v.book.shelf === "dropped" || inProgress(v.book))) continue;
    found.push({
      next: { filePath: later[0].book.filePath, series: name, number: later[0].number, finishedNumber: last },
      at: Math.max(...finished.map((v) => Math.max(v.book.finishedAt ?? 0, v.book.lastReadAt ?? 0))),
    });
  }
  return found
    .sort((a, b) => b.at - a.at || a.next.series.localeCompare(b.next.series))
    .slice(0, limit)
    .map((f) => f.next);
}

export function recentlyAdded(books: readonly HomeBook[], limit = HOME_ROW_LIMIT): string[] {
  return [...books]
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || b.id - a.id)
    .slice(0, limit)
    .map((b) => b.filePath);
}

export function buildHome(books: readonly HomeBook[], seriesFor: (filePath: string) => SeriesRef | undefined): HomeRows {
  return {
    continueReading: continueReading(books),
    nextInSeries: nextInSeries(books, seriesFor),
    recentlyAdded: recentlyAdded(books),
  };
}
