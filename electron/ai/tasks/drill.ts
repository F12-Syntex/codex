/**
 * `vocab.drill` — one fresh example sentence per due word, which main turns into a blank. Works
 * from the saved word and its definition. The sentence the word was saved from is sent only when
 * there is no definition, and only if its paragraph has been read.
 */

import { DRILL_BATCH, type DrillInput, type DrillItem, type DrillOutput, type VocabItem } from "../../shared/assistant/types";
import { blankOut, isFormOf } from "../../shared/assistant/drill";
import { hashOf } from "../../shared/ai/hash";
import { AIError } from "../errors";
import type { CompletionRequest } from "../client";
import type { TaskContext, TaskDefinition } from "../../assistant/contracts";
import { clip, isObject, str } from "../../assistant/text";
import { asData, dataRule, readFrontier, readParas, squash } from "../../assistant/reading-scope";

export const DRILL_VERSION = 1;

interface Word {
  item: VocabItem;
  sense: string;
}

export function buildDrillPrompt(words: Word[]): { system: string; user: string } {
  const system = [
    "You write practice sentences for someone learning vocabulary.",
    "For each numbered word write ONE new sentence of 8 to 18 words that uses it in the given sense. The sentence must make the word guessable from context.",
    "Write in the word's own language. Use the word exactly once, in any natural form. Do not define it, and never reuse the text given as its sense.",
    "used: the exact form of the word as it appears in your sentence.",
    'Return ONLY JSON: {"sentences": {"<number>": {"sentence": string, "used": string}}}',
    dataRule("words"),
  ].join("\n");
  const user = asData("words", words.map((w, i) => `[${i + 1}] ${clip(squash(w.item.term), 120)}${w.sense ? ` — ${w.sense}` : ""}`).join("\n"));
  return { system, user };
}

export function normalizeDrill(raw: unknown, words: Word[]): DrillItem[] {
  const map = isObject(raw) && isObject(raw.sentences) ? raw.sentences : {};
  const out: DrillItem[] = [];
  words.forEach((w, i) => {
    const r = map[String(i + 1)];
    if (!isObject(r)) return;
    const sentence = str(r.sentence, 400);
    const used = str(r.used, 120) ?? w.item.term;
    if (!sentence || !(isFormOf(used, w.item.term) || (w.item.lemma && isFormOf(used, w.item.lemma)))) return;
    const blank = blankOut(sentence, used);
    if (blank) out.push({ id: w.item.id, ...blank });
  });
  return out;
}

async function senseOf(item: VocabItem, ctx: TaskContext): Promise<string> {
  if (item.definition) return clip(squash(item.definition), 240);
  if (!item.context || !item.ref) return "";
  try {
    const book = await ctx.books.getBook(item.ref.filePath);
    const ch = book.chapters.find((c) => c.id === item.ref!.chapterId);
    const read = !!ch && readParas(readFrontier(ctx.knowledge, item.ref.filePath), ch).some((p) => p.id === item.ref!.paraId);
    return read ? `as in: ${clip(squash(item.context), 240)}` : "";
  } catch {
    return "";
  }
}

function fakeDrill(req: CompletionRequest): string {
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const sentences: Record<string, { sentence: string; used: string }> = {};
  for (const m of user.matchAll(/^\[(\d+)\] (.+?)(?: — .*)?$/gm)) {
    sentences[m[1]] = { sentence: `After the storm, everyone in the village talked about ${m[2]} until morning came.`, used: m[2] };
  }
  return JSON.stringify({ sentences });
}

export function createDrillTask(deps: { word: (id: number) => VocabItem | null }): TaskDefinition<DrillInput, DrillOutput> {
  return {
    id: "vocab.drill",
    version: DRILL_VERSION,
    role: "fast",
    temperature: 0.9,
    maxTokens: 900,
    // Fresh sentences every time: a remembered sentence would test memory of the sentence.
    cacheable: false,
    key: (input) => hashOf(input.ids),
    fakeResponse: fakeDrill,
    validate: (v): v is DrillOutput => isObject(v) && Array.isArray(v.items),
    async run(input, ctx) {
      const ids = [...new Set((Array.isArray(input.ids) ? input.ids : []).filter((n) => Number.isInteger(n)))].slice(0, DRILL_BATCH);
      const words: Word[] = [];
      for (const id of ids) {
        const item = deps.word(id);
        if (item) words.push({ item, sense: await senseOf(item, ctx) });
      }
      if (words.length === 0) throw new AIError("bad_request", "No words to practise.", { retryable: false });
      const { system, user } = buildDrillPrompt(words);
      const { value } = await ctx.completeJson<unknown>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.9,
        maxTokens: 900,
        check: (v) => (normalizeDrill(v, words).length > 0 ? undefined : ["no usable sentence; each must contain its word exactly once, and used must be the form in the sentence"]),
      });
      return { items: normalizeDrill(value, words) };
    },
  };
}
