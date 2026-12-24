/**
 * Google's Gemini voices, called directly with the reader's own Gemini API key, so credits that come
 * with a Google plan pay for them.
 *
 * - `models/<model>:generateContent` with AUDIO output (ai.google.dev/gemini-api/docs/speech-generation).
 *   The text goes in as the transcript to read; no style is set, so nothing but the book is spoken.
 * - Google bills tokens: text in, and 25 tokens per second of audio out. Prices are Google's published
 *   ones (ai.google.dev/gemini-api/docs/pricing, read 2026-12-24); there is no price list to fetch.
 * - Audio comes back uncompressed; `mp3.ts` makes it ten times smaller before it is kept.
 */

import { AIError } from "../ai/errors";
import type { PaidVoiceModel } from "../shared/tts/voices";
import { pcmFrom, type Pcm } from "./mp3";

export const GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

interface GoogleModel {
  id: string;
  name: string;
  description: string;
  /** USD per million tokens until `PRICE_CHANGE`; both double then. */
  textIn: number;
  audioOut: number;
}

const PRICE_CHANGE = Date.UTC(2027, 0, 1);
const MODELS: readonly GoogleModel[] = [
  { id: "gemini-3.8-flash-lite-tts", name: "Gemini 3.8 Flash-Lite", description: "The cheaper one", textIn: 0.5, audioOut: 6 },
  { id: "gemini-3.8-flash-tts", name: "Gemini 3.8 Flash", description: "More expressive", textIn: 0.5, audioOut: 9 },
];

export const GOOGLE_VOICES = [
  "Charon", "Kore", "Sulafat", "Puck", "Achernar", "Achird", "Algenib", "Algieba", "Alnilam", "Aoede",
  "Autonoe", "Callirrhoe", "Despina", "Enceladus", "Erinome", "Fenrir", "Gacrux", "Iapetus", "Laomedeia",
  "Leda", "Orus", "Pulcherrima", "Rasalgethi", "Sadachbia", "Sadaltager", "Schedar", "Umbriel",
  "Vindemiatrix", "Zephyr", "Zubenelgenubi",
];

/** Read-aloud pace and text density used for estimates; the bill uses the tokens Google reports. */
const CHARS_PER_SECOND = 15;
const AUDIO_TOKENS_PER_SECOND = 25;
const TOKENS_PER_CHAR = 0.25;

function prices(m: GoogleModel, now: number) {
  const x = (now >= PRICE_CHANGE ? 2 : 1) / 1_000_000;
  return { textIn: m.textIn * x, audioOut: m.audioOut * x };
}

export function googleModels(now: number): PaidVoiceModel[] {
  return MODELS.map((m) => {
    const p = prices(m, now);
    return {
      service: "google",
      id: m.id,
      name: m.name,
      provider: "Google",
      description: m.description,
      usdPerChar: TOKENS_PER_CHAR * p.textIn + (AUDIO_TOKENS_PER_SECOND / CHARS_PER_SECOND) * p.audioOut,
      voices: [...GOOGLE_VOICES],
    };
  });
}

