/**
 * Read-aloud casting (`book:cast:*`): stores who speaks in which voice and registers the
 * `chapter.speakers` task. No top-level `electron` import.
 */

import { peekAIRuntime } from "../ai/runtime";
import { speakersTask } from "../ai/tasks/speakers";
import { runMigrations } from "../db/migrate";
import type { AreaContext } from "../ipc/context";
import type { CastMember, VoiceAge, VoiceGender } from "../shared/speech/types";
import { isPaidVoice } from "../shared/tts/voices";
import { registerPaidVoices } from "../tts/service";
import { speechMigrations } from "./schema";
import { listCast, saveCast } from "./store";

const GENDERS: readonly VoiceGender[] = ["female", "male", "nonbinary", "unknown"];
const AGES: readonly VoiceAge[] = ["child", "teen", "adult", "elderly", "unknown"];
const EDGE_VOICE_RE = /^[A-Za-z]{2,3}-[A-Za-z0-9-]{2,60}$/;
const isVoice = (v: string) => EDGE_VOICE_RE.test(v) || (v.length <= 300 && isPaidVoice(v));

function filePathArg(v: unknown): string {
  if (typeof v !== "string" || !v) throw new Error("cast: filePath required");
  return v;
}

function memberArg(raw: unknown): CastMember | null {
  const m = (raw ?? {}) as Partial<CastMember>;
  // The voice name goes into the speech request, so only the engines' own formats are stored.
  if (typeof m.key !== "string" || !m.key || typeof m.name !== "string" || !m.name || typeof m.voice !== "string" || !isVoice(m.voice)) return null;
  return {
    key: m.key.slice(0, 200),
    name: m.name.slice(0, 200),
    ...(typeof m.entityId === "string" && m.entityId ? { entityId: m.entityId } : {}),
    gender: GENDERS.includes(m.gender!) ? m.gender! : "unknown",
    age: AGES.includes(m.age!) ? m.age! : "unknown",
    voice: m.voice,
    pitch: Number.isFinite(m.pitch) ? Math.max(-50, Math.min(50, Math.round(m.pitch!))) : 0,
    pinned: m.pinned === true,
  };
}

export function registerSpeech(ctx: AreaContext, opts: { audioDir?: string } = {}): void {
  const report = runMigrations(ctx.db, [{ area: "speech", migrations: speechMigrations }]);
  if (report.errors.length) console.error("[speech] migrations failed", report.errors);
  registerPaidVoices(ctx, opts.audioDir);

  const ai = peekAIRuntime();
  if (ai && !ai.registry.has(speakersTask.id)) ai.registry.register(speakersTask);

  ctx.handle("book:cast:list", (_m, filePath) => listCast(ctx.db, filePathArg(filePath)));
  ctx.handle("book:cast:save", (_m, filePath, members) =>
    saveCast(ctx.db, filePathArg(filePath), (Array.isArray(members) ? members : []).map(memberArg).filter((m): m is CastMember => !!m)),
  );
}
