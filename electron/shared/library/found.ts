/**
 * What "AI find" may change in a book, and what it should tick by itself. PURE.
 *
 * Empty details are filled in. Something that is already there stays unless the reader ticks it,
 * except for text that plainly came from a download site ("Read … Online For Free").
 */

import { seriesKey } from "./series";
import type { BookLookupResult, BookWebInfo, ItemSeries, LibraryTag, LibraryTagKind, WebRating } from "./types";

export type FoundField = "title" | "author" | "description" | "series" | "cover";

export interface FoundChange {
  field: FoundField;
  /** What the book has now; missing when it has nothing. */
  from?: string;
  to: string;
  /** Ticked to begin with. */
  on: boolean;
}

export interface FoundTag {
  tag: string;
  kind: LibraryTagKind;
}

export interface BookHas {
  title: string;
  author?: string;
  description?: string;
  cover: boolean;
  series?: ItemSeries | null;
  tags: readonly LibraryTag[];
}

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Text a download site left in the file, not something a person typed. */
export function looksLikeSiteText(text: string, title = ""): boolean {
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|co)\b/i.test(text)) return true;
  if (/\bread\b.*\bonline\b|\bonline\b.*\bfree\b|\bfree\b.*\b(download|epub|pdf)\b/i.test(text)) return true;
  const t = letters(title);
  return t.length > 3 && letters(text) !== t && letters(text).startsWith(`${t} `) && /\bnovel\b/i.test(text);
}

export const seriesLabel = (s: { name: string; number: number | null }) => (s.number != null ? `${s.name}, volume ${s.number}` : s.name);

export function foundChanges(found: BookLookupResult, has: BookHas): FoundChange[] {
  const out: FoundChange[] = [];
  const add = (field: FoundField, from: string | undefined, to: string | undefined, replace = false) => {
    const now = from?.trim() || undefined;
    if (!to || (now && same(now, to))) return;
    out.push({ field, ...(now ? { from: now } : {}), to, on: !now || replace });
  };
  add("title", has.title, found.title, looksLikeSiteText(has.title));
  const author = has.author && !/^unknown$/i.test(has.author.trim()) ? has.author : undefined;
  add("author", author, found.author, !!author && looksLikeSiteText(author, has.title));
  add("description", has.description, found.description);
  const mine = has.series?.status === "accepted" ? has.series : null;
  if (found.series && !(mine && seriesKey(mine.name) === seriesKey(found.series.name) && (mine.number === found.series.number || found.series.number === null))) {
    add("series", mine ? seriesLabel(mine) : undefined, seriesLabel(found.series));
  }
  if (found.coverUrl) out.push({ field: "cover", ...(has.cover ? { from: "yours" } : {}), to: found.coverUrl, on: !has.cover });
  return out;
}

/** Tags the book doesn't have. Ones the reader removed before are left out. */
export function foundTags(found: BookLookupResult, has: Pick<BookHas, "tags">): FoundTag[] {
  const known = new Set(has.tags.filter((t) => t.status !== "suggested").map((t) => `${t.kind}:${t.tag.toLowerCase()}`));
  const all: FoundTag[] = [
    ...(found.genres ?? []).map((tag) => ({ tag, kind: "genre" as const })),
    ...(found.themes ?? []).map((tag) => ({ tag, kind: "trope" as const })),
    ...(found.warnings ?? []).map((tag) => ({ tag, kind: "warning" as const })),
  ];
  return all.filter((t) => !known.has(`${t.kind}:${t.tag.toLowerCase()}`));
}

/** What to keep about the book as the web has it, or null when nothing was found. */
export function webInfoOf(found: BookLookupResult, now: number): BookWebInfo | null {
  const { rating, status, year, language, alternativeNames, sources } = found;
  if (!rating && !status && !year && !language && !alternativeNames?.length) return null;
  return {
    foundAt: now,
    ...(rating ? { rating } : {}), ...(status ? { status } : {}), ...(year ? { year } : {}), ...(language ? { language } : {}),
    ...(alternativeNames?.length ? { alternativeNames } : {}), ...(sources?.length ? { sources } : {}),
  };
}

export const nothingFound = (r: BookLookupResult) =>
  !r.author && !r.description && !r.genres?.length && !r.themes?.length && !r.rating && !r.series && !r.status && !r.coverUrl;

/** "4.6 out of 5 on Goodreads, 12,800 ratings" */
export function ratingLabel(r: WebRating): string {
  return `${r.value} out of ${r.outOf}${r.source ? ` on ${r.source}` : ""}${r.votes ? `, ${r.votes.toLocaleString("en-US")} ${r.votes === 1 ? "rating" : "ratings"}` : ""}`;
}
