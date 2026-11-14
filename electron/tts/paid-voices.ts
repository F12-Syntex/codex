/**
 * Premium Read Aloud voices through OpenRouter's `/audio/speech` endpoint.
 *
 * - The catalog comes from `GET /models?output_modalities=speech` (no key needed), so model ids and
 *   prices are never hardcoded. Only models we can price and play are offered: they serve
 *   `/api/v1/audio/speech`, list voices, and are billed per input character (`pricing.prompt > 0`,
 *   `pricing.completion == 0`; token- or per-second-billed models would make the estimate wrong).
 * - Audio is requested as mp3 and returned as raw bytes; the provider gives no word timings.
 * - A byte-bounded cache keyed on model + voice + text (with in-flight sharing) means replaying,
 *   skipping back or changing speed never pays for the same paragraph twice in a session.
 *
 * No `electron` import: `fetch`, the key and the budget check are injected (testable under node --test).
 */

import { OPENROUTER_BASE_URL, httpError } from "../ai/client";
import { AIError } from "../ai/errors";
import { parsePaidVoice } from "../shared/tts/voices";

export { PAID_VOICE_PREFIX, isPaidVoice, parsePaidVoice } from "../shared/tts/voices";

export interface PaidVoiceModel {
  id: string;
  /** "ElevenLabs: Eleven v3" → name "Eleven v3", provider "ElevenLabs". */
  name: string;
  provider: string;
  description: string;
  /** USD per input character. */
  usdPerChar: number;
  voices: string[];
}

export interface PaidVoiceCatalog {
  hasKey: boolean;
  models: PaidVoiceModel[];
}

export interface PaidSynthResult {
  audio: string;
  mime: string;
  wordBoundaries: [];
  /** Estimated USD for this paragraph (0 when served from cache). */
  costUsd: number;
  cached: boolean;
}

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Families OpenRouter documents as returning only raw `pcm` (no sample rate given), so an mp3
 * request is rejected: HeyGen Voice and Gemini TTS (openrouter.ai/docs/guides/overview/multimodal/tts).
 * Gemini is token-billed and already excluded by price; listed here for completeness.
 */
const PCM_ONLY_PREFIXES = ["heygen/", "google/"];

/** Parse `/models?output_modalities=speech` into the playable, per-character-priced models. */
export function parseSpeechModels(json: unknown): PaidVoiceModel[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const out: PaidVoiceModel[] = [];
  for (const m of data as Record<string, unknown>[]) {
    const id = m?.id;
    if (typeof id !== "string" || !id || id.includes("|")) continue;
    if (PCM_ONLY_PREFIXES.some((p) => id.startsWith(p))) continue;
    const endpoints = Array.isArray(m.endpoints) ? (m.endpoints as unknown[]).map(String) : [];
    if (!endpoints.some((e) => e.endsWith("/audio/speech"))) continue;
    const voices = Array.isArray(m.supported_voices)
      ? (m.supported_voices as unknown[]).filter((v): v is string => typeof v === "string" && !!v && !v.includes("|"))
      : [];
    if (!voices.length) continue;
    const pricing = (m.pricing ?? {}) as Record<string, unknown>;
    const perChar = toNum(pricing.prompt);
    const completion = toNum(pricing.completion ?? 0);
    if (!(perChar > 0) || completion !== 0) continue;
    const full = typeof m.name === "string" && m.name ? m.name : id;
    const colon = full.indexOf(": ");
    out.push({
      id,
      name: colon > 0 ? full.slice(colon + 2) : full,
      provider: colon > 0 ? full.slice(0, colon) : id.split("/")[0],
      description: typeof m.description === "string" ? m.description : "",
      usdPerChar: perChar,
      voices,
    });
  }
  return out.sort((a, b) => a.usdPerChar - b.usdPerChar || a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name));
}

export interface PaidVoicesOptions {
  getApiKey: () => string | null;
  fetch?: typeof fetch;
  baseUrl?: string;
  now?: () => number;
  /** Returns an error to refuse a paid call (e.g. daily budget reached), else null. */
  guard?: () => AIError | null;
  /** Called once per billed (non-cached) synthesis with its estimated cost. */
  onSpend?: (rec: { model: string; chars: number; costUsd: number }) => void;
  cacheMaxBytes?: number;
  timeoutMs?: number;
  /** Backoff wait (injectable for tests). */
  sleep?: (ms: number) => Promise<void>;
}

export interface PaidVoices {
  catalog(force?: boolean): Promise<PaidVoiceCatalog>;
  synthesize(voiceId: string, text: string): Promise<PaidSynthResult>;
}

const PLAYABLE_MIME = new Set(["audio/mpeg", "audio/mp3", "audio/mpeg3"]);
/** Transient failures (rate limit, 5xx, network, timeout) get this many extra attempts. */
const MAX_RETRIES = 2;
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_CACHE_BYTES = 64 * 1024 * 1024;

