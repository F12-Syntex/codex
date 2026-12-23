/**
 * `chapter.quiz` — the chapter check-in: 3–5 multiple-choice questions about ONE finished chapter.
 * Every question cites the numbered paragraph that supports it; a question citing anything else is
 * dropped. The reader starts it; nothing is generated ahead of time.
 */

import { QUIZ_MIN_CHARS, type QuizInput, type QuizOutput, type QuizQuestion } from "../../shared/assistant/types";
import type { Frontier } from "../../shared/knowledge/types";
import type { SourceChapter, SourcePara } from "../../shared/pipeline/types";
import { hashOf, fnv1a64 } from "../../shared/ai/hash";
import { AIError } from "../errors";
import type { CompletionRequest } from "../client";
import type { TaskDefinition } from "../../assistant/contracts";
import { clip, isObject, str } from "../../assistant/text";
import { asData, dataRule, isChapterRead, readFrontier, readParas, refOf, squash } from "../../assistant/reading-scope";

export const QUIZ_VERSION = 1;
export const QUIZ_MIN = 3;
export const QUIZ_MAX = 5;
export const QUIZ_BUDGET_CHARS = 60_000;

export interface FrontierSource {
  getFrontier(filePath: string): Frontier;
}

/** Whole chapter when it fits; otherwise equal stretches from its start, middle and end. */
export function fitParas(paras: SourcePara[], budget = QUIZ_BUDGET_CHARS): SourcePara[] {
  const size = (p: SourcePara) => p.text.length + 8;
  if (paras.reduce((n, p) => n + size(p), 0) <= budget) return paras;
  const share = budget / 3;
  const take = (from: number, step: 1 | -1) => {
    const out: SourcePara[] = [];
    let used = 0;
    for (let i = from; i >= 0 && i < paras.length; i += step) {
      used += size(paras[i]);
      if (used > share) break;
      out.push(paras[i]);
    }
    return out;
  };
  const picked = new Set([...take(0, 1), ...take(Math.floor(paras.length / 2), 1), ...take(paras.length - 1, -1)]);
  return paras.filter((p) => picked.has(p));
}

export function buildQuizPrompt(paras: SourcePara[], bookTitle?: string): { system: string; user: string } {
  const system = [
    `You write a short, friendly check-in quiz for someone who has just finished this chapter${bookTitle ? ` of "${clip(bookTitle, 120)}"` : ""}.`,
    `Write ${QUIZ_MIN} to ${QUIZ_MAX} multiple-choice questions about what happened, why it happened and who did it. Skip trivia such as exact numbers or the wording of a line.`,
    "Use ONLY the numbered paragraphs. Never use knowledge of the rest of the book, and never hint at later events.",
    "Each question has exactly 4 short options, one of them clearly right and the others plausible but wrong.",
    "explanation: one sentence saying why the answer is right. Do not refer to options by letter or position.",
    "paragraph: the number of the one paragraph that proves the answer.",
    'Return ONLY JSON: {"questions": [{"question": string, "options": string[4], "answer": <0-based index of the right option>, "explanation": string, "paragraph": number}]}',
    dataRule("chapter"),
  ].join("\n");
  const user = asData("chapter", paras.map((p) => `[${p.index + 1}] ${squash(p.text)}`).join("\n"));
  return { system, user };
}

/** Move the right answer off the model's favourite slot, the same way every time. */
function shuffled(options: string[], answer: number, seed: string): { options: string[]; answer: number } {
  const order = options.map((_, i) => i).sort((a, b) => (fnv1a64(`${seed}|${options[a]}`) < fnv1a64(`${seed}|${options[b]}`) ? -1 : 1));
  return { options: order.map((i) => options[i]), answer: order.indexOf(answer) };
}

