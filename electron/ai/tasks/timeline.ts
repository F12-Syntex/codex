/**
 * `entity.timeline` — a character's "Story so far": a few lines, each tied to one piece of evidence
 * from a chapter that has been read. The model cites evidence by number; the chapter and paragraph
 * of a line come from that evidence, never from the model.
 */

import type { TimelineInput, TimelineLine, TimelineOutput } from "../../shared/assistant/types";
import type { EntitySnapshot, Frontier } from "../../shared/knowledge/types";
import type { ParaRef, SourceChapter, SourcePara } from "../../shared/pipeline/types";
import { hashOf } from "../../shared/ai/hash";
import { AIError, cancelledError } from "../errors";
import type { CompletionRequest } from "../client";
import type { BookContentReader, KnowledgeReader, TaskDefinition } from "../../assistant/contracts";
import { clip, isObject, str } from "../../assistant/text";
import { asData, dataRule, readFrontier, readParas, refOf, squash } from "../../assistant/reading-scope";

export const TIMELINE_VERSION = 1;
export const TIMELINE_MAX_LINES = 8;
/** Chapters looked at; longer stories are sampled evenly, always with the first and last. */
export const TIMELINE_MAX_CHAPTERS = 40;
const PER_CHAPTER = 3;

export interface Evidence {
  n: number;
  chapterIndex: number;
  ref: ParaRef;
  text: string;
}

export function sampleEvenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  if (max < 2) return items.slice(0, Math.max(0, max));
  return Array.from({ length: max }, (_, i) => items[Math.round((i * (items.length - 1)) / (max - 1))]);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches any of the entity's names as whole words. */
export function nameMatcher(names: string[]): (text: string) => boolean {
  const list = names.map((n) => n.trim()).filter((n) => n.length >= 2).map(escapeRe);
  if (list.length === 0) return () => false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join("|")})(?![\\p{L}\\p{N}])`, "iu");
  return (text) => re.test(text);
}

/**
 * Wiki details and book passages about `e`, in story order, none of it past the frontier. Every read
 * chapter is searched for the name: the wiki may have been switched on late and miss chapters.
 */
export async function collectEvidence(books: BookContentReader, filePath: string, e: EntitySnapshot, f: Frontier, signal?: AbortSignal): Promise<Evidence[]> {
  const book = await books.getBook(filePath);
  if (signal?.aborted) throw cancelledError();
  const mentions = nameMatcher([e.name, ...e.aliases]);
  const found: { ch: SourceChapter; paras: SourcePara[]; named: SourcePara[]; details: EntitySnapshot["details"] }[] = [];
  for (const ch of book.chapters) {
    const paras = readParas(f, ch);
    if (paras.length === 0) continue;
    const details = e.details
      .filter((d) => d.chapter === ch.index && ch.index <= f.chapterIndex)
      .sort((a, b) => (b.relevance ?? 3) - (a.relevance ?? 3))
      .slice(0, PER_CHAPTER);
    const named = paras.filter((p) => mentions(p.text));
    if (details.length || named.length) found.push({ ch, paras, named, details });
  }

  const out: Evidence[] = [];
  const add = (ch: SourceChapter, p: SourcePara, text: string) =>
    out.push({ n: out.length + 1, chapterIndex: ch.index, ref: refOf(filePath, ch, p), text: clip(squash(text), 420) });
  for (const { ch, paras, named, details } of sampleEvenly(found, TIMELINE_MAX_CHAPTERS)) {
    for (const d of details) {
      const quote = d.source ? squash(d.source).replace(/^["“]|["”]$/g, "") : "";
      add(ch, (quote.length > 8 && paras.find((p) => squash(p.text).includes(quote))) || named[0] || paras[0], d.content);
    }
    if (details.length === 0) for (const p of sampleEvenly(named, Math.min(PER_CHAPTER, named.length))) add(ch, p, p.text);
  }
  return out;
}

export function buildTimelinePrompt(e: EntitySnapshot, evidence: Evidence[], bookTitle?: string): { system: string; user: string } {
  const system = [
    `You write a short "story so far" for one character${bookTitle ? ` of "${clip(bookTitle, 120)}"` : ""}, for a reader who wants a reminder.`,
    `Write 3 to ${TIMELINE_MAX_LINES} lines in story order (fewer if there is little to say). Each line is one sentence of at most 25 words about something the character did, learned or went through.`,
    "Use ONLY the numbered evidence. Never use knowledge of the rest of the book and never hint at later events.",
    "source: the number of the evidence that line comes from.",
    'Return ONLY JSON: {"lines": [{"text": string, "source": number}]}',
    dataRule("evidence"),
  ].join("\n");
  const user = asData("evidence", [`Character: ${e.name}`, ...evidence.map((x) => `[${x.n}] (chapter ${x.chapterIndex + 1}) ${x.text}`)].join("\n"));
  return { system, user };
}

export function normalizeTimeline(raw: unknown, evidence: Evidence[]): TimelineLine[] {
  const byN = new Map(evidence.map((e) => [e.n, e]));
  const list = isObject(raw) && Array.isArray(raw.lines) ? raw.lines : [];
  const lines: (TimelineLine & { n: number })[] = [];
  for (const l of list) {
    if (!isObject(l)) continue;
    const text = str(l.text, 300);
    const src = byN.get(Number(l.source));
    if (!text || !src) continue;
    lines.push({ n: src.n, text, chapterIndex: src.chapterIndex, ref: src.ref });
  }
  return lines.sort((a, b) => a.n - b.n).slice(0, TIMELINE_MAX_LINES).map(({ text, chapterIndex, ref }) => ({ text, chapterIndex, ref }));
}

function fakeTimeline(req: CompletionRequest): string {
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const ev = [...user.matchAll(/^\[(\d+)\] \(chapter \d+\) (.+)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] }));
  return JSON.stringify({ lines: sampleEvenly(ev, 5).map((e) => ({ text: clip(e.text.split(/(?<=[.!?])\s/)[0], 160), source: e.n })) });
}

export function createTimelineTask(deps: { knowledge: () => Pick<KnowledgeReader, "getFrontier" | "getEntity"> | null }): TaskDefinition<TimelineInput, TimelineOutput> {
  return {
    id: "entity.timeline",
    version: TIMELINE_VERSION,
    role: "analysis",
    temperature: 0.3,
    maxTokens: 900,
    cacheable: true,
    key(input) {
      const k = deps.knowledge();
      const f = readFrontier(k, input.filePath);
      return hashOf(input.filePath, input.entityId, f, k?.getEntity(input.filePath, input.entityId, f) ?? null);
    },
    fakeResponse: fakeTimeline,
    validate: (v): v is TimelineOutput => isObject(v) && Array.isArray(v.lines),
    async run(input, ctx) {
      const f = readFrontier(ctx.knowledge, input.filePath);
      const e = ctx.knowledge.getEntity(input.filePath, input.entityId, f);
      if (!e) return { name: "", lines: [] };
      const evidence = await collectEvidence(ctx.books, input.filePath, e, f, ctx.signal);
      if (evidence.length === 0) return { name: e.name, lines: [] };
      const { system, user } = buildTimelinePrompt(e, evidence, input.bookTitle);
      const { value } = await ctx.completeJson<unknown>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.3,
        maxTokens: 900,
        check: (v) => (normalizeTimeline(v, evidence).length > 0 ? undefined : ["no usable lines; each needs text and the number of a listed piece of evidence"]),
      });
      const lines = normalizeTimeline(value, evidence);
      if (lines.length === 0) throw new AIError("validation", "The story so far came back empty.");
      return { name: e.name, lines };
    },
  };
}
