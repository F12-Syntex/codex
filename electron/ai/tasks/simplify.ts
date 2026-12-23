/**
 * `selection.simplify` — the selected passage in plain language, at two levels. The model gets the
 * selection and, when it has been read, the paragraph before it (so pronouns resolve). Nothing
 * after the selection is ever sent.
 */

import type { SimplifyInput, SimplifyLevel, SimplifyOutput } from "../../shared/assistant/types";
import { hashOf } from "../../shared/ai/hash";
import { AIError } from "../errors";
import type { CompletionRequest } from "../client";
import type { TaskDefinition } from "../../assistant/contracts";
import { clip, isObject, str } from "../../assistant/text";
import { asData, dataRule, readFrontier, readParas, squash } from "../../assistant/reading-scope";
import { sourceSelection } from "../../assistant/source-text";
import type { FrontierSource } from "./quiz";

export const SIMPLIFY_VERSION = 1;
export const SIMPLIFY_MAX_CHARS = 4000;

const LEVEL_RULES: Record<SimplifyLevel, string> = {
  plain: "Use everyday words and clear, natural sentences. Keep every event, detail and feeling; unpack old-fashioned or figurative language.",
  simple: "Write for someone new to the language: sentences of at most 12 words, common words only, one idea per sentence. Keep what happens and who does it; drop decoration.",
};

const levelOf = (l: unknown): SimplifyLevel => (l === "simple" ? "simple" : "plain");

export function buildSimplifyPrompt(text: string, before: string, level: SimplifyLevel, bookTitle?: string): { system: string; user: string } {
  const system = [
    `You rewrite a passage${bookTitle ? ` from "${clip(bookTitle, 120)}"` : ""} so it is easier to read.`,
    LEVEL_RULES[level],
    "Write in the same language as the passage, keep names as they are, and keep dialogue as dialogue. Do not explain, comment, add facts or say what happens next.",
    "Keep the passage's paragraph breaks as blank lines.",
    'Return ONLY JSON: {"text": string}',
    dataRule("passage"),
    before ? `${dataRule("before")} It is there only so you know who "he" or "it" is; do not rewrite it.` : "",
  ].filter(Boolean).join("\n");
  const user = [before ? asData("before", before) : "", asData("passage", text)].filter(Boolean).join("\n\n");
  return { system, user };
}

function fakeSimplify(req: CompletionRequest): string {
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const passage = /<passage>\n([\s\S]*?)\n<\/passage>/.exec(user)?.[1] ?? "";
  const short = req.messages[0]?.content.includes("at most 12 words");
  const first = squash(passage).split(/(?<=[.!?])\s+/)[0] ?? "";
  return JSON.stringify({ text: short ? `Short version. ${first}` : `In plain words: ${squash(passage)}` });
}

export function createSimplifyTask(deps: { frontier: () => FrontierSource | null }): TaskDefinition<SimplifyInput, SimplifyOutput> {
  return {
    id: "selection.simplify",
    version: SIMPLIFY_VERSION,
    role: "fast",
    temperature: 0.3,
    maxTokens: 1800,
    cacheable: true,
    key: (input) => hashOf(input.ref, input.text.trim(), levelOf(input.level), readFrontier(deps.frontier(), input.ref.filePath)),
    fakeResponse: fakeSimplify,
    validate: (v): v is SimplifyOutput => isObject(v) && !!str(v.text),
    async run(input, ctx) {
      let text = typeof input.text === "string" ? input.text.trim() : "";
      if (!text || !input.ref?.filePath) throw new AIError("bad_request", "Select some text first.", { retryable: false });
      if (text.length > SIMPLIFY_MAX_CHARS) throw new AIError("bad_request", "That's a long passage. Select a few paragraphs at most.", { retryable: false });
      let before = "";
      try {
        const book = await ctx.books.getBook(input.ref.filePath);
        const ch = book.chapters.find((c) => c.id === input.ref.chapterId);
        const at = ch ? ch.paras.findIndex((p) => p.id === input.ref.paraId) : -1;
        if (ch && at >= 0) {
          // The page may show a rewrite or replaced words: work from the book's own text.
          const src = sourceSelection(ch, input.ref, text);
          if (src?.located) text = src.text.trim() || text;
          const prev = readParas(readFrontier(ctx.knowledge, input.ref.filePath), ch).filter((p) => p.index < at).pop();
          if (prev) before = clip(squash(prev.text), 600);
        }
      } catch { /* book unreadable: rewrite the selection on its own */ }

      const level = levelOf(input.level);
      const { system, user } = buildSimplifyPrompt(text, before, level, input.bookTitle);
      const { value } = await ctx.completeJson<Record<string, unknown>>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.3,
        maxTokens: 1800,
        check: (v) => (isObject(v) && str(v.text) ? undefined : ['expected {"text": string} with the rewritten passage']),
      });
      return { text: str(value.text, 12_000)! };
    },
  };
}
