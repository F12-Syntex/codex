/**
 * `series.catchup` — "Before book 3: what happened earlier". Built from the chapters of earlier
 * volumes the reader finished in Codex: stored summaries, plus (depth "full") summaries made now,
 * plus short excerpts for whatever is still missing. The current book is never read.
 */

import type { SeriesCatchupInput, SeriesCatchupOutput, SeriesPosition } from "../../shared/assistant/types";
import { hashOf } from "../../shared/ai/hash";
import type { KnowledgeService } from "../../knowledge/service";
import { getFrontier } from "../../knowledge/frontier";
import type { KnowledgeLane } from "../../knowledge/ingest";
import { AIError, cancelledError } from "../errors";
import type { CompletionRequest } from "../client";
import type { TaskDefinition } from "../../assistant/contracts";
import { clip, isObject, str } from "../../assistant/text";
import { asData, dataRule, squash } from "../../assistant/reading-scope";
import { chaptersToSummarise, readVolume, summariesOf, type ReadVolume } from "../../assistant/series";
import { excerpt, summariseChapter } from "./recap";
import { sampleEvenly } from "./timeline";

export const CATCHUP_VERSION = 1;
export const CATCHUP_BUDGET_CHARS = 60_000;
/** Give up on summaries after this many failures in a row; excerpts take over. */
const MAX_FAILURES = 3;
/** Every further request would fail the same way. */
const FATAL = new Set(["no_api_key", "auth", "budget_exceeded"]);

interface VolumeText {
  volume: ReadVolume;
  lines: string[];
}

function volumeLines(v: ReadVolume, summaries: Map<number, string>, budget: number): string[] {
  const max = Math.max(1, Math.floor(budget / 300));
  const picked = sampleEvenly(v.chapters, max);
  const each = Math.floor(budget / picked.length);
  return picked.map((c) => {
    const sum = summaries.get(c.index);
    return `Chapter ${c.index + 1}: ${clip(squash(sum ?? `(excerpt) ${excerpt(c)}`), Math.max(200, each - 14))}`;
  });
}

export function buildCatchupPrompt(pos: SeriesPosition, vols: VolumeText[]): { system: string; user: string } {
  const system = [
    `You remind a reader what happened in the earlier books of the series "${clip(pos.name, 120)}" before they start book ${pos.number}.`,
    "For each book below write 3 to 6 bullets in story order: the events and changes that matter later. One sentence each, plain words, names included.",
    `openThreads: 2 to 5 questions or conflicts still unresolved at the end of the material. Never answer them, and never mention anything from book ${pos.number} or later.`,
    "Use ONLY the material below. Some books were only partly read: say nothing about what comes after the last chapter listed.",
    'Return ONLY JSON: {"books": [{"number": number, "bullets": string[]}], "openThreads": string[]}',
    dataRule("material"),
  ].join("\n");
  const user = asData("material", vols.map(({ volume: v, lines }) =>
    `## Book ${v.number}: ${clip(squash(v.title), 160)} (${v.state === "partial" ? `read ${v.chaptersRead} of ${v.chaptersTotal} chapters` : "finished"})\n${lines.join("\n")}`).join("\n\n"));
  return { system, user };
}

export function normalizeCatchup(raw: unknown, vols: ReadVolume[]): SeriesCatchupOutput {
  const o = isObject(raw) ? raw : {};
  const list = Array.isArray(o.books) ? o.books.filter(isObject) : [];
  const texts = (v: unknown, max: number) => (Array.isArray(v) ? v : []).map((x) => str(x, 400)).filter((x): x is string => !!x).slice(0, max);
  const volumes: SeriesCatchupOutput["volumes"] = [];
  for (const v of vols) {
    const bullets = texts(list.find((b) => Number(b.number) === v.number)?.bullets, 6);
    if (bullets.length) volumes.push({ number: v.number, title: v.title, bullets, chaptersRead: v.chaptersRead, chaptersTotal: v.chaptersTotal });
  }
  return { volumes, openThreads: texts(o.openThreads, 5) };
}