export function createPaidVoices(opts: PaidVoicesOptions): PaidVoices {
  const doFetch = opts.fetch ?? fetch;
  const baseUrl = (opts.baseUrl ?? OPENROUTER_BASE_URL).replace(/\/$/, "");
  const now = opts.now ?? Date.now;
  const maxBytes = opts.cacheMaxBytes ?? DEFAULT_CACHE_BYTES;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let models: PaidVoiceModel[] = [];
  let loadedAt = 0;
  let pendingCatalog: Promise<PaidVoiceModel[]> | null = null;

  // LRU by insertion order; values are base64 audio. In-flight requests are shared.
  const audioCache = new Map<string, { audio: string; mime: string }>();
  let cacheBytes = 0;
  const inflight = new Map<string, Promise<PaidSynthResult>>();

  const loadModels = async (force: boolean): Promise<PaidVoiceModel[]> => {
    if (!force && models.length && now() - loadedAt < CATALOG_TTL_MS) return models;
    if (pendingCatalog) return pendingCatalog;
    pendingCatalog = (async () => {
      try {
        const res = await doFetch(`${baseUrl}/models?output_modalities=speech`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = parseSpeechModels(await res.json());
        if (list.length) {
          models = list;
          loadedAt = now();
        }
      } catch {
        // offline: keep whatever we had
      } finally {
        pendingCatalog = null;
      }
      return models;
    })();
    return pendingCatalog;
  };

  const remember = (key: string, value: { audio: string; mime: string }) => {
    audioCache.set(key, value);
    cacheBytes += value.audio.length;
    while (cacheBytes > maxBytes && audioCache.size > 1) {
      const [oldKey, old] = audioCache.entries().next().value as [string, { audio: string }];
      audioCache.delete(oldKey);
      cacheBytes -= old.audio.length;
    }
  };

  const request = async (model: string, voice: string, text: string, usdPerChar: number): Promise<PaidSynthResult> => {
    const guardErr = opts.guard?.();
    if (guardErr) throw guardErr;
    const apiKey = opts.getApiKey();
    if (!apiKey) throw new AIError("no_api_key", "Add an OpenRouter API key in Settings → Intelligence to use premium voices");

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 90_000);
    try {
      let res: Response;
      try {
        res = await doFetch(`${baseUrl}/audio/speech`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
            "HTTP-Referer": "https://github.com/F12-Syntex/codex",
            "X-Title": "Codex",
          },
          // No `speed`: some providers reject non-default values; the renderer sets playbackRate.
          body: JSON.stringify({ model, input: text, voice, response_format: "mp3" }),
          signal: ctrl.signal,
        });
      } catch (err) {
        if (ctrl.signal.aborted) throw new AIError("timeout", "The voice service took too long to answer");
        throw new AIError("network", `Network error: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!res.ok) {
        let body = "";
        try { body = await res.text(); } catch { /* empty */ }
        throw httpError(res.status, body, res.headers, now());
      }
      const mime = (res.headers.get("content-type") ?? "audio/mpeg").split(";")[0].trim().toLowerCase() || "audio/mpeg";
      if (mime.includes("json")) throw httpError(500, await res.text(), res.headers, now());
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!bytes.length) throw new AIError("server", "The voice service returned no audio");
      const costUsd = text.length * usdPerChar;
      // Billed once audio comes back, playable or not.
      try { opts.onSpend?.({ model, chars: text.length, costUsd }); } catch { /* usage log is best-effort */ }
      if (!PLAYABLE_MIME.has(mime)) {
        throw new AIError("bad_request", `This voice returned ${mime} audio, which can't be played. Try another voice.`, { retryable: false });
      }
      return { audio: bytes.toString("base64"), mime, wordBoundaries: [], costUsd, cached: false };
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async catalog(force = false) {
      return { hasKey: !!opts.getApiKey(), models: await loadModels(force) };
    },

    async synthesize(voiceId, text) {
      const parsed = parsePaidVoice(voiceId);
      if (!parsed) throw new AIError("bad_request", `Unknown premium voice: ${voiceId}`, { retryable: false });
      const key = `${parsed.model}\u0000${parsed.voice}\u0000${text}`;

      const hit = audioCache.get(key);
      if (hit) {
        audioCache.delete(key); // refresh LRU position
        audioCache.set(key, hit);
        return { ...hit, wordBoundaries: [], costUsd: 0, cached: true };
      }
      const running = inflight.get(key);
      if (running) return running.then((r) => ({ ...r, costUsd: 0, cached: true }));

      const p = (async () => {
        const list = await loadModels(false);
        const info = list.find((m) => m.id === parsed.model);
        // Unknown to the catalog (offline / delisted): still try, logged at $0.
        const usdPerChar = info?.usdPerChar ?? 0;
        let r: PaidSynthResult;
        for (let attempt = 0; ; attempt++) {
          try {
            r = await request(parsed.model, parsed.voice, text, usdPerChar);
            break;
          } catch (err) {
            if (!(err instanceof AIError) || !err.retryable || attempt >= MAX_RETRIES) throw err;
            const wait = err.retryAt ? Math.min(10_000, Math.max(0, err.retryAt - now())) : 1000 * 2 ** attempt;
            await sleep(wait);
          }
        }
        remember(key, { audio: r.audio, mime: r.mime });
        return r;
      })();
      inflight.set(key, p);
      try {
        return await p;
      } finally {
        inflight.delete(key);
      }
    },
  };
}
