/** Premium voices as the app uses them: the saved keys, the daily AI budget, the usage log and the kept audio. */

import { getAIRuntime } from "../ai/runtime";
import { AIError } from "../ai/errors";
import { startOfDay } from "../ai/usage";
import type { AreaContext } from "../ipc/context";
import { createAudioStore } from "./audio-store";
import { createPaidVoices, type PaidVoices } from "./paid-voices";

let voices: PaidVoices | null = null;

/** Set up by `registerPaidVoices`. */
export function getPaidVoices(): PaidVoices {
  if (!voices) throw new Error("getPaidVoices() called before registerAll()");
  return voices;
}

/** `audioDir` omitted (tests): paid audio is only kept in memory. */
export function registerPaidVoices(ctx: AreaContext, audioDir?: string): void {
  const rt = getAIRuntime();
  const store = audioDir ? createAudioStore(ctx.db, audioDir) : null;
  voices = createPaidVoices({
    getApiKey: (service) => (service === "google" ? rt.settings.getGoogleKey() : rt.settings.getApiKey()),
    store: store ?? undefined,
    guard: () => {
      const budget = rt.settings.get().dailyBudgetUsd;
      if (!budget || rt.usage.spentSince(startOfDay(Date.now())) < budget) return null;
      return new AIError("budget_exceeded", `You've reached your daily AI budget of $${budget.toFixed(2)}. Raise it in Settings, or choose a free voice.`, { retryable: false });
    },
    onSpend: ({ model, costUsd }) => rt.usage.record({
      ts: Date.now(),
      jobId: `tts-${Date.now().toString(36)}`,
      task: "tts.speak",
      usage: { model, promptTokens: 0, completionTokens: 0, costUsd },
      outcome: "ok",
    }),
  });

  const none = { bytes: 0, clips: 0, limitMb: null };
  ctx.handle("ai:voices:list", (_meta, refresh) => getPaidVoices().catalog(refresh === true));
  ctx.handle("ai:voices:saved", () => store?.stats() ?? none);
  ctx.handle("ai:voices:saved:limit", (_meta, mb) => {
    if (mb !== null && !(typeof mb === "number" && Number.isFinite(mb) && mb >= 100)) throw new Error("ai:voices:saved:limit: megabytes or null");
    return store?.setLimit(mb) ?? none;
  });
  ctx.handle("ai:voices:saved:clear", () => store?.clear() ?? none);
  void store?.tidy().catch((err) => console.warn("[voices] saved audio not checked", err));
}

/** One passage in a premium voice. Errors come back as data: IPC would flatten them into a string. */
export async function speakPaid(voiceId: string, text: string) {
  try {
    return await getPaidVoices().synthesize(voiceId, text);
  } catch (err) {
    const e = err instanceof AIError ? err : new AIError("unknown", err instanceof Error ? err.message : String(err));
    return { error: { code: e.code, message: e.message } };
  }
}