/** Keep only complete questions that cite a paragraph the model was given. */
export function normalizeQuiz(raw: unknown, filePath: string, ch: SourceChapter, sent: SourcePara[]): QuizQuestion[] {
  const byNumber = new Map(sent.map((p) => [p.index + 1, p]));
  const list = isObject(raw) && Array.isArray(raw.questions) ? raw.questions : [];
  const out: QuizQuestion[] = [];
  const seen = new Set<string>();
  for (const q of list) {
    if (!isObject(q)) continue;
    const question = str(q.question, 300);
    const explanation = str(q.explanation, 400);
    const para = byNumber.get(Number(q.paragraph));
    const options = Array.isArray(q.options) ? q.options.map((o) => str(o, 160)) : [];
    const answer = Number(q.answer);
    if (!question || !explanation || !para) continue;
    if (options.length < 3 || options.length > 5 || options.some((o) => !o)) continue;
    const texts = options as string[];
    if (new Set(texts.map((o) => o.toLowerCase())).size !== texts.length) continue;
    if (!Number.isInteger(answer) || answer < 0 || answer >= texts.length) continue;
    const id = hashOf(ch.id, para.id, question.toLowerCase());
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, question, ...shuffled(texts, answer, id), explanation, ref: refOf(filePath, ch, para), snippet: clip(squash(para.text), 200) });
  }
  return out.slice(0, QUIZ_MAX);
}

/** Offline demo: "who does this?" questions built from the paragraphs in the prompt. */
function fakeQuiz(req: CompletionRequest): string {
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const paras = [...user.matchAll(/^\[(\d+)\] (.+)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] })).filter((p) => p.text.length > 40);
  const step = Math.max(1, Math.floor(paras.length / 4));
  const questions = paras.filter((_, i) => i % step === 0).slice(0, 4).map((p, i) => {
    const right = p.text.split(/\s+/).slice(0, 4).join(" ");
    return {
      question: `Demo question ${i + 1}: how does paragraph ${p.n} begin?`,
      options: [right, "With a letter from home", "With a storm at sea", "With an empty chair"],
      answer: 0,
      explanation: `The paragraph opens with “${right}”.`,
      paragraph: p.n,
    };
  });
  return JSON.stringify({ questions });
}

export function createQuizTask(deps: { frontier: () => FrontierSource | null }): TaskDefinition<QuizInput, QuizOutput> {
  return {
    id: "chapter.quiz",
    version: QUIZ_VERSION,
    role: "analysis",
    temperature: 0.4,
    maxTokens: 1600,
    cacheable: true,
    key(input) {
      const f = readFrontier(deps.frontier(), input.filePath);
      // A finished chapter keeps its quiz as the reader moves on; an unfinished one never matches it.
      return hashOf(input.filePath, input.chapterIndex, input.chapterIndex <= f.chapterIndex ? "read" : f);
    },
    fakeResponse: fakeQuiz,
    validate: (v): v is QuizOutput => isObject(v) && Array.isArray(v.questions) && v.questions.length > 0,
    async run(input, ctx) {
      if (!Number.isInteger(input.chapterIndex) || input.chapterIndex < 0) throw new AIError("bad_request", "No chapter to ask about.", { retryable: false });
      const frontier = readFrontier(ctx.knowledge, input.filePath);
      const ch = await ctx.books.getChapter(input.filePath, input.chapterIndex);
      if (!isChapterRead(frontier, ch)) throw new AIError("bad_request", "Finish this chapter first, then check in.", { retryable: false });
      const paras = readParas(frontier, ch);
      if (paras.reduce((n, p) => n + p.text.length, 0) < QUIZ_MIN_CHARS) {
        throw new AIError("bad_request", "This chapter is too short for a check-in.", { retryable: false });
      }
      const sent = fitParas(paras);
      const { system, user } = buildQuizPrompt(sent, input.bookTitle);
      const { value } = await ctx.completeJson<unknown>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.4,
        maxTokens: 1600,
        check: (v) => {
          const n = normalizeQuiz(v, input.filePath, ch, sent).length;
          return n >= QUIZ_MIN ? undefined : [`only ${n} usable questions; write at least ${QUIZ_MIN}, each with 4 different options, an answer index and the number of a paragraph listed above`];
        },
      });
      return { chapterIndex: ch.index, chapterId: ch.id, questions: normalizeQuiz(value, input.filePath, ch, sent) };
    },
  };
}
