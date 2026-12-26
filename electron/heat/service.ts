/**
 * When chapters get their heat score.
 *
 * - By itself: the chapter the reader just finished, once, in the background, when the book's
 *   "Chapter heat" is on. A gap of a few chapters behind it (offline, out of budget) is filled along.
 * - Chapters read before this existed are scored only when the reader asks (`catchUp`), in order,
 *   a few to a request. It stops at the first error, so an empty budget isn't knocked on 100 times.
 * - Never a chapter that wasn't finished.
 */

import type { BookAIPrefs, JobResult, JobSpec, JobTicket } from "../shared/ai/types";
import { Priority } from "../shared/ai/types";
import { clampHeat, type BookHeat, type HeatPlan, type HeatRun } from "../shared/heat/types";
import { isNonStoryTitle } from "../shared/chapter-titles";
import type { BookContentV2, SourceChapter } from "../shared/pipeline/types";
import { countWords } from "../shared/reading-pace";
import { CHAPTER_CHARS } from "./prompt";
import type { HeatStore } from "./store";
import { HEAT_BATCH, type HeatInput, type HeatOutput } from "./task";

/** Covers, dedications and divider pages. */
const MIN_WORDS = 120;
/** Unscored chapters right behind the finished one that are scored with it. */
const GAP = HEAT_BATCH - 1;
const BATCH_CHARS = 60_000;
/** A chapter that couldn't be scored isn't tried again on every page turn. */
const RETRY_MS = 10 * 60_000;
const PLAN_STEPS = [25, 100];
// For the estimate only.
const CHARS_PER_TOKEN = 4;
const PROMPT_TOKENS = 1600;
const ANSWER_TOKENS = 200;
const ANSWER_TOKENS_PER_CHAPTER = 60;

export interface HeatDeps {
  store: HeatStore;
  scheduler: { submit(spec: JobSpec<HeatInput>): JobTicket; result<O>(jobId: string): Promise<JobResult<O>>; cancel(sel: { group: string }): number };
  getBook(filePath: string): Promise<BookContentV2>;
  /** Last finished chapter, whatever the spoiler setting (-1 = none). */
  readTo(filePath: string): number;
  /** Last chapter whose score may be shown: earlier than `readTo` for someone reading again. */
  shownTo(filePath: string): number;
  prefs(filePath: string): Pick<BookAIPrefs, "heat">;
  /** False without a key: asking then would only raise an error banner. */
  ready(): boolean;
  /** USD per token of the model that scores. */
  pricing(): Promise<{ prompt: number; completion: number } | undefined>;
  changed(filePath: string): void;
  now?(): number;
}

const textChars = (c: SourceChapter) => Math.min(CHAPTER_CHARS, c.paras.reduce((n, p) => n + p.text.length, 0));

export function isStory(c: SourceChapter): boolean {
  if (isNonStoryTitle(c.title)) return false;
  let words = 0;
  for (const p of c.paras) if ((words += countWords(p.text)) >= MIN_WORDS) return true;
  return false;
}

export function batches(chapters: SourceChapter[]): SourceChapter[][] {
  const out: SourceChapter[][] = [];
  let size = 0;
  for (const c of chapters) {
    const last = out[out.length - 1];
    const chars = textChars(c);
    if (last && last.length < HEAT_BATCH && size + chars <= BATCH_CHARS) {
      last.push(c);
      size += chars;
    } else {
      out.push([c]);
      size = chars;
    }
  }
  return out;
}

export class HeatService {
  private readonly runs = new Map<string, HeatRun>();
  private readonly tried = new Map<string, number>();
  /** How far the scores last handed out reach. */
  private readonly served = new Map<string, number>();

  constructor(private readonly deps: HeatDeps) {}

  private now = () => this.deps.now?.() ?? Date.now();

  private visibleTo(filePath: string): number {
    return Math.min(this.deps.readTo(filePath), this.deps.shownTo(filePath));
  }

  /** The reader's place changed: which scores may be shown can change with it. */
  moved(filePath: string): void {
    const served = this.served.get(filePath);
    if (served !== undefined && served !== this.visibleTo(filePath)) this.deps.changed(filePath);
  }

  get(filePath: string): BookHeat {
    const readTo = this.visibleTo(filePath);
    this.served.set(filePath, readTo);
    const chapters = this.deps.store.list(filePath)
      .filter((r) => r.chapterIndex <= readTo)
      .map(({ chapterId, chapterIndex, ai, reason, reader }) => ({ chapterId, chapterIndex, ai, reason, reader }));
    return { chapters, readTo, run: this.runs.get(filePath) ?? null };
  }

  private async readChapter(filePath: string, chapterIndex: number): Promise<SourceChapter> {
    if (chapterIndex > this.deps.readTo(filePath)) throw new Error("heat: this chapter isn't read yet");
    const ch = (await this.deps.getBook(filePath)).chapters[chapterIndex];
    if (!ch) throw new Error("heat: no such chapter");
    return ch;
  }

  async set(filePath: string, chapterIndex: number, score: unknown): Promise<void> {
    const value = score === null ? null : clampHeat(score);
    if (score !== null && value === null) throw new Error("heat: score must be a number from 0 to 100");
    this.deps.store.setReader(filePath, await this.readChapter(filePath, chapterIndex), value);
    this.deps.changed(filePath);
  }

