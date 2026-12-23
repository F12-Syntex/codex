/** "Find in book" contracts (find stream). PURE: no runtime. */

import type { ChapterId, ParaId } from "../pipeline/types";
import type { FindOptions, Snippet } from "./matcher";

export interface FindRequest extends Partial<FindOptions> {
  query: string;
  /** Last paragraph on the open page; it and what precedes it in its chapter count as seen. */
  here?: { chapterIndex: number; paraIndex: number };
  /** Also return matches past the reading position (the reader asked to see them). */
  includeAhead?: boolean;
  /** Only this chapter, without the cap on returned matches. */
  chapterIndex?: number;
}

export interface FindHit extends Snippet {
  paraId: ParaId;
  paraIndex: number;
  /** Which match inside the paragraph (0-based). */
  nth: number;
  /** Past the reading position (only with `includeAhead`). */
  ahead: boolean;
}

export interface FindGroup {
  chapterIndex: number;
  chapterId: ChapterId;
  /** Matches in this chapter the reader may see now. */
  count: number;
  /** The first of them; empty once the response is full (ask again with `chapterIndex`). */
  hits: FindHit[];
}

export interface FindResult {
  groups: FindGroup[];
  /** Sum of `groups[].count`. */
  total: number;
  /** Matches past the reading position that were left out. Only the number crosses the bridge. */
  aheadCount: number;
  /** A newer search from the same window replaced this one; the rest is empty. */
  cancelled?: boolean;
}
