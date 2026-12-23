/**
 * Chapter check-in store: missed questions kept for later (`quiz_cards`, scheduled with the same
 * SM-2 as the word deck) and the latest score per chapter (`quiz_results`).
 */

import type { SqlDb } from "../db/sql";
import type { NewQuizCard, QuizCard, QuizOverview, QuizQuestion, QuizResultInput } from "../shared/assistant/types";
import { newSrsState, reviewSrs } from "../shared/srs";

interface CardRow {
  id: number; file_path: string; chapter_id: string; para_id: string; chapter_index: number; question_id: string;
  question: string; options: string; answer: number; explanation: string; snippet: string; created_at: number;
  due_at: number; interval_days: number; ease: number; reps: number; lapses: number;
}

function parseOptions(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function toCard(r: CardRow): QuizCard {
  return {
    cardId: Number(r.id),
    id: r.question_id,
    chapterIndex: Number(r.chapter_index),
    question: r.question,
    options: parseOptions(r.options),
    answer: Number(r.answer),
    explanation: r.explanation,
    snippet: r.snippet,
    ref: { filePath: r.file_path, chapterId: r.chapter_id, paraId: r.para_id },
    srs: { intervalDays: Number(r.interval_days), ease: Number(r.ease), reps: Number(r.reps), lapses: Number(r.lapses), dueAt: Number(r.due_at) },
  };
}

function validQuestion(q: QuizQuestion): boolean {
  return !!q && !!q.id && !!q.question && !!q.ref?.filePath && !!q.ref.chapterId && !!q.ref.paraId
    && Array.isArray(q.options) && q.options.length >= 2 && q.options.every((o) => typeof o === "string")
    && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length;
}

export class QuizStore {
  constructor(private readonly db: SqlDb, private readonly now: () => number = () => Date.now()) {}

  get(cardId: number): QuizCard | null {
    const r = this.db.get<CardRow>("SELECT * FROM quiz_cards WHERE id = ?", [cardId]);
    return r ? toCard(r) : null;
  }

  due(filePath: string): QuizCard[] {
    return this.db
      .all<CardRow>("SELECT * FROM quiz_cards WHERE file_path = ? AND due_at <= ? ORDER BY due_at, id LIMIT 50", [filePath, this.now()])
      .map(toCard);
  }

  /** A missed question is a failed first review: due tomorrow. Missed again → the same card lapses. */
  save(cards: NewQuizCard[]): void {
    this.db.transaction(() => {
      const now = this.now();
      for (const { question: q, chapterIndex } of cards) {
        if (!validQuestion(q) || !Number.isInteger(chapterIndex)) throw new Error("quiz: incomplete question");
        const old = this.db.get<CardRow>("SELECT * FROM quiz_cards WHERE file_path = ? AND question_id = ?", [q.ref.filePath, q.id]);
        const s = reviewSrs(old ? toCard(old).srs : newSrsState(now), "again", now);
        if (old) {
          this.db.run("UPDATE quiz_cards SET due_at = ?, interval_days = ?, ease = ?, reps = ?, lapses = ? WHERE id = ?",
            [s.dueAt, s.intervalDays, s.ease, s.reps, s.lapses, old.id]);
          continue;
        }
        this.db.run(
          `INSERT INTO quiz_cards (file_path, chapter_id, para_id, chapter_index, question_id, question, options, answer, explanation,
             snippet, created_at, due_at, interval_days, ease, reps, lapses) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [q.ref.filePath, q.ref.chapterId, q.ref.paraId, chapterIndex, q.id, q.question, JSON.stringify(q.options), q.answer,
            q.explanation, q.snippet ?? "", now, s.dueAt, s.intervalDays, s.ease, s.reps, s.lapses],
        );
      }
    });
  }

  review(cardId: number, correct: boolean): QuizCard {
    return this.db.transaction(() => {
      const cur = this.get(cardId);
      if (!cur) throw new Error(`quiz: card ${cardId} not found`);
      const s = reviewSrs(cur.srs, correct ? "good" : "again", this.now());
      this.db.run("UPDATE quiz_cards SET due_at = ?, interval_days = ?, ease = ?, reps = ?, lapses = ? WHERE id = ?",
        [s.dueAt, s.intervalDays, s.ease, s.reps, s.lapses, cardId]);
      return { ...cur, srs: s };
    });
  }

  recordResult(r: QuizResultInput): void {
    const total = Math.max(1, Math.floor(r.total));
    const score = Math.min(total, Math.max(0, Math.floor(r.score)));
    this.db.run(
      `INSERT INTO quiz_results (file_path, chapter_id, chapter_index, score, total, taken_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (file_path, chapter_id) DO UPDATE SET chapter_index = excluded.chapter_index, score = excluded.score,
         total = excluded.total, taken_at = excluded.taken_at`,
      [r.filePath, r.chapterId, r.chapterIndex, score, total, this.now()],
    );
  }

  overview(filePath: string): QuizOverview {
    const c = this.db.get<{ saved: number; due: number; next: number | null }>(
      "SELECT COUNT(*) AS saved, COALESCE(SUM(CASE WHEN due_at <= ? THEN 1 ELSE 0 END), 0) AS due, MIN(due_at) AS next FROM quiz_cards WHERE file_path = ?",
      [this.now(), filePath],
    );
    const results: QuizOverview["results"] = {};
    for (const r of this.db.all<{ chapter_id: string; chapter_index: number; score: number; total: number; taken_at: number }>(
      "SELECT * FROM quiz_results WHERE file_path = ?", [filePath])) {
      results[r.chapter_id] = { chapterIndex: Number(r.chapter_index), score: Number(r.score), total: Number(r.total), takenAt: Number(r.taken_at) };
    }
    return { due: Number(c?.due ?? 0), saved: Number(c?.saved ?? 0), nextDueAt: c?.next == null ? null : Number(c.next), results };
  }
}
