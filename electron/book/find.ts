/**
 * "Find in book": literal search over the whole book in main (find stream). Separate from the
 * assistant's frontier-clamped full-text search (`knowledge/search.ts`), which it doesn't touch.
 *
 * - Scans the cached `BookContentV2` (word replacements applied, as on the page) in short time slices,
 *   so other windows' IPC never waits on a 2,000-chapter book.
 * - A newer search from the same window stops the running one.
 * - Matches past the reading position are only counted, unless the request asks for them: neither
 *   their text nor their chapter reaches the window.
 */

import type { BookContentV2, Lexicon, SourceChapter } from "../shared/pipeline/types";
import type { Frontier } from "../shared/knowledge/types";
import type { FindGroup, FindHit, FindRequest, FindResult } from "../shared/find/types";
import { compileFind, snippetOf } from "../shared/find/matcher";
import { visibleParaCount } from "../shared/assistant/frontier";
import { applyLexiconText } from "../shared/pipeline/lexicon";

/** Matches returned with their text; chapters past it only carry a count. */
export const MAX_HITS = 400;
/** Longest stretch of main-thread work before yielding. */
const SLICE_MS = 8;

/** The reader's synthetic contents page: its lines are chapter titles, not the book's text. */
const CONTENTS_TITLE = /^\s*(table\s+of\s+contents|contents|toc)\s*$/i;

export interface FindDeps {
  getBook(filePath: string): Promise<BookContentV2>;
  getLexicon(): Lexicon;
  getFrontier(filePath: string): Frontier;
  yield?: () => Promise<void>;
  now?: () => number;
}

const EMPTY: FindResult = { groups: [], total: 0, aheadCount: 0 };

export class BookFinder {
  private readonly latest = new Map<number, number>();
  /** Displayed text per chapter while word replacements are on. */
  private replaced: { version: string; texts: WeakMap<SourceChapter, string[]> } | null = null;

  constructor(private readonly deps: FindDeps) {}

  private textsOf(ch: SourceChapter, lex: Lexicon): (i: number) => string {
    if (lex.entries.length === 0) return (i) => ch.paras[i].text;
    if (this.replaced?.version !== lex.version) this.replaced = { version: lex.version, texts: new WeakMap() };
    let texts = this.replaced.texts.get(ch);
    if (!texts) this.replaced.texts.set(ch, (texts = ch.paras.map((p) => applyLexiconText(p.text, lex, "display"))));
    return (i) => texts[i];
  }

  /** `owner` identifies the window: its searches replace each other. */
  async find(owner: number, filePath: string, req: FindRequest): Promise<FindResult> {
    const turn = (this.latest.get(owner) ?? 0) + 1;
    this.latest.set(owner, turn);
    const stale = () => this.latest.get(owner) !== turn;

    const matcher = compileFind(req.query, { matchCase: !!req.matchCase, wholeWord: !!req.wholeWord });
    if (!matcher) return EMPTY;
    const book = await this.deps.getBook(filePath);
    if (stale()) return { ...EMPTY, cancelled: true };
    if (book.isImageBook) return EMPTY;

    const lex = this.deps.getLexicon();
    const frontier = this.deps.getFrontier(filePath);
    const pause = this.deps.yield ?? (() => new Promise<void>((r) => setImmediate(r)));
    const now = this.deps.now ?? (() => performance.now());
    const one = req.chapterIndex;
    const groups: FindGroup[] = [];
    let total = 0;
    let aheadCount = 0;
    let room = one === undefined ? MAX_HITS : Infinity;
    let sliceStart = now();

    for (const ch of book.chapters) {
      if (one !== undefined && ch.index !== one) continue;
      if (now() - sliceStart > SLICE_MS) {
        await pause();
        if (stale()) return { ...EMPTY, cancelled: true };
        sliceStart = now();
      }
      if (CONTENTS_TITLE.test(ch.title)) continue;
      const textAt = this.textsOf(ch, lex);
      let seen = visibleParaCount(frontier, ch);
      if (req.here?.chapterIndex === ch.index) seen = Math.max(seen, req.here.paraIndex + 1);
      let count = 0;
      const hits: FindHit[] = [];
      for (let i = 0; i < ch.paras.length; i++) {
        const text = textAt(i);
        if (!text) continue;
        const ahead = i >= seen;
        for (let r = matcher.next(text), nth = 0; r; r = matcher.next(text, r.end), nth++) {
          if (ahead && !req.includeAhead) { aheadCount++; continue; }
          count++;
          if (room <= 0) continue;
          room--;
          hits.push({ paraId: ch.paras[i].id, paraIndex: i, nth, ahead, ...snippetOf(text, r) });
        }
      }
      if (count === 0) continue;
      total += count;
      // A chapter cut short by the cap is fetched whole when opened, so a list is never partial.
      groups.push({ chapterIndex: ch.index, chapterId: ch.id, count, hits: hits.length === count ? hits : [] });
    }
    return { groups, total, aheadCount };
  }
}