  private async request(filePath: string, chapters: number[], priority: Priority, group?: string): Promise<JobResult<HeatOutput>> {
    const { jobId } = this.deps.scheduler.submit({
      task: "chapter.heat", input: { filePath, chapters }, priority,
      scope: { filePath, chapterIndex: chapters[chapters.length - 1] },
      ...(group ? { group } : {}),
    });
    const r = await this.deps.scheduler.result<HeatOutput>(jobId);
    if (r.state === "done") this.deps.changed(filePath);
    return r;
  }

  async score(filePath: string, chapterIndex: number): Promise<{ ok: boolean; error?: string }> {
    const ch = await this.readChapter(filePath, chapterIndex);
    if (!isStory(ch)) return { ok: false, error: "There is too little text in this chapter to score." };
    const r = await this.request(filePath, [chapterIndex], Priority.Interactive);
    return r.state === "done" ? { ok: true } : { ok: false, error: r.error?.message ?? "Scoring was stopped." };
  }

  /** The reader reached the end of a chapter. Called again on every page report there. */
  async finished(filePath: string, chapterIndex: number): Promise<void> {
    const key = (i: number) => `${filePath}\n${i}`;
    const waiting = (i: number) => this.now() - (this.tried.get(key(i)) ?? -Infinity) < RETRY_MS;
    if (waiting(chapterIndex) || !this.deps.ready() || !this.deps.prefs(filePath).heat) return;
    if (chapterIndex > this.deps.readTo(filePath)) return;
    const scored = this.deps.store.scored(filePath);
    if (scored.has(chapterIndex)) return;
    this.tried.set(key(chapterIndex), this.now());

    const { chapters } = await this.deps.getBook(filePath);
    if (!chapters[chapterIndex] || !isStory(chapters[chapterIndex])) return;
    const todo = [chapters[chapterIndex]];
    let i = chapterIndex - 1;
    const gap: SourceChapter[] = [];
    for (; i >= 0 && gap.length < GAP && !scored.has(i); i--) if (chapters[i] && isStory(chapters[i])) gap.unshift(chapters[i]);
    // Only a gap: chapters read before any was scored are the reader's to ask for.
    if (scored.has(i) && gap.every((c) => !waiting(c.index))) todo.unshift(...gap);
    const batch = batches(todo).pop()!;
    await this.request(filePath, batch.map((c) => c.index), Priority.Background);
  }

  private async unscored(filePath: string): Promise<SourceChapter[]> {
    const readTo = this.deps.readTo(filePath);
    const scored = this.deps.store.scored(filePath);
    const { chapters } = await this.deps.getBook(filePath);
    return chapters.filter((c) => c.index <= readTo && !scored.has(c.index) && isStory(c));
  }

  async plan(filePath: string): Promise<HeatPlan> {
    const all = await this.unscored(filePath);
    if (all.length === 0) return { unscored: 0, options: [] };
    const price = await this.deps.pricing().catch(() => undefined);
    const cost = (list: SourceChapter[]): number | null => {
      if (!price) return null;
      const requests = batches(list).length;
      const input = list.reduce((n, c) => n + textChars(c), 0) / CHARS_PER_TOKEN + requests * PROMPT_TOKENS;
      const output = requests * ANSWER_TOKENS + list.length * ANSWER_TOKENS_PER_CHAPTER;
      return input * price.prompt + output * price.completion;
    };
    const counts = [...PLAN_STEPS.filter((n) => n < all.length), all.length];
    return { unscored: all.length, options: counts.map((chapters) => ({ chapters, costUsd: cost(all.slice(-chapters)) })) };
  }

  /** Returns once the run has started; it goes on in the background. */
  async catchUp(filePath: string, count: number): Promise<void> {
    if (this.runs.get(filePath)?.state === "running") return;
    const run: HeatRun = { state: "running", done: 0, total: 0 };
    this.runs.set(filePath, run);
    let todo: SourceChapter[] = [];
    try {
      todo = (await this.unscored(filePath)).slice(-Math.max(1, Math.floor(count) || 1));
    } catch (err) {
      this.runs.delete(filePath);
      throw err;
    }
    run.total = todo.length;
    this.deps.changed(filePath);
    void this.work(filePath, run, todo);
  }

  private async work(filePath: string, run: HeatRun, todo: SourceChapter[]): Promise<void> {
    for (const batch of batches(todo)) {
      if (run.state !== "running") return;
      // The reader may have asked for some of these meanwhile.
      const scored = this.deps.store.scored(filePath);
      const left = batch.map((c) => c.index).filter((i) => !scored.has(i));
      const r = left.length ? await this.request(filePath, left, Priority.Background, groupOf(filePath)) : null;
      if (run.state !== "running") return;
      if (r && r.state !== "done") {
        run.state = r.state === "cancelled" ? "stopped" : "error";
        if (r.error && r.state === "error") run.error = r.error.message;
        this.deps.changed(filePath);
        return;
      }
      run.done += batch.length;
      if (run.done < run.total) this.deps.changed(filePath);
    }
    run.state = "done";
    this.deps.changed(filePath);
  }

  stop(filePath: string): void {
    const run = this.runs.get(filePath);
    if (run?.state !== "running") return;
    run.state = "stopped";
    this.deps.scheduler.cancel({ group: groupOf(filePath) });
    this.deps.changed(filePath);
  }
}

const groupOf = (filePath: string) => `heat:${filePath}`;
