/**
 * A book without its text: names, ids, sizes. The reader opens with this and one chapter, and chapter
 * lists need nothing else, so a whole novel is never copied into a window.
 */

import type { BookContentV2, BookOutline, SourceChapter } from "../shared/pipeline/types";
import { gameProfile } from "../shared/pipeline/game";
import { countWords } from "../shared/reading-pace";

/** Counting gives way to other work this often. */
const SLICE_MS = 8;

const chapterOutline = (c: SourceChapter): BookOutline["chapters"][number] => {
  let words = 0;
  let chars = 0;
  for (const p of c.paras) {
    words += countWords(p.text);
    chars += p.text.length;
  }
  return { id: c.id, index: c.index, title: c.title, sourceHash: c.sourceHash, paraId: c.paras[0]?.id ?? "", words, chars };
};

export async function buildOutline(book: BookContentV2): Promise<BookOutline> {
  const { chapters, ...rest } = book;
  const out: BookOutline["chapters"] = [];
  let since = performance.now();
  for (const c of chapters) {
    out.push(chapterOutline(c));
    if (performance.now() - since < SLICE_MS) continue;
    await new Promise((r) => setImmediate(r));
    since = performance.now();
  }
  return { ...rest, toc: rest.toc ?? [], usesGame: !book.isImageBook && gameProfile(chapters).active, chapters: out };
}
