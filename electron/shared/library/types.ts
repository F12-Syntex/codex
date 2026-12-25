/**
 * Smart library tagging + series detection (AI_AUDIT §6 F5; owner WS-E for Phase 2d).
 *
 * PURE: no `electron`, Node or DOM imports. Shared by main (`electron/library/*`,
 * `electron/ai/tasks/library-tags.ts`) and the renderer (`src/lib/library/*`).
 *
 * Library rows are keyed by `filePath` like every other per-book table of the rebuild (ids of the
 * legacy `items` table change when a book is re-imported).
 */

import type { Collection, CollectionInput, ShelfInfo, ShelfOverview, ShelfPatch } from "./collections";

// ── Taxonomy ────────────────────────────────────────────────────────────────

/** Fixed genre taxonomy the model must choose from (output is validated against it). */
export const GENRE_TAXONOMY = [
  "Action", "Adventure", "Comedy", "Coming of Age", "Cultivation", "Drama", "Dystopian", "Fantasy",
  "Game / LitRPG", "Harem", "Historical", "Horror", "Isekai", "Martial Arts", "Mecha", "Mystery",
  "Non-fiction", "Philosophical", "Post-apocalyptic", "Psychological", "Romance", "School Life",
  "Science Fiction", "Slice of Life", "Sports", "Supernatural", "Thriller", "Tragedy", "Urban Fantasy",
  "Wuxia / Xianxia", "Young Adult",
] as const;
export type Genre = (typeof GENRE_TAXONOMY)[number];

/** Content warnings the model may flag (validated). */
export const CONTENT_WARNINGS = [
  "Violence", "Gore", "Sexual content", "Abuse", "Self-harm", "Suicide", "Substance use", "Death",
  "Torture", "Strong language",
] as const;

/** Common spellings the model (or a web lookup) returns → taxonomy entry. */
export const GENRE_SYNONYMS: Readonly<Record<string, Genre>> = {
  "sci-fi": "Science Fiction", "scifi": "Science Fiction", "science-fiction": "Science Fiction", "sf": "Science Fiction",
  "litrpg": "Game / LitRPG", "gamelit": "Game / LitRPG", "game": "Game / LitRPG", "system": "Game / LitRPG",
  "xianxia": "Wuxia / Xianxia", "wuxia": "Wuxia / Xianxia", "xuanhuan": "Cultivation",
  "slice-of-life": "Slice of Life", "sol": "Slice of Life", "school": "School Life",
  "ya": "Young Adult", "young-adult": "Young Adult", "nonfiction": "Non-fiction", "non fiction": "Non-fiction",
  "post apocalyptic": "Post-apocalyptic", "apocalypse": "Post-apocalyptic", "apocalyptic": "Post-apocalyptic",
  "urban": "Urban Fantasy", "romcom": "Romance", "rom-com": "Romance", "suspense": "Thriller",
  "crime": "Mystery", "detective": "Mystery", "paranormal": "Supernatural", "martial-arts": "Martial Arts",
  "coming-of-age": "Coming of Age", "dystopia": "Dystopian", "history": "Historical", "psychology": "Psychological",
};

function genreKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const GENRE_INDEX = new Map<string, Genre>(GENRE_TAXONOMY.map((g) => [genreKey(g), g]));
for (const [k, v] of Object.entries(GENRE_SYNONYMS)) GENRE_INDEX.set(genreKey(k), v);
// "Wuxia / Xianxia" and "Game / LitRPG" are also matched by either half.
for (const g of GENRE_TAXONOMY) if (g.includes("/")) for (const half of g.split("/")) GENRE_INDEX.set(genreKey(half), g);

/** Maps a free-form genre to the taxonomy, or null. */
export function normalizeGenre(raw: unknown): Genre | null {
  if (typeof raw !== "string") return null;
  return GENRE_INDEX.get(genreKey(raw)) ?? null;
}

export function normalizeWarning(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const k = genreKey(raw);
  return CONTENT_WARNINGS.find((w) => genreKey(w) === k) ?? null;
}

// ── Stored data ─────────────────────────────────────────────────────────────

export type LibraryTagKind = "genre" | "trope" | "warning";
export type LibraryDecision = "suggested" | "accepted" | "dismissed";
/** Who proposed it: the `library.tag` task, a web lookup (`book.lookup`), the user, or filename rules. */
export type LibrarySource = "ai" | "web" | "user" | "local";

