/**
 * Sorting, filtering and per-shelf preferences for the library grid.
 *
 * PURE: no `electron`, Node or DOM imports. Reading progress, genres and series are looked up
 * through a `BrowseContext`, so this module doesn't depend on where they are stored.
 */

export type SortField = "title" | "author" | "added" | "lastRead" | "progress" | "size" | "series" | "format";
export type SortDir = "asc" | "desc";
export type ReadState = "unread" | "started" | "finished";

export const SORT_FIELDS: readonly SortField[] = ["title", "author", "added", "lastRead", "progress", "size", "series", "format"];
export const READ_STATES: readonly ReadState[] = ["unread", "started", "finished"];

/** The direction a field starts in: newest, furthest and biggest first; names A to Z. */
export const DEFAULT_DIR: Readonly<Record<SortField, SortDir>> = {
  title: "asc", author: "asc", series: "asc", format: "asc",
  added: "desc", lastRead: "desc", progress: "desc", size: "desc",
};

export interface BrowseItem {
  id: number;
  title: string;
  author: string;
  format: string;
  filePath: string;
  view: string;
  size: number;
  /** As stored: "YYYY-MM-DD HH:MM:SS" (UTC, SQLite) or ISO 8601. */
  addedAt: string;
}

export interface BrowseContext {
  /** 0–100, or null when the book was never opened. */
  progress: (item: BrowseItem) => number | null;
  /** Epoch ms of the last reading, if any. */
  lastRead: (item: BrowseItem) => number | undefined;
  /** The end was reached (whatever shelf the book is on). */
  finished: (item: BrowseItem) => boolean;
  genres: (item: BrowseItem) => readonly string[];
  series: (item: BrowseItem) => { name: string; number: number | null } | undefined;
}

/** Values within a group are alternatives (OR); groups narrow each other (AND). */
export interface ShelfFilters {
  states: ReadState[];
  formats: string[];
  genres: string[];
  authors: string[];
}

export interface ShelfPrefs {
  sortField: SortField;
  sortDir: SortDir;
  filters: ShelfFilters;
}

export const NO_FILTERS: ShelfFilters = { states: [], formats: [], genres: [], authors: [] };
export const DEFAULT_PREFS: ShelfPrefs = { sortField: "title", sortDir: "asc", filters: NO_FILTERS };

