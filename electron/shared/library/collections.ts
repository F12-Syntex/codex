/**
 * Collections (named lists and rule-based "smart" lists), ratings and finish dates.
 *
 * PURE: no `electron`, Node or DOM imports. Main stores and validates collections
 * (`electron/library/shelf-store.ts`); the renderer evaluates smart rules over the books it
 * already holds, so a collection updates the moment a book is rated, moved or tagged.
 */

// ── Shelves ─────────────────────────────────────────────────────────────────

/** A shelf independent of the section: books say `bookshelf` / `finished`, comics `series` / `completed`. */
export type Shelf = "library" | "read-later" | "reading" | "finished" | "dropped";
export const SHELVES: readonly Shelf[] = ["library", "read-later", "reading", "finished", "dropped"];

/** `items.view` → shelf. Unknown views count as the main library shelf. */
export function shelfOf(view: string): Shelf {
  switch (view) {
    case "read-later":
    case "reading":
    case "finished":
    case "dropped":
      return view;
    case "completed":
      return "finished";
    default:
      return "library";
  }
}

/** Shelf → the `items.view` value used by that section. */
export function viewOf(shelf: Shelf, section: string): "bookshelf" | "series" | "finished" | "completed" | "read-later" | "reading" | "dropped" {
  const comic = section === "comic";
  if (shelf === "library") return comic ? "series" : "bookshelf";
  if (shelf === "finished") return comic ? "completed" : "finished";
  return shelf;
}

/** `items.addedAt` is "YYYY-MM-DD HH:MM:SS" in UTC (SQLite) or an ISO string (just imported). */
export function parseDbTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const iso = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

// ── Per-book facts kept by the user ─────────────────────────────────────────

export interface ShelfInfo {
  /** 0.5–5 in half steps. */
  rating?: number;
  /** ms. Set when a book moves to Finished; editable. */
  finishedAt?: number;
  /** ms. Last page turn recorded for the book. */
  lastReadAt?: number;
}
export type ShelfOverview = Record<string, ShelfInfo>;

/** null clears the field; an absent key leaves it alone. */
export interface ShelfPatch {
  rating?: number | null;
  finishedAt?: number | null;
}

/** Nearest half star in 0.5–5, or null when there is no usable rating. */
export function normalizeRating(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return Math.min(5, Math.max(0.5, Math.round(value * 2) / 2));
}

// ── Collections ─────────────────────────────────────────────────────────────

export type RuleField =
  | "genre" | "author" | "title" | "series" | "format" | "type" | "shelf" | "rating" | "progress" | "added" | "finished";
export type RuleOp = "is" | "isNot" | "contains" | "atLeast" | "atMost" | "inLast" | "notInLast" | "isSet" | "isNotSet";
export type RuleValue = string | number;

export interface CollectionRule {
  field: RuleField;
  op: RuleOp;
  /** Text, a choice, a number (stars, percent) or a number of days. Unused by isSet / isNotSet. */
  value?: RuleValue;
}

export type CollectionKind = "manual" | "smart";
export type RuleMatch = "all" | "any";

export interface Collection {
  id: number;
  name: string;
  kind: CollectionKind;
  match: RuleMatch;
  rules: CollectionRule[];
  /** Manual collections only: members in the order they were added. */
  filePaths: string[];
}

export interface CollectionInput {
  /** Absent: create. */
  id?: number;
  name: string;
  kind: CollectionKind;
  match?: RuleMatch;
  rules?: CollectionRule[];
}

/** Input the value editor should show for a field. */
export type RuleInput = "text" | "genre" | "choice" | "stars" | "percent" | "days";

export interface RuleFieldSpec {
  label: string;
  input: RuleInput;
  ops: readonly RuleOp[];
  choices?: readonly { value: string; label: string }[];
}

export const RULE_FIELDS: Readonly<Record<RuleField, RuleFieldSpec>> = {
  genre: { label: "Genre", input: "genre", ops: ["is", "isNot", "isSet", "isNotSet"] },
  author: { label: "Author", input: "text", ops: ["contains", "is", "isNot"] },
  title: { label: "Title", input: "text", ops: ["contains", "is", "isNot"] },
  series: { label: "Series", input: "text", ops: ["contains", "is", "isNot", "isSet", "isNotSet"] },
  format: {
    label: "Format", input: "choice", ops: ["is", "isNot"],
    choices: ["EPUB", "PDF", "MOBI", "AZW3", "FB2", "TXT", "HTML", "CBZ", "CBR"].map((f) => ({ value: f, label: f })),
  },
  type: {
    label: "Type", input: "choice", ops: ["is"],
    choices: [{ value: "books", label: "Book" }, { value: "comic", label: "Comic" }],
  },
  shelf: {
    label: "Shelf", input: "choice", ops: ["is", "isNot"],
    choices: [
      { value: "library", label: "Library" }, { value: "read-later", label: "Read Later" }, { value: "reading", label: "Reading" },
      { value: "finished", label: "Finished" }, { value: "dropped", label: "Did Not Finish" },
    ],
  },
  rating: { label: "Rating", input: "stars", ops: ["atLeast", "atMost", "isSet", "isNotSet"] },
  progress: { label: "Progress", input: "percent", ops: ["atLeast", "atMost"] },
  added: { label: "Date added", input: "days", ops: ["inLast", "notInLast"] },
  finished: { label: "Date finished", input: "days", ops: ["inLast", "notInLast", "isSet", "isNotSet"] },
};

