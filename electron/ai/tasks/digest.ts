/**
 * `book.digest` — themes and takeaways from what the reader marked in a book. The material is the
 * reader's own quotes, highlights and comments (within what they have read), nothing else; every
 * theme and takeaway must cite at least one of them.
 */

import { DIGEST_MIN_PASSAGES, type DigestInput, type DigestOutput, type DigestSource } from "../../shared/assistant/types";
import { hashOf } from "../../shared/ai/hash";
import type { SqlDb } from "../../db/sql";
import { AIError } from "../errors";
import type { CompletionRequest } from "../client";
import type { TaskDefinition } from "../../assistant/contracts";
import { clip, isObject, str } from "../../assistant/text";
import { asData, dataRule, readFrontier } from "../../assistant/reading-scope";
import { listHighlights, readableHighlights } from "../../assistant/highlights";
import { sampleEvenly } from "./timeline";
import type { FrontierSource } from "./quiz";

export const DIGEST_VERSION = 1;
/** More than this and the passages are sampled evenly across the book. */
export const DIGEST_MAX_PASSAGES = 120;

export function buildDigestPrompt(items: DigestSource[], bookTitle?: string): { system: string; user: string } {
  const system = [
    `You help a reader see the pattern in what they marked while reading${bookTitle ? ` "${clip(bookTitle, 120)}"` : ""}.`,
    "Below are their saved passages, some with the reader's own note. Notes tell you what they care about: weigh them most.",
    "themes: 2 to 5 ideas that connect several passages. title: 2–5 words. summary: 1–2 sentences.",
    "takeaways: 3 to 6 single sentences the reader could carry away, in plain words.",
    "sources: the numbers of the passages each one rests on. Use only these passages; never add events or facts from the rest of the book.",
    'Return ONLY JSON: {"themes": [{"title": string, "summary": string, "sources": number[]}], "takeaways": [{"text": string, "sources": number[]}]}',
    dataRule("passages"),
  ].join("\n");
  const lines = items.map((i) => `[${i.n}] (chapter ${i.chapterIndex + 1}, ${i.kind}) ${i.text}${i.note ? `\n    Reader's note: ${i.note}` : ""}`);
  return { system, user: asData("passages", lines.join("\n")) };
}

export function normalizeDigest(raw: unknown, items: DigestSource[]): DigestOutput {
  const known = new Map(items.map((i) => [i.n, i]));
  const cited = new Set<number>();
  const sources = (v: unknown) => [...new Set((Array.isArray(v) ? v : [v]).map(Number).filter((n) => known.has(n)))].slice(0, 6);
  const o = isObject(raw) ? raw : {};
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
  const themes: DigestOutput["themes"] = [];
  for (const t of list(o.themes)) {
    const title = str(t.title, 80);
    const summary = str(t.summary, 500);
    const src = sources(t.sources);
    if (title && summary && src.length) themes.push({ title, summary, sources: src });
  }
  const takeaways: DigestOutput["takeaways"] = [];
  for (const t of list(o.takeaways)) {
    const text = str(t.text, 400);
    const src = sources(t.sources);
    if (text && src.length) takeaways.push({ text, sources: src });
  }
  const out = { themes: themes.slice(0, 5), takeaways: takeaways.slice(0, 6) };
  for (const x of [...out.themes, ...out.takeaways]) x.sources.forEach((n) => cited.add(n));
  return { ...out, sources: items.filter((i) => cited.has(i.n)), used: items.length };
}

function fakeDigest(req: CompletionRequest): string {
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const ns = [...user.matchAll(/^\[(\d+)\]/gm)].map((m) => Number(m[1]));
  return JSON.stringify({
    themes: [
      { title: "Walking on in the dark", summary: "The lines you saved keep returning to people who go on although they are afraid.", sources: ns.slice(0, 2) },
      { title: "The harbour watches", summary: "Light, tide and stone act almost like characters in what you marked.", sources: ns.slice(1, 3) },
    ],
    takeaways: ns.slice(0, 3).map((n, i) => ({ text: ["Fear shared out loud weighs less.", "Nobody turns back alone.", "Small lights are enough to steer by."][i], sources: [n] })),
  });
}

export function createDigestTask(deps: { db: SqlDb; frontier: () => FrontierSource | null }): TaskDefinition<DigestInput, DigestOutput> {
  return {
    id: "book.digest",
    version: DIGEST_VERSION,
    role: "analysis",
    temperature: 0.4,
    maxTokens: 1600,
    cacheable: true,
    key: (input) => hashOf(input.filePath, readFrontier(deps.frontier(), input.filePath), listHighlights(deps.db, input.filePath)),
    fakeResponse: fakeDigest,
    validate: (v): v is DigestOutput => isObject(v) && Array.isArray(v.themes) && Array.isArray(v.takeaways),
    async run(input, ctx) {
      const book = await ctx.books.getBook(input.filePath);
      const all = readableHighlights(input.filePath, listHighlights(deps.db, input.filePath), book, readFrontier(ctx.knowledge, input.filePath));
      if (all.length < DIGEST_MIN_PASSAGES) {
        throw new AIError("bad_request", `Save at least ${DIGEST_MIN_PASSAGES} passages from chapters you have read, then try again.`, { retryable: false });
      }
      const items = sampleEvenly(all, DIGEST_MAX_PASSAGES).map((x, i) => ({ ...x, n: i + 1 }));
      const { system, user } = buildDigestPrompt(items, input.bookTitle);
      const { value } = await ctx.completeJson<unknown>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.4,
        maxTokens: 1600,
        check: (v) => {
          const d = normalizeDigest(v, items);
          return d.themes.length + d.takeaways.length > 0 ? undefined : ["every theme and takeaway needs at least one listed passage number in sources"];
        },
      });
      return normalizeDigest(value, items);
    },
  };
}
