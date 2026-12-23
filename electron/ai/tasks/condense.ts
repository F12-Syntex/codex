/**
 * `chapter.condense` — the REWRITE layer behind the reading modes (polish | clean | concise | brief).
 *
 * Contract: output is keyed by SOURCE ParaId and strictly 1:1 with the input (every para gets an
 * entry; a dropped para is explicit). In order:
 *  1. Paragraphs that must keep their exact wording (`verbatimParaIds`: system messages, stats,
 *     verse…) are passed through without being sent, and in Concise so are lines of pure speech.
 *  2. Chunks of ~6k chars are sent as {alias: text}, with the notes on the author's voice and the
 *     text just before. The reply must have EXACTLY the same keys, else the chunk keeps its originals.
 *  3. `truncated` → the chunk is split in half and each half retried (recursively); a single
 *     paragraph that still truncates keeps its original.
 *  4. Every paragraph is checked against its original (`rewrite-guards.ts`: speech, names, numbers,
 *     person, borrowed vocabulary, summarising) and the chunk against the mode's length range.
 *     What fails is sent back ONCE with the reasons; what fails again keeps its original.
 */

import type { ParaId, RewriteEntry, RewriteMode, SourceParaKind } from "../../shared/pipeline/types";
import type { GameProfile } from "../../shared/pipeline/game";
import { verbatimParaIds } from "../../shared/pipeline/protected";
import {
  RETENTION, RETENTION_MIN_WORDS, REWRITE_CHUNK_CHARS, buildRetryMessages, buildRewriteMessages, type RewritePrompt,
} from "../prompts/condense";
import { chunkBySize, hashOf, isDialogueOnly } from "../prompts/util";
import {
  isCancellation, isTruncation, isUnusableReply, objectField, type ChapterTaskContext, type ChapterTaskDefinition,
} from "./chapter-task";
import { fakeRewrite } from "./fake-replies";
import { hasSpeech, lengthOf, rewriteProblem, vocabularyOf, type Vocabulary } from "./rewrite-guards";
import { fromMarked, stripMarks, toMarked } from "./rewrite-marks";
import { voiceNotes } from "./voice";

export const REWRITE_TASK_VERSION = 2;

/** Chunks of one chapter in flight at once (the scheduler still caps requests overall). */
const PARALLEL_CHUNKS = 3;
const CONTEXT_CHARS = 500;
/** Paragraphs shorter than this are not worth asking to shorten again. */
const TIGHTEN_MIN_WORDS = 25;

export interface RewriteParaInput {
  id: ParaId;
  kind: SourceParaKind;
  /** Visible text (source layer, pre-lexicon). */
  text: string;
  /** Source html, used verbatim for paragraphs that are passed through or left unchanged. */
  html: string;
}

export interface RewriteInput {
  mode: RewriteMode;
  book: string;
  /** Part of the cache key; the paras are not hashed again. */
  sourceHash: string;
  paras: RewriteParaInput[];
  /** Whether the book uses game elements: those paragraphs keep their words. */
  game?: GameProfile | null;
}

export interface RewriteStats {
  sent: number;
  rewritten: number;
  kept: number;
  dropped: number;
  rejectedChunks: number;
  splits: number;
}

export interface RewriteOutput {
  paras: Record<ParaId, RewriteEntry>;
  stats: RewriteStats;
}

/** Result for one sent paragraph: rewritten text (with emphasis marks), `null` = drop, `undefined` = keep original. */
type ParaOutcome = string | null | undefined;
type Outcomes = Record<ParaId, ParaOutcome>;

interface SentPara extends RewriteParaInput {
  /** What the model sees: the text with emphasis marked. */
  sent: string;
  marked: boolean;
}

interface Job {
  input: RewriteInput;
  ctx: ChapterTaskContext;
  stats: RewriteStats;
  voice: string[];
  vocabulary: Vocabulary;
}

const shortens = (mode: RewriteMode) => mode === "concise" || mode === "brief";
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const plain = (p: SentPara, edit: string) => (p.marked ? stripMarks(edit) : edit);

function keyIssues(aliases: string[]) {
  return (v: unknown): string[] => {
    const paras = objectField(v, "paras");
    if (!paras) return ['Expected {"paras": {...}}'];
    const missing = aliases.filter((a) => !Object.prototype.hasOwnProperty.call(paras, a));
    const extra = Object.keys(paras).filter((k) => !aliases.includes(k));
    const issues: string[] = [];
    if (missing.length) issues.push(`Missing keys: ${missing.join(", ")}`);
    if (extra.length) issues.push(`Unexpected keys: ${extra.join(", ")}`);
    return issues;
  };
}

