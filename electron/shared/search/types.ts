/**
 * Search across the text of every book in the library ("Search inside books").
 *
 * PURE: no `electron`, Node or DOM imports. Shared by main (`electron/search/*`) and the renderer
 * (`src/lib/search/bridge.ts`).
 */

import type { ChapterId, ParaId } from "../pipeline/types";

/** A piece of a snippet; `hit` pieces are the matched words. */
export interface SnippetPart {
  text: string;
  hit?: true;
}

export interface TextHit {
  chapterIndex: number;
  chapterId: ChapterId;
  /** As written in the book; may be empty. */
  chapterTitle: string;
  paraId: ParaId;
  snippet: SnippetPart[];
  /** Past what the reader has read. Only ever true when `includeUnread` was asked for. */
  unread: boolean;
}

export interface TextSearchBook {
  filePath: string;
  title: string;
  author: string;
  /** Matching paragraphs in this book (within the parts searched), not just the ones in `hits`. */
  count: number;
  hits: TextHit[];
}

export interface TextSearchRequest {
  query: string;
  /** Also search past the reading frontier. Default false: results never reveal unread text. */
  includeUnread?: boolean;
}

export interface TextSearchResult {
  books: TextSearchBook[];
  /** Matching paragraphs over all books, including books left out of `books`. */
  total: number;
  /** Books with at least one match. */
  matchedBooks: number;
  /** No paragraph had every word, so these have only some of them. */
  partial: boolean;
  /** Indexed books that had any text to search under the current spoiler limit. */
  searchedBooks: number;
}

export interface TextIndexStatus {
  /** Library books that can hold text. */
  total: number;
  /** Of those, ready to search. */
  indexed: number;
  /** Could not be read, or hold only images. */
  skipped: number;
  running: boolean;
}

export interface SearchRpcMap {
  /** Null when a newer search replaced this one before it ran. */
  "library:text:search": (req: TextSearchRequest) => TextSearchResult | null;
  /** Every match in one book, in reading order (bounded). Pass the result's `partial` back. */
  "library:text:book": (filePath: string, req: TextSearchRequest & { partial?: boolean }) => TextHit[];
  /** Also picks up books added or removed since the last look. */
  "library:text:status": () => TextIndexStatus;
  /** Opens the book at a result, without counting anything before it as read. */
  "library:text:open": (filePath: string, ref: { chapterId: ChapterId; paraId: ParaId }) => void;
}