export const RULE_FIELD_ORDER: readonly RuleField[] = [
  "genre", "author", "title", "series", "shelf", "rating", "progress", "added", "finished", "format", "type",
];

const OP_LABEL: Readonly<Record<RuleOp, string>> = {
  is: "is", isNot: "is not", contains: "contains", atLeast: "is at least", atMost: "is at most",
  inLast: "in the last", notInLast: "not in the last", isSet: "is set", isNotSet: "is not set",
};
export const ruleOpLabel = (op: RuleOp): string => OP_LABEL[op];
export const ruleNeedsValue = (op: RuleOp): boolean => op !== "isSet" && op !== "isNotSet";

export const MAX_RULES = 12;

/** The rule with its value cleaned up, or null when it is incomplete or unknown. */
export function normalizeRule(raw: unknown): CollectionRule | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<CollectionRule>;
  if (typeof r.field !== "string" || !Object.prototype.hasOwnProperty.call(RULE_FIELDS, r.field)) return null;
  const field = r.field as RuleField;
  const spec = RULE_FIELDS[field];
  const op = r.op as RuleOp;
  if (!spec.ops.includes(op)) return null;
  if (!ruleNeedsValue(op)) return { field, op };

  if (spec.input === "text" || spec.input === "genre") {
    const value = typeof r.value === "string" ? r.value.trim().slice(0, 160) : "";
    return value ? { field, op, value } : null;
  }
  if (spec.input === "choice") {
    return spec.choices!.some((c) => c.value === r.value) ? { field, op, value: r.value } : null;
  }
  if (typeof r.value !== "number" || !Number.isFinite(r.value)) return null;
  if (spec.input === "stars") {
    const value = normalizeRating(r.value);
    return value === null ? null : { field, op, value };
  }
  if (spec.input === "percent") return { field, op, value: Math.min(100, Math.max(0, Math.round(r.value))) };
  const days = Math.round(r.value);
  return days >= 1 ? { field, op, value: Math.min(days, 36500) } : null;
}

export function normalizeRules(raw: unknown): CollectionRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeRule).filter((r): r is CollectionRule => r !== null).slice(0, MAX_RULES);
}

/** Everything a rule can ask about one book. */
export interface BookFacts {
  filePath: string;
  title: string;
  author: string;
  format: string;
  section: string;
  shelf: Shelf;
  genres: readonly string[];
  series?: string;
  rating?: number;
  /** 0–100. */
  progress: number;
  addedAt: number | null;
  finishedAt?: number;
}

const DAY = 86_400_000;
const fold = (s: string) => s.trim().toLowerCase();

export function matchesRule(book: BookFacts, rule: CollectionRule, now: number): boolean {
  const { field, op, value } = rule;
  switch (field) {
    case "genre": {
      if (op === "isSet") return book.genres.length > 0;
      if (op === "isNotSet") return book.genres.length === 0;
      const has = book.genres.some((g) => fold(g) === fold(String(value)));
      return op === "is" ? has : !has;
    }
    case "author":
    case "title":
    case "series": {
      const text = fold(book[field] ?? "");
      if (op === "isSet") return text !== "";
      if (op === "isNotSet") return text === "";
      const want = fold(String(value));
      if (op === "contains") return text.includes(want);
      return op === "is" ? text === want : text !== want;
    }
    case "format":
    case "type":
    case "shelf": {
      const actual = field === "type" ? book.section : book[field];
      const same = fold(actual) === fold(String(value));
      return op === "is" ? same : !same;
    }
    case "rating":
      if (op === "isSet") return book.rating !== undefined;
      // An unrated book is not a low-rated one.
      if (book.rating === undefined) return op === "isNotSet";
      if (op === "isNotSet") return false;
      return op === "atLeast" ? book.rating >= Number(value) : book.rating <= Number(value);
    case "progress":
      return op === "atLeast" ? book.progress >= Number(value) : book.progress <= Number(value);
    case "added":
    case "finished": {
      const at = (field === "added" ? book.addedAt : book.finishedAt) ?? null;
      if (op === "isSet") return at !== null;
      if (at === null) return op === "isNotSet";
      if (op === "isNotSet") return false;
      const recent = at >= now - Number(value) * DAY;
      return op === "inLast" ? recent : !recent;
    }
  }
}

/** A smart collection without rules is empty, never the whole library. */
export function matchesCollection(book: BookFacts, match: RuleMatch, rules: readonly CollectionRule[], now: number): boolean {
  if (rules.length === 0) return false;
  return match === "any" ? rules.some((r) => matchesRule(book, r, now)) : rules.every((r) => matchesRule(book, r, now));
}

/** File paths in a collection: added order for manual ones, `books` order for smart ones. */
export function collectionPaths(
  c: Pick<Collection, "kind" | "match" | "rules" | "filePaths">,
  books: readonly BookFacts[],
  now: number,
): string[] {
  if (c.kind === "smart") return books.filter((b) => matchesCollection(b, c.match, c.rules, now)).map((b) => b.filePath);
  const known = new Set(books.map((b) => b.filePath));
  return c.filePaths.filter((fp) => known.has(fp));
}