export interface LibraryTag {
  tag: string;
  kind: LibraryTagKind;
  status: LibraryDecision;
  source: LibrarySource;
}

export interface ItemSeries {
  name: string;
  /** Volume / issue number; null when the item belongs to the series without a number. */
  number: number | null;
  status: LibraryDecision;
  source: LibrarySource;
}

export interface ItemLibraryInfo {
  filePath: string;
  tags: LibraryTag[];
  series: ItemSeries | null;
  /** From the last `library.tag` run. */
  language?: string;
  oneLine?: string;
  taggedAt?: number;
}

/** Light per-book summary for the grid (accepted data only, plus a count of pending suggestions). */
export interface LibraryOverviewEntry {
  genres: string[];
  series?: { name: string; number: number | null };
  /** Suggested tags / series waiting for a decision. */
  pending: number;
}
export type LibraryOverview = Record<string, LibraryOverviewEntry>;

// ── Tagging runs ────────────────────────────────────────────────────────────

export interface LibraryTagRequest {
  /** Default: every library item of `section` (or the whole library). */
  filePaths?: string[];
  section?: "books" | "comic";
  /** Re-tag items that were already tagged by the current task version. */
  force?: boolean;
  /** The user is waiting (e.g. one book from its details sheet): Interactive priority. */
  interactive?: boolean;
}

export interface LibraryTagRun {
  runId: string;
  state: "running" | "done" | "cancelled";
  /** Items queued in this run. */
  total: number;
  done: number;
  failed: number;
  startedAt: number;
  finishedAt?: number;
  /** Last job error (e.g. "No API key"). */
  error?: string;
}

// ── Series detection ────────────────────────────────────────────────────────

export interface SeriesVolume {
  filePath: string;
  title: string;
  number: number | null;
}

export interface SeriesSuggestion {
  /** Normalised series key (`seriesKey(name)`). */
  key: string;
  name: string;
  /** "local": filename/title rules; "ai": from `library.tag` results. */
  source: "local" | "ai";
  volumes: SeriesVolume[];
}

export interface SeriesAssignment {
  filePath: string;
  /** null clears / dismisses the item's series suggestion. */
  name: string | null;
  number?: number | null;
  /** Default "accepted". "dismissed" hides this name for this item in future detections. */
  status?: "accepted" | "dismissed";
}

// ── Task I/O (`library.tag`, `book.lookup`) ────────────────────────────────

export interface LibraryTagItemInput {
  filePath: string;
  title: string;
  author?: string;
  /** File name without directories. */
  filename: string;
  /** Last folder names (never the full path). */
  folder?: string;
  format?: string;
  /** File signature (mtime + size) so a changed file is re-tagged instead of answered from cache. */
  sig?: string;
}

export interface LibraryTagInput {
  items: LibraryTagItemInput[];
}

export interface LibraryTagItemResult {
  genres: string[];
  tropes: string[];
  series: { name: string; number: number | null } | null;
  warnings: string[];
  language?: string;
  oneLine?: string;
}

export interface LibraryTagOutput {
  /** filePath → result; items the model skipped are absent. */
  items: Record<string, LibraryTagItemResult>;
}

export interface BookLookupInput {
  title: string;
  author?: string;
  /** File name without directories: often names the book better than its metadata does. */
  filename?: string;
}

export type PublicationStatus = "Ongoing" | "Completed" | "Hiatus" | "Cancelled";

/** What readers elsewhere give the book. Never the reader's own rating. */
export interface WebRating {
  value: number;
  outOf: 5 | 10 | 100;
  votes?: number;
  /** Name of the site. */
  source?: string;
  url?: string;
}

export interface WebSource {
  name: string;
  url: string;
}

export interface BookLookupResult {
  title?: string;
  author?: string;
  description?: string;
  genres?: Genre[];
  themes?: string[];
  warnings?: string[];
  series?: { name: string; number: number | null };
  rating?: WebRating;
  status?: PublicationStatus;
  /** First published. */
  year?: number;
  /** Written in, as an English word. */
  language?: string;
  alternativeNames?: string[];
  coverUrl?: string;
  sources?: WebSource[];
}

/** The part of a lookup kept for show, apart from anything the reader enters. */
export type BookWebInfo = Pick<BookLookupResult, "rating" | "status" | "year" | "language" | "alternativeNames" | "sources"> & {
  /** Epoch ms. */
  foundAt: number;
};

