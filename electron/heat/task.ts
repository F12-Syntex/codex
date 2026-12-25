/**
 * `chapter.heat`: scores one or a few finished chapters in ONE request, and rewrites the short
 * notes the next request starts from. Requests for one book run in order (lane), so each learns
 * from the last. The scores are stored here; the output is what was stored.
 */

import { AIError } from "../ai/errors";
import type { TaskDefinition } from "../ai/registry";
import { squash } from "../assistant/reading-scope";
import { isObject } from "../assistant/text";
import { hashOf } from "../shared/ai/hash";
import { clampHeat } from "../shared/heat/types";
import type { SourceChapter } from "../shared/pipeline/types";
import { buildHeatPrompt, keyOf } from "./prompt";
import type { HeatStore } from "./store";

export interface HeatInput {
  filePath: string;
  /** In reading order, at most `HEAT_BATCH`. */
  chapters: number[];
}
export interface HeatOutput {
  scores: { chapterIndex: number; heat: number; reason: string }[];
}

export const HEAT_BATCH = 4;
const CORRECTIONS = 14;
const OTHER_BOOKS = 6;

const text = (v: unknown, max: number): string => {
  const s = typeof v === "string" ? squash(v) : "";
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30))}…`;
};

export function readScores(raw: unknown, chapters: readonly Pick<SourceChapter, "index">[]): HeatOutput["scores"] {
  const list = isObject(raw) && Array.isArray(raw.chapters) ? raw.chapters.filter(isObject) : [];
  return chapters.flatMap((c, i) => {
    const got = list.find((x) => String(x.key).trim().toLowerCase() === keyOf(i));
    const heat = got ? clampHeat(got.heat) : null;
    return got && heat !== null ? [{ chapterIndex: c.index, heat, reason: text(got.reason, 220) }] : [];
  });
}

export function createHeatTask(deps: { store: HeatStore; bookTitle(filePath: string): string; readTo(filePath: string): number }): TaskDefinition<HeatInput, HeatOutput> {
  const { store } = deps;
  return {
    id: "chapter.heat",
    version: 1,
    role: "analysis",
    temperature: 0.2,
    // A short answer; the rest is room for models that think first.
    maxTokens: 3000,
    lane: (spec) => `heat:${spec.input.filePath}`,
    // Kept in `chapter_heat`, and the next one depends on what was learned since.
    cacheable: false,
    key: (input) => hashOf(input.filePath, input.chapters),
    async run(input, ctx) {
      const { filePath } = input;
      const wanted = input.chapters.slice(0, HEAT_BATCH);
      if (wanted.length === 0 || wanted.some((i) => i > deps.readTo(filePath))) {
        throw new AIError("bad_request", "Finish this chapter first, then it gets a score.", { retryable: false });
      }
      const chapters: SourceChapter[] = [];
      for (const i of wanted) chapters.push(await ctx.books.getChapter(filePath, i));

      const { system, user } = buildHeatPrompt({
        bookTitle: deps.bookTitle(filePath),
        learned: store.learned(filePath),
        earlier: store.list(filePath).filter((r) => r.chapterIndex < wanted[0]),
        corrections: store.corrections(filePath, "here", CORRECTIONS),
        otherBooks: store.corrections(filePath, "elsewhere", OTHER_BOOKS),
        chapters,
      });
      const { value } = await ctx.completeJson<unknown>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        thinking: "low",
        check: (v) => {
          const missing = chapters.length - readScores(v, chapters).length;
          return missing ? [`${missing} of ${chapters.length} chapters have no usable "heat" number under their key`] : undefined;
        },
      });
      const scores = readScores(value, chapters);
      const learned = isObject(value) ? text(value.learned, 900) : "";
      scores.forEach((s) => store.putScore(filePath, chapters.find((c) => c.index === s.chapterIndex)!, s.heat, s.reason));
      if (learned) store.setLearned(filePath, learned);
      return { scores };
    },
    fakeResponse(req) {
      const user = req.messages.find((m) => m.role === "user")?.content ?? "";
      const chapters = [...user.matchAll(/^Chapter key ([a-z]), .*\(chapter (\d+) of the file\)$/gm)].map((m) => ({
        key: m[1], heat: (Number(m[2]) * 37) % 101, reason: `Demo score for part ${m[2]} of the book.`,
      }));
      return JSON.stringify({ chapters, learned: "Demo notes." });
    },
  };
}