interface GoogleReply {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

const BLOCKED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION", "SPII"]);

export function googleRequest(model: string, voice: string, text: string, apiKey: string): { url: string; init: RequestInit } {
  return {
    url: `${GOOGLE_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { voice } } },
      }),
    },
  };
}

/** What a reply with audio cost: Google's own count, else an estimate from the length. */
function costOf(r: GoogleReply, model: string, text: string, seconds: number, now: number): number {
  const m = MODELS.find((x) => x.id === model);
  if (!m) return 0;
  const p = prices(m, now);
  const tokensIn = r.usageMetadata?.promptTokenCount ?? text.length * TOKENS_PER_CHAR;
  const tokensOut = r.usageMetadata?.candidatesTokenCount ?? seconds * AUDIO_TOKENS_PER_SECOND;
  return tokensIn * p.textIn + tokensOut * p.audioOut;
}

/**
 * The audio of a reply and what it cost. Throws when there is none, or only part of it.
 * `bill` hears the cost of any audio made, also when it is then rejected: Google charges for it.
 */
export function parseGoogleReply(json: unknown, model: string, text: string, now: number, bill?: (costUsd: number) => void): { pcm: Pcm; costUsd: number } {
  const r = (json ?? {}) as GoogleReply;
  const c = r.candidates?.[0];
  const parts = (c?.content?.parts ?? []).flatMap((p) => (p.inlineData?.data ? [p.inlineData] : []));
  let pcm: Pcm | null = null;
  let undecodable: unknown;
  let costUsd = 0;
  if (parts.length) {
    try {
      pcm = pcmFrom(Buffer.concat(parts.map((p) => Buffer.from(p.data!, "base64"))), parts[0].mimeType ?? "");
    } catch (err) {
      undecodable = err;
    }
    costUsd = costOf(r, model, text, pcm ? pcm.samples.length / pcm.sampleRate : 0, now);
    bill?.(costUsd);
  }
  if (r.promptFeedback?.blockReason || BLOCKED.has(c?.finishReason ?? "")) {
    throw new AIError("content_filtered", "Google won't read this passage aloud", { retryable: false });
  }
  if (!parts.length) throw new AIError("server", "Google returned no audio");
  // Cut off: half a passage must not be kept as if it were all of it.
  if (c?.finishReason === "MAX_TOKENS") throw new AIError("truncated", "Google stopped partway through this passage", { retryable: false });
  if (!pcm) throw undecodable;
  return { pcm, costUsd };
}

interface GoogleErrorBody {
  error?: { message?: string; status?: string; details?: { reason?: string; retryDelay?: string; violations?: { quotaId?: string }[] }[] };
}

/** Google's errors as `AIError`s: a bad key is a 400 there, and the wait after a 429 is in the body. */
export function googleError(status: number, body: string, now: number): AIError {
  let e: GoogleErrorBody["error"];
  try { e = (JSON.parse(body) as GoogleErrorBody).error; } catch { /* not JSON */ }
  const details = e?.details ?? [];
  const message = (e?.message || `HTTP ${status}`).slice(0, 300);
  if (status === 401 || details.some((d) => /^API_KEY/.test(d.reason ?? ""))) {
    return new AIError("auth", "Google rejected your Gemini API key. Check it in Settings.", { status });
  }
  if (status === 403) return new AIError("auth", `Google refused the request: ${message}`, { status });
  if (status === 404) return new AIError("model_unavailable", "Google no longer offers this voice model. Choose another voice.", { status });
  if (status === 429) {
    const daily = details.some((d) => d.violations?.some((v) => /PerDay/i.test(v.quotaId ?? "")));
    if (daily) return new AIError("rate_limited", "You've used today's Google voice allowance. It starts again tomorrow.", { status, retryable: false });
    const seconds = parseFloat(details.find((d) => d.retryDelay)?.retryDelay ?? "");
    return new AIError("rate_limited", "Google's limit for voices was reached. Wait a minute, or choose another voice.", {
      status, ...(Number.isFinite(seconds) && { retryAt: now + seconds * 1000 }),
    });
  }
  if (status >= 500) return new AIError("server", "Google's voices aren't answering right now", { status });
  return new AIError("bad_request", `Google couldn't read this: ${message}`, { status });
}

/** Ask Google about one of the voice models: free, and proves that the key works. */
export async function testGoogleKey(apiKey: string | null, doFetch: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  if (!apiKey) return { ok: false, error: "No key saved" };
  try {
    const res = await doFetch(`${GOOGLE_BASE_URL}/models/${MODELS[0].id}`, { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(20_000) });
    return res.ok ? { ok: true } : { ok: false, error: googleError(res.status, await res.text(), Date.now()).message };
  } catch {
    return { ok: false, error: "Couldn't reach Google. Check your connection." };
  }
}