/** One model call for these paragraphs. Throws like `ctx.completeJson`. */
async function ask(job: Job, paras: SentPara[], before: string, problems?: Map<ParaId, string>): Promise<Map<ParaId, unknown>> {
  const { input, ctx, voice } = job;
  const aliases = paras.map((_, i) => String(i + 1));
  const prompt: RewritePrompt = {
    mode: input.mode, book: input.book, voice, before,
    paras: Object.fromEntries(paras.map((p, i) => [aliases[i], p.sent])),
  };
  const { value } = await ctx.completeJson({
    role: "rewrite",
    messages: problems
      ? buildRetryMessages(prompt, Object.fromEntries(paras.map((p, i) => [aliases[i], problems.get(p.id)!])))
      : buildRewriteMessages(prompt),
    temperature: input.mode === "polish" ? 0.2 : 0.4,
    check: keyIssues(aliases),
  });
  const out = objectField(value, "paras")!;
  return new Map(paras.map((p, i) => [p.id, out[aliases[i]]]));
}

/** Sort a reply into edits that hold up and paragraphs that don't, with the reason. */
function judge(job: Job, paras: SentPara[], reply: Map<ParaId, unknown>): { good: Outcomes; problems: Map<ParaId, string> } {
  const { mode } = job.input;
  const good: Outcomes = {};
  const problems = new Map<ParaId, string>();
  for (const p of paras) {
    const v = reply.get(p.id);
    if (v === null && shortens(mode)) {
      if (hasSpeech(p.text)) problems.set(p.id, "a paragraph with speech can't be dropped");
      else good[p.id] = null;
      continue;
    }
    const edit = typeof v === "string" ? squash(v) : "";
    if (!edit) {
      problems.set(p.id, "the paragraph came back empty");
      continue;
    }
    const why = rewriteProblem({ mode, source: squash(p.text), edit: plain(p, edit), vocabulary: job.vocabulary });
    if (why) problems.set(p.id, why);
    else good[p.id] = edit;
  }
  return { good, problems };
}

/** Length of the chunk as it would be shown, as a share of the original. */
function ratioOf(paras: SentPara[], out: Outcomes): number {
  let was = 0;
  let is = 0;
  for (const p of paras) {
    const n = lengthOf(p.text);
    const o = out[p.id];
    was += n;
    is += o === null ? 0 : o === undefined ? n : lengthOf(plain(p, o));
  }
  return was >= RETENTION_MIN_WORDS ? is / was : NaN;
}

const percent = (n: number) => `${Math.round(n * 100)}%`;

async function rewriteChunk(job: Job, chunk: SentPara[], before: string): Promise<Outcomes> {
  const { ctx, stats, input: { mode } } = job;
  const limits = RETENTION[mode];
  let reply: Map<ParaId, unknown>;
  try {
    reply = await ask(job, chunk, before);
  } catch (err) {
    if (isCancellation(err, ctx.signal)) throw err;
    if (isUnusableReply(err)) {
      // Keys still differ (or no JSON) after the one re-ask: keep originals for this chunk.
      ctx.log("warn", "rewrite: reply keys differ from input; keeping originals for this chunk", { chunk: chunk.length });
      stats.rejectedChunks++;
      return {};
    }
    if (!isTruncation(err)) throw err;
    if (chunk.length === 1) {
      ctx.log("warn", "rewrite: single paragraph still truncated; keeping original", { paraId: chunk[0].id });
      return {};
    }
    stats.splits++;
    const mid = Math.ceil(chunk.length / 2);
    const left = await rewriteChunk(job, chunk.slice(0, mid), before);
    const right = await rewriteChunk(job, chunk.slice(mid), tail(chunk.slice(0, mid)));
    return { ...left, ...right };
  }

  const { good, problems } = judge(job, chunk, reply);
  const ratio = ratioOf(chunk, good);
  const outOfRange = (r: number) => r < limits.min || r > limits.max;
  if (ratio < limits.min) {
    for (const p of chunk) {
      if (good[p.id] === undefined || good[p.id] === squash(p.sent)) continue;
      problems.set(p.id, `too much was cut: only ${percent(ratio)} of the words were left overall`);
    }
  } else if (shortens(mode) && ratio > limits.aim) {
    // Barely shortened. The first edit still stands if the second try is no better.
    for (const p of chunk) {
      const o = good[p.id];
      const n = lengthOf(p.text);
      if (o && n >= TIGHTEN_MIN_WORDS && lengthOf(plain(p, o)) / n > limits.aim) problems.set(p.id, "hardly anything was cut; make it clearly shorter");
    }
  }

  const out: Outcomes = ratio < limits.min ? {} : { ...good };
  if (problems.size > 0) {
    const again = chunk.filter((p) => problems.has(p.id));
    ctx.log("info", "rewrite: asking again for some paragraphs", { mode, problems: [...problems.values()] });
    try {
      Object.assign(out, judge(job, again, await ask(job, again, before, problems)).good);
    } catch (err) {
      if (isCancellation(err, ctx.signal)) throw err;
      if (!isUnusableReply(err) && !isTruncation(err)) throw err;
    }
  }
  const final = ratioOf(chunk, out);
  if (outOfRange(final) && !(shortens(mode) && final > limits.max)) {
    ctx.log("warn", "rewrite: length out of range; keeping originals for this chunk", { ratio: final, min: limits.min, max: limits.max, mode });
    stats.rejectedChunks++;
    return {};
  }
  return out;
}

