/**
 * `chapter.speakers`: who says each quoted line in one chunk of a chapter, for full-cast
 * read-aloud. The reader sends the text it is showing, so rewritten and formatted chapters work
 * too, and only characters known at the reader's position.
 */

import { hashOf } from "../../shared/ai/hash";
import { s } from "../../shared/ai/validate";
import type { SpeakerProfile, SpeakersInput, SpeakersOutput } from "../../shared/speech/types";
import { buildSpeakersMessages } from "../prompts/speakers";
import type { TaskDefinition } from "../registry";

export const SPEAKERS_TASK_VERSION = 1;

const SpeakersSchema = s.object({
  lines: s.record(s.string(), { salvage: true }),
  speakers: s.optional(
    s.array(s.object({ name: s.string({ min: 1, max: 80 }), gender: s.optional(s.string()), age: s.optional(s.string()) }), { salvage: true }),
  ),
});

const oneOf = <T extends string>(v: string | undefined, allowed: readonly T[]): T | "unknown" => {
  const t = v?.trim().toLowerCase();
  return allowed.find((a) => a === t) ?? "unknown";
};

export const speakersTask: TaskDefinition<SpeakersInput, SpeakersOutput> = {
  id: "chapter.speakers",
  version: SPEAKERS_TASK_VERSION,
  role: "fast",
  temperature: 0,
  maxTokens: 3000,
  maxConcurrency: 2,
  cacheable: true,
  // The names known so far only steer the wording: the same page must not be paid for twice
  // because the wiki grew.
  key: (input) => hashOf("speakers", input.book, input.paras),
  async run(input, ctx) {
    const total = input.paras.reduce((n, p) => n + p.quotes.length, 0);
    if (total === 0) return { lines: {}, speakers: [] };
    const { value } = await ctx.completeJson({
      messages: buildSpeakersMessages(input),
      schema: SpeakersSchema,
      check: (v) => (Object.keys(v.lines).length === 0 ? ['"lines" must have an entry for every number'] : undefined),
    });

    const used = new Set<string>();
    const lines: SpeakersOutput["lines"] = {};
    let n = 0;
    for (const p of input.paras) {
      if (p.quotes.length === 0) continue;
      lines[p.id] = p.quotes.map(() => {
        const name = (value.lines[String(++n)] ?? "").trim().slice(0, 80);
        if (/^narrator$/i.test(name)) return null;
        if (!name || /^(\?|unknown)$/i.test(name)) return "";
        used.add(name);
        return name;
      });
    }
    const speakers = [...used].map((name): SpeakerProfile => {
      const p = value.speakers?.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
      return { name, gender: oneOf(p?.gender, ["female", "male", "nonbinary"]), age: oneOf(p?.age, ["child", "teen", "adult", "elderly"]) };
    });
    return { lines, speakers };
  },
  /** Offline demo (`CODEX_AI_PROVIDER=fake`): two people take turns. */
  fakeResponse(req) {
    const text = req.messages[req.messages.length - 1]?.content ?? "";
    const count = (text.match(/\[\[\d+\]\]/g) ?? []).length;
    const lines = Object.fromEntries(Array.from({ length: count }, (_, i) => [String(i + 1), i % 2 ? "Rowan" : "Mara"]));
    return JSON.stringify({ lines, speakers: [{ name: "Mara", gender: "female", age: "adult" }, { name: "Rowan", gender: "male", age: "adult" }] });
  },
};