function fakeCatchup(req: CompletionRequest): string {
  const last = req.messages[req.messages.length - 1]?.content ?? "";
  const ingest = /chapter_index: (\d+)\)/.exec(last);
  if (ingest) {
    const ch = Number(ingest[1]);
    return JSON.stringify({ batch: [{ chapter_index: ch, chapter_summary: { summary: `The road leads on in chapter ${ch + 1}.`, mood: "calm", key_events: [] }, new_entries: [], updates: [] }] });
  }
  const user = req.messages.find((m) => m.role === "user")?.content ?? "";
  const books = user.split(/^## Book /m).slice(1).map((part) => ({
    number: Number(/^[\d.]+/.exec(part)?.[0]),
    bullets: sampleEvenly(part.split("\n").slice(1).filter((l) => l.startsWith("Chapter ")), 3).map((l) => clip(l.replace(/^Chapter \d+: (?:\(excerpt\) )?/, ""), 140)),
  }));
  return JSON.stringify({ books, openThreads: ["Who lit the lantern on the far shore?", "What waits at the end of the road?"] });
}

export function createSeriesCatchupTask(deps: {
  find: (filePath: string) => SeriesPosition | null;
  knowledge: () => KnowledgeService | null;
  lane?: KnowledgeLane;
}): TaskDefinition<SeriesCatchupInput, SeriesCatchupOutput> {
  return {
    id: "series.catchup",
    version: CATCHUP_VERSION,
    role: "analysis",
    temperature: 0.3,
    maxTokens: 2400,
    cacheable: true,
    key(input) {
      const pos = deps.find(input.filePath);
      const svc = deps.knowledge();
      // "full" writes the summaries it is missing, so they can't be part of its own key.
      const read = svc && pos?.earlier.map((v) => [
        v, getFrontier(svc.db, v.filePath, "frontier"), input.depth === "quick" ? [...summariesOf(svc.db, v.filePath)] : null,
      ]);
      return hashOf(input.filePath, input.depth === "quick" ? "quick" : "full", pos?.number ?? null, read ?? null);
    },
    fakeResponse: fakeCatchup,
    validate: (v): v is SeriesCatchupOutput => isObject(v) && Array.isArray(v.volumes) && v.volumes.length > 0,
    async run(input, ctx) {
      const pos = deps.find(input.filePath);
      const svc = deps.knowledge();
      if (!pos || !svc) throw new AIError("bad_request", "This book has no earlier volumes in your library.", { retryable: false });
      const vols: ReadVolume[] = [];
      for (const v of pos.earlier) {
        if (ctx.signal.aborted) throw cancelledError();
        const r = await readVolume(svc.db, ctx.books, v);
        if (r.chapters.length) vols.push(r);
      }
      if (vols.length === 0) throw new AIError("bad_request", "None of the earlier volumes has been read in Codex yet.", { retryable: false });

      if (input.depth !== "quick") {
        const todo = vols.flatMap((v) => chaptersToSummarise(svc.db, v.filePath, v.chapters, new Set(summariesOf(svc.db, v.filePath).keys())).map((c) => ({ v, c })));
        let failures = 0;
        for (let i = 0; i < todo.length && failures < MAX_FAILURES; i++) {
          if (ctx.signal.aborted) throw cancelledError();
          ctx.progress(i, todo.length + 1);
          const { v, c } = todo[i];
          try {
            await summariseChapter(svc, ctx, { filePath: v.filePath, chapterIndex: c, bookTitle: v.title }, deps.lane);
            failures = 0;
          } catch (err) {
            if (ctx.signal.aborted || (err instanceof AIError && FATAL.has(err.code))) throw err;
            failures++;
            ctx.log("warn", `catch-up: could not summarise chapter ${c}`, err instanceof Error ? err.message : err);
          }
        }
        ctx.progress(todo.length, todo.length + 1);
      }

      const budget = Math.floor(CATCHUP_BUDGET_CHARS / vols.length);
      const { system, user } = buildCatchupPrompt(pos, vols.map((v) => ({ volume: v, lines: volumeLines(v, summariesOf(svc.db, v.filePath), budget) })));
      const { value } = await ctx.completeJson<unknown>({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.3,
        maxTokens: 2400,
        check: (v) => (normalizeCatchup(v, vols).volumes.length > 0 ? undefined : ["books must list each book number above with its bullets"]),
      });
      return normalizeCatchup(value, vols);
    },
  };
}
