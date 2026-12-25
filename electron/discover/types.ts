/** What Discover knows about a novel on another site. */

export interface NovelSearchResult { title: string; url: string; slug: string; thumbnail: string; author: string }
export interface SearchPage { results: NovelSearchResult[]; page: number; totalPages: number }
export interface ChapterLink { title: string; url: string }

export interface NovelInfo {
  url: string;
  title: string;
  author: string;
  genres: string[];
  status: string;
  /** In words, such as "8.6 out of 10"; "" when the site has none. */
  rating: string;
  description: string;
  thumbnail: string;
  totalChapters: number;
  chapters: ChapterLink[];
}

export interface DownloadProgressEvent {
  id: number;
  current: number;
  total: number;
  chapterTitle: string;
  eta: number | null;
  status: string;
}

/**
 * - `gone`: the page isn't there. `empty`: it is, with no text in it.
 * - `busy`: no answer, or told to slow down; worth trying again later.
 * - `blocked`: the site checks for bots. Codex stops there and never tries to get past it.
 * - `changed`: the page no longer looks the way the parser expects.
 */
export type SiteErrorKind = "gone" | "empty" | "busy" | "blocked" | "changed";

/** Its message is written for the reader. */
export class SiteError extends Error {
  constructor(readonly kind: SiteErrorKind, message: string) {
    super(message);
  }
}
