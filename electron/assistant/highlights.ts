/**
 * One view over everything the reader marked in a book, for the highlights digest: saved quotes
 * (legacy `quotes` rows + their `para_anchors`) and `annotations` (comments and highlights).
 * Reads with `SELECT *` and ignores columns it doesn't know, so new annotation columns or kinds
 * (coloured highlights) need no change here.
 */

import type { SqlDb } from "../db/sql";
import type { Frontier } from "../shared/knowledge/types";
import type { DigestSource, HighlightKind } from "../shared/assistant/types";
import type { BookContentV2, SourceChapter, SourcePara } from "../shared/pipeline/types";
import { visibleParaCount } from "../shared/assistant/frontier";
import { clip } from "./text";
import { refOf, squash } from "./reading-scope";

export interface RawHighlight {
  kind: HighlightKind;
  /** The marked words (for a comment: the paragraph it is attached to). */
  text: string;
  /** What the reader wrote about it. */
  note: string;
  chapterId?: string;
  paraId?: string;
  /** Legacy position, for quotes saved before paragraph anchors. */
  chapterIndex?: number;
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function rows(db: SqlDb, sql: string, filePath: string): Row[] {
  try {
    return db.all<Row>(sql, [filePath]);
  } catch {
    return []; // table not there (fresh or test database)
  }
}

export function listHighlights(db: SqlDb, filePath: string): RawHighlight[] {
  const out: RawHighlight[] = [];
  const anchors = new Map(
    rows(db, "SELECT * FROM para_anchors WHERE kind = 'quote' AND file_path = ?", filePath).map((r) => [String(r.ref_id), r]),
  );
  for (const r of rows(db, "SELECT * FROM quotes WHERE filePath = ? ORDER BY id", filePath)) {
    const text = s(r.text);
    if (!text) continue;
    const a = anchors.get(String(r.id));
    out.push({
      kind: "quote", text, note: s(r.note),
      ...(a ? { chapterId: s(a.chapter_id), paraId: s(a.para_id) } : {}),
      ...(Number.isInteger(r.chapterIndex) ? { chapterIndex: Number(r.chapterIndex) } : {}),
    });
  }
  for (const r of rows(db, "SELECT * FROM annotations WHERE file_path = ? ORDER BY id", filePath)) {
    const comment = r.kind === "comment";
    const text = s(r.quote);
    const note = s(r.text) || s(r.note);
    if (!text && !note) continue;
    out.push({ kind: comment ? "comment" : "highlight", text, note, chapterId: s(r.chapter_id), paraId: s(r.para_id) });
  }
  return out;
}

/** Match on letters only: a saved quote may differ from the source in quotes and spacing. */
const loose = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function locate(ch: SourceChapter, text: string): SourcePara | undefined {
  const t = loose(text).slice(0, 80);
  return t ? ch.paras.find((p) => loose(p.text).includes(t)) : undefined;
}

/**
 * Place each highlight on its paragraph and drop those past the frontier. A highlight that can't be
 * placed on a read paragraph is left out too: without a place there is no way to know it is safe.
 */
export function readableHighlights(filePath: string, raw: RawHighlight[], book: BookContentV2, f: Frontier): DigestSource[] {
  const byId = new Map(book.chapters.map((c) => [c.id, c]));
  const placed: { h: RawHighlight; ch: SourceChapter; p: SourcePara }[] = [];
  const seen = new Set<string>();
  for (const h of raw) {
    const ch = (h.chapterId ? byId.get(h.chapterId) : undefined) ?? (h.chapterIndex !== undefined ? book.chapters[h.chapterIndex] : undefined);
    if (!ch) continue;
    const p = (h.paraId ? ch.paras.find((x) => x.id === h.paraId) : undefined) ?? locate(ch, h.text);
    if (!p || p.index >= visibleParaCount(f, ch)) continue;
    // The same line saved as a quote and as a highlight counts once.
    const key = `${p.id}|${loose(h.text)}|${loose(h.note)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    placed.push({ h, ch, p });
  }
  placed.sort((a, b) => a.ch.index - b.ch.index || a.p.index - b.p.index);
  return placed.map(({ h, ch, p }, i) => ({
    n: i + 1,
    kind: h.kind,
    text: clip(squash(h.text || p.text), 600),
    ...(h.note ? { note: clip(squash(h.note), 600) } : {}),
    chapterIndex: ch.index,
    ref: refOf(filePath, ch, p),
  }));
}