/** "2026-01-02 03:04:05" (SQLite, UTC) or ISO → epoch ms; 0 when unreadable. */
export function addedMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const iso = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw) ? `${raw.replace(" ", "T")}Z` : raw;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function readState(item: BrowseItem, ctx: BrowseContext): ReadState {
  if (item.view === "finished" || item.view === "completed" || ctx.finished(item)) return "finished";
  return ctx.progress(item) === null ? "unread" : "started";
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const compareText = (a: string, b: string): number => collator.compare(a, b);

const byTitle = (a: BrowseItem, b: BrowseItem) => compareText(a.title, b.title) || a.id - b.id;
const isUnknownAuthor = (a: string) => !a.trim() || a.trim().toLowerCase() === "unknown";

/**
 * Sorted copy. Books without a value for the field (never read, no series, unknown author) come last
 * in both directions, and ties are always settled by title A to Z.
 */
export function sortItems<T extends BrowseItem>(items: readonly T[], field: SortField, dir: SortDir, ctx: BrowseContext): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const text = (get: (i: T) => string | null) => (a: T, b: T) => {
    const x = get(a);
    const y = get(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * compareText(x, y);
  };
  const number = (get: (i: T) => number | null) => {
    const keys = new Map(items.map((i) => [i.id, get(i)] as const));
    return (a: T, b: T) => {
      const x = keys.get(a.id) ?? null;
      const y = keys.get(b.id) ?? null;
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return sign * (x - y);
    };
  };

  const compare: Record<SortField, () => (a: T, b: T) => number> = {
    title: () => text((i) => i.title),
    author: () => text((i) => (isUnknownAuthor(i.author) ? null : i.author)),
    format: () => text((i) => i.format),
    added: () => number((i) => addedMs(i.addedAt) || null),
    lastRead: () => number((i) => ctx.lastRead(i) ?? null),
    progress: () => number((i) => (readState(i, ctx) === "finished" ? 100 : ctx.progress(i))),
    size: () => number((i) => i.size || null),
    series: () => {
      const name = text((i) => ctx.series(i)?.name ?? null);
      return (a, b) => name(a, b) || (ctx.series(a) && ctx.series(b)
        // Volumes always read 1, 2, 3… whichever way the series names run.
        ? (ctx.series(a)!.number ?? Infinity) - (ctx.series(b)!.number ?? Infinity) || 0
        : 0);
    },
  };
  const primary = compare[field]();
  return [...items].sort((a, b) => primary(a, b) || byTitle(a, b));
}

export function isFiltered(f: ShelfFilters): boolean {
  return f.states.length + f.formats.length + f.genres.length + f.authors.length > 0;
}

const key = (s: string) => s.trim().toLowerCase();

export function filterItems<T extends BrowseItem>(items: readonly T[], f: ShelfFilters, ctx: BrowseContext): T[] {
  if (!isFiltered(f)) return [...items];
  const formats = new Set(f.formats.map(key));
  const genres = new Set(f.genres.map(key));
  const authors = new Set(f.authors.map(key));
  return items.filter(
    (i) =>
      (f.states.length === 0 || f.states.includes(readState(i, ctx))) &&
      (formats.size === 0 || formats.has(key(i.format))) &&
      (authors.size === 0 || authors.has(key(i.author))) &&
      (genres.size === 0 || ctx.genres(i).some((g) => genres.has(key(g)))),
  );
}

export interface Facet {
  value: string;
  count: number;
}

export interface ShelfFacets {
  states: Facet[];
  formats: Facet[];
  genres: Facet[];
  authors: Facet[];
}

/** What a shelf can be filtered by, with counts. Genres are most common first; the rest A to Z. */
export function shelfFacets(items: readonly BrowseItem[], ctx: BrowseContext): ShelfFacets {
  const tally = (values: Iterable<string>): Facet[] => {
    const m = new Map<string, Facet>();
    for (const v of values) {
      if (!v.trim()) continue;
      const f = m.get(key(v));
      if (f) f.count++;
      else m.set(key(v), { value: v, count: 1 });
    }
    return [...m.values()].sort((a, b) => compareText(a.value, b.value));
  };
  const states = items.map((i) => readState(i, ctx));
  return {
    states: READ_STATES.map((s) => ({ value: s, count: states.filter((x) => x === s).length })),
    formats: tally(items.map((i) => i.format)),
    genres: tally(items.flatMap((i) => [...ctx.genres(i)])).sort((a, b) => b.count - a.count || compareText(a.value, b.value)),
    authors: tally(items.map((i) => i.author)),
  };
}

/** Books in progress, most recently read first. */
export function continueReading<T extends BrowseItem>(items: readonly T[], ctx: BrowseContext, limit = 3): T[] {
  return sortItems(items.filter((i) => readState(i, ctx) === "started"), "lastRead", "desc", ctx).slice(0, limit);
}

// ── Remembered per shelf ────────────────────────────────────────────────────

/** Settings key holding every shelf's sort and filters. */
export const SHELF_PREFS_KEY = "libraryShelfPrefs";
export type ShelfPrefsMap = Record<string, ShelfPrefs>;
export const shelfKey = (section: string, view: string) => `${section}:${view}`;

function strings(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x.trim()))].slice(0, 100) : [];
}

/** Reads saved preferences, dropping anything malformed. */
export function parseShelfPrefs(raw: string | null | undefined): ShelfPrefsMap {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out: ShelfPrefsMap = {};
  for (const [shelf, v] of Object.entries(data as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const p = v as { sortField?: unknown; sortDir?: unknown; filters?: Record<string, unknown> };
    const sortField = SORT_FIELDS.find((f) => f === p.sortField) ?? DEFAULT_PREFS.sortField;
    const f = p.filters && typeof p.filters === "object" ? p.filters : {};
    out[shelf] = {
      sortField,
      sortDir: p.sortDir === "asc" || p.sortDir === "desc" ? p.sortDir : DEFAULT_DIR[sortField],
      filters: {
        states: strings(f.states).filter((s): s is ReadState => (READ_STATES as readonly string[]).includes(s)),
        formats: strings(f.formats),
        genres: strings(f.genres),
        authors: strings(f.authors),
      },
    };
  }
  return out;
}
