import type { SqlDb } from "../db/sql";
import type { ChapterHeat } from "../shared/heat/types";
import type { SourceChapter } from "../shared/pipeline/types";

export interface HeatRow extends ChapterHeat {
  title: string;
}

type ChapterRef = Pick<SourceChapter, "id" | "index" | "title">;

const COLUMNS = "chapter_id AS chapterId, chapter_index AS chapterIndex, title, ai_score AS ai, reason, reader_score AS reader";

export class HeatStore {
  constructor(private readonly db: SqlDb, private readonly now: () => number = Date.now) {}

  list(filePath: string): HeatRow[] {
    return this.db.all<HeatRow>(`SELECT ${COLUMNS} FROM chapter_heat WHERE file_path = ? ORDER BY chapter_index`, [filePath]);
  }

  scored(filePath: string): Set<number> {
    return new Set(this.list(filePath).filter((r) => r.ai !== null).map((r) => r.chapterIndex));
  }

  putScore(filePath: string, ch: ChapterRef, score: number, reason: string): void {
    this.db.run(
      `INSERT INTO chapter_heat (file_path, chapter_id, chapter_index, title, ai_score, reason, scored_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (file_path, chapter_id) DO UPDATE SET chapter_index = excluded.chapter_index, title = excluded.title,
         ai_score = excluded.ai_score, reason = excluded.reason, scored_at = excluded.scored_at`,
      [filePath, ch.id, ch.index, ch.title, score, reason, this.now()],
    );
  }

  setReader(filePath: string, ch: ChapterRef, score: number | null): void {
    this.db.run(
      `INSERT INTO chapter_heat (file_path, chapter_id, chapter_index, title, reader_score, reader_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (file_path, chapter_id) DO UPDATE SET reader_score = excluded.reader_score, reader_at = excluded.reader_at`,
      [filePath, ch.id, ch.index, ch.title, score, this.now()],
    );
    this.dropEmpty(filePath, ch.id);
  }

  /** Codex's score for a chapter whose text changed. The reader's own stays. */
  forgetScore(filePath: string, chapterId: string): void {
    this.db.run("UPDATE chapter_heat SET ai_score = NULL, reason = '', scored_at = NULL WHERE file_path = ? AND chapter_id = ?", [filePath, chapterId]);
    this.dropEmpty(filePath, chapterId);
  }

  private dropEmpty(filePath: string, chapterId: string): void {
    this.db.run("DELETE FROM chapter_heat WHERE file_path = ? AND chapter_id = ? AND ai_score IS NULL AND reader_score IS NULL", [filePath, chapterId]);
  }

  /** The reader's scores, latest first: in this book, or in every other one. */
  corrections(filePath: string, where: "here" | "elsewhere", limit: number): HeatRow[] {
    return this.db.all<HeatRow>(
      `SELECT ${COLUMNS} FROM chapter_heat WHERE file_path ${where === "here" ? "=" : "!="} ? AND reader_score IS NOT NULL
       ORDER BY reader_at DESC, chapter_index DESC LIMIT ?`,
      [filePath, limit],
    );
  }

  learned(filePath: string): string {
    return this.db.get<{ learned: string }>("SELECT learned FROM book_heat WHERE file_path = ?", [filePath])?.learned ?? "";
  }

  setLearned(filePath: string, learned: string): void {
    this.db.run(
      `INSERT INTO book_heat (file_path, learned, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (file_path) DO UPDATE SET learned = excluded.learned, updated_at = excluded.updated_at`,
      [filePath, learned, this.now()],
    );
  }
}