// ── RPC (merged into `RpcMap` by `electron/shared/rpc.ts`) ──────────────────

export interface LibraryRpcMap {
  /** Accepted genres + series and pending counts for the grid (all items, or `filePaths`). */
  "library:overview": (filePaths?: string[]) => LibraryOverview;
  "library:item": (filePath: string) => ItemLibraryInfo;
  /** Accept or dismiss suggested tags (dismissed tags never come back from later runs). */
  "library:tags:decide": (filePath: string, tags: { tag: string; kind: LibraryTagKind }[], decision: "accept" | "dismiss") => ItemLibraryInfo;
  /** Store tags the user confirmed elsewhere (e.g. genres from "Fetch details") as accepted. */
  "library:tags:add": (filePath: string, kind: LibraryTagKind, tags: string[], source: LibrarySource) => ItemLibraryInfo;
  /** Batched `library.tag` jobs (Background priority, lane `library`). Joins a running run. */
  "library:tag:start": (req: LibraryTagRequest) => LibraryTagRun;
  "library:tag:status": () => LibraryTagRun | null;
  "library:tag:cancel": () => void;
  /** Local filename/title rules first, then series names from tagging results. */
  "library:series:detect": (filePaths?: string[]) => SeriesSuggestion[];
  "library:series:apply": (assignments: SeriesAssignment[]) => LibraryOverview;
  /** Reading progress of every book (`readProgress:*` settings), without loading every setting
   *  over IPC at start-up (AI_AUDIT §7 #5). */
  "library:progress": () => Record<string, LibraryProgress>;
  /** The reader reached the end of the book's last chapter by reading, not by a jump. */
  "library:reading:end": (filePath: string) => void;
  /** Reverts an automatic shelf move (`shelved` event); null when the book was moved again since. */
  "library:reading:undo": (undoId: string) => ShelfMove | null;
  "library:bulk:apply": (req: BulkEditRequest) => BulkEditResult;
  /** Puts back everything one bulk edit changed. */
  "library:bulk:undo": (undoId: string) => BulkEditedItem[];
  /** Rating, finish date and last page turn of every book that has any. */
  "library:shelf:overview": () => ShelfOverview;
  "library:shelf:set": (filePath: string, patch: ShelfPatch) => ShelfInfo;
  "library:collections:list": () => Collection[];
  /** Creates (no id) or updates. Rejects without a name, or for a smart one without a usable rule. */
  "library:collections:save": (input: CollectionInput) => Collection;
  "library:collections:delete": (id: number) => void;
  /** Add or remove books of a hand-picked collection. */
  "library:collections:members": (id: number, filePaths: string[], member: boolean) => Collection;
}

export interface LibraryProgress {
  /** 0-based chapter the reader is on. */
  chapter: number;
  totalChapters: number;
  /** 0-based page within the chapter, and the chapter's page count at the reader's layout. */
  page?: number;
  totalPages?: number;
  /** The number the reader shows for this chapter, of how many. Null on a cover, contents page or
   *  other page outside the story; missing in places saved before 1.18. */
  number?: number | null;
  numbered?: number;
  /** Epoch ms. */
  lastReadAt?: number;
  /** The end of the last chapter was reached. */
  finished?: boolean;
}

/** Where a book now is, after a move made in main. */
export interface ShelfMove {
  id: number;
  filePath: string;
  section: "books" | "comic";
  view: string;
}

/** Broadcast to every window on `library:event`. */
export type LibraryEvent =
  | { type: "progress"; filePath: string; progress: LibraryProgress }
  | { type: "shelved"; reason: "opened" | "finished"; title: string; move: ShelfMove; undoId: string };

// ── Bulk edit ───────────────────────────────────────────────────────────────

/** Only the given fields change. */
export interface BulkEditRequest {
  ids: number[];
  author?: string;
  /** `name: null` takes the books out of their series. Books missing from `numbers` get none. */
  series?: { name: string | null; numbers?: Record<number, number | null> };
  addGenres?: string[];
  removeGenres?: string[];
  section?: "books" | "comic";
  view?: string;
}

export interface BulkEditedItem {
  id: number;
  author: string;
  section: "books" | "comic";
  view: string;
}

export interface BulkEditResult {
  undoId: string;
  items: BulkEditedItem[];
}