/** The end of the text before a chunk. */
function tail(paras: readonly { text: string }[]): string {
  const text = paras.slice(-4).map((p) => squash(p.text)).filter(Boolean).join("\n");
  return text.length > CONTEXT_CHARS ? `…${text.slice(-CONTEXT_CHARS).replace(/^\S*\s/, "")}` : text;
}

export async function runRewrite(input: RewriteInput, ctx: ChapterTaskContext): Promise<RewriteOutput> {
  const { mode } = input;
  const stats: RewriteStats = { sent: 0, rewritten: 0, kept: 0, dropped: 0, rejectedChunks: 0, splits: 0 };
  const verbatim = verbatimParaIds(input.paras, input.game);
  // Concise leaves speech alone, so there is nothing to do in a line that is only speech.
  const sendable = input.paras
    .filter((p) => !verbatim.has(p.id) && !(mode === "concise" && isDialogueOnly(p.text)))
    .map((p): SentPara => {
      const m = toMarked(p.html, p.text);
      return { ...p, sent: m.text, marked: m.marked };
    });
  stats.sent = sendable.length;
  const chunks = chunkBySize(sendable, (p) => p.sent.length, REWRITE_CHUNK_CHARS);
  ctx.progress(0, chunks.length);

  const job: Job = {
    input, ctx, stats,
    voice: chunks.length > 0 ? await voiceNotes(input.book, ctx) : [],
    vocabulary: vocabularyOf(input.paras.map((p) => p.text)),
  };
  const positionOf = new Map(input.paras.map((p, i) => [p.id, i]));

  const outcomes: Outcomes = {};
  let next = 0;
  let done = 0;
  let failed = false;
  const work = async () => {
    while (next < chunks.length && !failed) {
      const chunk = chunks[next++];
      ctx.signal.throwIfAborted?.();
      const before = tail(input.paras.slice(0, positionOf.get(chunk[0].id)));
      const subKey = `rewrite:${mode}:${hashOf(chunk.map((p) => [p.id, p.sent]), before, job.voice)}`;
      try {
        Object.assign(outcomes, await ctx.memo(subKey, () => rewriteChunk(job, chunk, before)));
      } catch (err) {
        failed = true;
        throw err;
      }
      ctx.progress(++done, chunks.length);
    }
  };
  // Wait for every worker, also after a failure: the job must not end with requests in flight.
  const ended = await Promise.allSettled(Array.from({ length: Math.min(PARALLEL_CHUNKS, chunks.length) }, work));
  const broken = ended.find((r) => r.status === "rejected");
  if (broken) throw broken.reason;

  const sent = new Map(sendable.map((p) => [p.id, p]));
  const paras: Record<ParaId, RewriteEntry> = {};
  for (const p of input.paras) {
    const o = outcomes[p.id];
    const s = sent.get(p.id);
    if (o === null) {
      paras[p.id] = { dropped: true };
      stats.dropped++;
    } else if (s && typeof o === "string" && o !== s.sent) {
      paras[p.id] = { html: fromMarked(o, s.marked, p.html) };
      stats.rewritten++;
    } else {
      paras[p.id] = { html: p.html };
      if (s) stats.kept++;
    }
  }
  return { paras, stats };
}

export const rewriteTask: ChapterTaskDefinition<RewriteInput, RewriteOutput> = {
  id: "chapter.condense",
  version: REWRITE_TASK_VERSION,
  role: "rewrite",
  maxTokens: 4096,
  maxConcurrency: 2,
  cacheable: true,
  key: (input) => hashOf("rewrite", input.mode, input.sourceHash, input.paras.length, !!input.game?.active),
  run: runRewrite,
  // Offline demo output under CODEX_AI_PROVIDER=fake (QA-P2-3).
  fakeResponse: fakeRewrite,
};
