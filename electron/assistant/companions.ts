/**
 * Reading companions in main: the tasks, their stores and their RPC channels. `AssistantService`
 * owns one and only forwards the dependencies.
 */

import type { AreaContext } from "../ipc/context";
import type { SqlDb } from "../db/sql";
import type { KnowledgeService } from "../knowledge/service";
import type { DigestSources, SeriesPlan, SeriesPosition } from "../shared/assistant/types";
import type { BookContentReader, TaskDefinition } from "./contracts";
import type { VocabStore } from "./vocab";
import { QuizStore } from "./quiz";
import { listHighlights, readableHighlights } from "./highlights";
import { readFrontier } from "./reading-scope";
import { findSeries, planSeries, type LibraryBook, type SeriesFacts } from "./series";
import { createQuizTask } from "../ai/tasks/quiz";
import { createSimplifyTask } from "../ai/tasks/simplify";
import { createTimelineTask } from "../ai/tasks/timeline";
import { createDigestTask } from "../ai/tasks/digest";
import { createSeriesCatchupTask } from "../ai/tasks/series-catchup";
import { createDrillTask } from "../ai/tasks/drill";

/** Getters, because the knowledge and library areas register around this one. */
export interface CompanionDeps {
  knowledge?: () => KnowledgeService | null;
  library?: () => { items(): LibraryBook[]; store: SeriesFacts } | null;
}

export class Companions {
  readonly quiz: QuizStore;

  constructor(
    private readonly db: SqlDb,
    private readonly vocab: VocabStore,
    now: () => number,
    private readonly deps: () => CompanionDeps & { books?: BookContentReader | null },
  ) {
    this.quiz = new QuizStore(db, now);
  }

  private knowledge = (): KnowledgeService | null => this.deps().knowledge?.() ?? null;

  private books(): BookContentReader {
    const b = this.deps().books;
    if (!b) throw new Error("Book content is not available yet");
    return b;
  }

  findSeries = (filePath: string): SeriesPosition | null => {
    const lib = this.deps().library?.();
    return lib ? findSeries(filePath, lib.items(), lib.store) : null;
  };

  async planSeries(filePath: string): Promise<SeriesPlan | null> {
    const pos = this.findSeries(filePath);
    return pos ? planSeries(this.db, this.books(), pos) : null;
  }

  async digestSources(filePath: string): Promise<DigestSources> {
    const raw = listHighlights(this.db, filePath);
    if (raw.length === 0) return { total: 0, readable: 0 };
    const book = await this.books().getBook(filePath);
    return { total: raw.length, readable: readableHighlights(filePath, raw, book, readFrontier(this.knowledge(), filePath)).length };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- as AssistantService.taskDefinitions
  taskDefinitions(): TaskDefinition<any, any>[] {
    const frontier = this.knowledge;
    return [
      createQuizTask({ frontier }),
      createSimplifyTask({ frontier }),
      createTimelineTask({ knowledge: this.knowledge }),
      createDigestTask({ db: this.db, frontier }),
      createSeriesCatchupTask({ find: this.findSeries, knowledge: this.knowledge }),
      createDrillTask({ word: (id) => this.vocab.get(id) }),
    ];
  }

  register(ctx: AreaContext): void {
    const file = (v: unknown): string => {
      if (typeof v !== "string" || !v) throw new Error("assistant: filePath required");
      return v;
    };
    ctx.handle("assistant:quiz:overview", (_m, fp) => this.quiz.overview(file(fp)));
    ctx.handle("assistant:quiz:due", (_m, fp) => this.quiz.due(file(fp)));
    ctx.handle("assistant:quiz:save", (_m, cards) => {
      if (!Array.isArray(cards) || cards.length === 0) throw new Error("quiz: nothing to save");
      this.quiz.save(cards);
      return this.quiz.overview(cards[0].question.ref.filePath);
    });
    ctx.handle("assistant:quiz:result", (_m, r) => {
      this.quiz.recordResult({ ...r, filePath: file(r?.filePath) });
      return this.quiz.overview(r.filePath);
    });
    ctx.handle("assistant:quiz:review", (_m, cardId, correct) => this.quiz.review(cardId, correct === true));
    ctx.handle("assistant:digest:sources", (_m, fp) => this.digestSources(file(fp)));
    ctx.handle("assistant:series:find", (_m, fp) => this.findSeries(file(fp)));
    ctx.handle("assistant:series:plan", (_m, fp) => this.planSeries(file(fp)));
  }
}
