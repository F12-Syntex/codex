/**
 * Looking again for missing chapters writes the same file anew. The reader's place, highlights, wiki
 * and heat point at chapters by id or by number, so the new file must number them as the old one did.
 */

import fs from "fs";
import { readZipEntrySync, readZipIndex } from "../book/zip-reader";
import type { SqlDb } from "../db/sql";
import { HeatStore } from "../heat/store";
import { clearChapterKnowledge } from "../knowledge/ingest";
import { chapterIdOf } from "../shared/pipeline/ids";
import { chapterFile, NO_TEXT } from "./epub";

export interface OldBook {
  cover: Buffer | null;
  /** The cover is the book's first page, so every chapter is numbered one higher. */
  coverPage: boolean;
  /** Chapters it had no text for, counted from 1. */
  missing: number[];
}

/** Null when there is no such book, or it can't be read. */
export function readOldBook(file: string | null): OldBook | null {
  if (!file || !fs.existsSync(file)) return null;
  try {
    const entries = readZipIndex(file);
    const cover = entries.find((e) => /^OEBPS\/cover\.(jpg|png|webp|gif)$/.test(e.name));
    const missing: number[] = [];
    for (const e of entries) {
      const n = Number(/^OEBPS\/ch(\d+)\.xhtml$/.exec(e.name)?.[1]);
      // A chapter without text is a short page: the long ones needn't be read.
      if (n && e.size < 1500 && readZipEntrySync(file, e).toString("utf8").includes(NO_TEXT)) missing.push(n);
    }
    return { cover: cover ? readZipEntrySync(file, cover) : null, coverPage: entries.some((e) => e.name === "OEBPS/cover.xhtml"), missing };
  } catch (err) {
    console.error(`[discover] could not read "${file}"`, err);
    return null;
  }
}

/** These chapters have text now: what Codex worked out from the empty ones is no longer true. The reader's own scores stay. */
export function forgetEmptyChapters(db: SqlDb, file: string, chapters: readonly number[]): void {
  const heat = new HeatStore(db);
  for (const n of chapters) {
    const id = chapterIdOf(chapterFile(n), 0);
    const run = db.get<{ chapter_index: number }>("SELECT chapter_index FROM knowledge_runs WHERE file_path = ? AND chapter_id = ?", [file, id]);
    if (run) clearChapterKnowledge(db, file, run.chapter_index);
    heat.forgetScore(file, id);
  }
}
