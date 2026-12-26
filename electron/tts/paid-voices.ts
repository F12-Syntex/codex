/**
 * Premium read-aloud voices: OpenRouter's `/audio/speech`, and Google directly (`google-voices.ts`).
 *
 * - OpenRouter's catalog comes from `GET /models?output_modalities=speech` (no key needed), so its model
 *   ids and prices are never hardcoded. Only models we can price and play are offered: they serve
 *   `/api/v1/audio/speech`, list voices, and are billed per input character (`pricing.prompt > 0`,
 *   `pricing.completion == 0`; token- or per-second-billed models would make the estimate wrong).
 * - Every clip ends up as mp3 bytes; no service gives word timings.
 * - Nothing is paid for twice: clips are looked up in memory, then in the saved audio on disk
 *   (`audio-store.ts`), and two requests for the same passage share one call. Saved audio plays
 *   without a key, offline and over budget.
 *
 * No `electron` import: `fetch`, the keys and the budget check are injected (testable under node --test).
 */

import { OPENROUTER_BASE_URL, httpError } from "../ai/client";
import { AIError } from "../ai/errors";
import { parsePaidVoice, type PaidVoice, type PaidVoiceCatalog, type PaidVoiceModel, type VoiceService } from "../shared/tts/voices";
import type { AudioStore } from "./audio-store";
import { googleError, googleModels, googleRequest, parseGoogleReply } from "./google-voices";
import { toMp3 } from "./mp3";

export interface PaidSynthResult {
  audio: string;
  mime: string;
  wordBoundaries: [];
  /** Estimated USD for this passage (0 when it was kept from before). */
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
 * Gemini is token-billed and already excluded by price; `google-voices.ts` calls it directly.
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
      service: "openrouter",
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
  getApiKey: (service: VoiceService) => string | null;
  /** Where paid audio is kept between sessions. */
  store?: Pick<AudioStore, "get" | "put" | "touch">;
  fetch?: typeof fetch;
  baseUrl?: string;
  now?: () => number;
  /** Returns an error to refuse a paid call (e.g. daily budget reached), else null. */
  guard?: () => AIError | null;
  /** Called once per billed (non-cached) synthesis with its estimated cost. */
  onSpend?: (rec: { model: string; costUsd: number }) => void;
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
/** A longer wait than this is reported instead of kept secret behind a silent player. */
const MAX_WAIT_MS = 30_000;
const NO_KEY: Record<VoiceService, string> = {
  openrouter: "Add an OpenRouter key in Settings to use this voice",
  google: "Add a Gemini API key in Settings to use this voice",
};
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

  // LRU by insertion order; values are base64 mp3. In-flight requests are shared.
  const memory = new Map<string, string>();
  let memoryBytes = 0;
  const inflight = new Map<string, Promise<PaidSynthResult>>();

  const loadModels = async (force: boolean): Promise<PaidVoiceModel[]> => {
    if (!force && models.length && now() - loadedAt < CATALOG_TTL_MS) return models;
    if (pendingCatalog) return pendingCatalog;
    pendingCatalog = (async () => {
      try {
        const res = await doFetch(`${baseUrl}/models?output_modalities=speech`, { signal: AbortSignal.timeout(20_000) });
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

  const remember = (key: string, audio: string) => {
    memory.set(key, audio);
    memoryBytes += audio.length;
    while (memoryBytes > maxBytes && memory.size > 1) {
      const [oldKey, old] = memory.entries().next().value as [string, string];
      memory.delete(oldKey);
      memoryBytes -= old.length;
    }
  };

  /** One HTTP call. The timeout covers the body too. */
  const call = async <T>(url: string, init: RequestInit, read: (res: Response) => Promise<T>): Promise<T> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 90_000);
    try {
      return await read(await doFetch(url, { ...init, signal: ctrl.signal }));
    } catch (err) {
      if (err instanceof AIError) throw err;
      if (ctrl.signal.aborted) throw new AIError("timeout", "The voice took too long to answer");
      throw new AIError("network", "Couldn't reach the voice service. Check your connection.", { cause: err });
    } finally {
      clearTimeout(timer);
    }
  };

  // Billed once audio comes back, playable or not.
  const spend = (model: string, costUsd: number) => {
    try { opts.onSpend?.({ model, costUsd }); } catch { /* usage log is best-effort */ }
  };

  const fromOpenRouter = async ({ model, voice }: PaidVoice, text: string, apiKey: string) => {
    const info = (await loadModels(false)).find((m) => m.id === model);
    // Unknown to the catalog (offline / delisted): still try, logged at $0.
    const costUsd = text.length * (info?.usdPerChar ?? 0);
    const init: RequestInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://github.com/F12-Syntex/codex",
        "X-Title": "Codex",
      },
      // No `speed`: some providers reject non-default values; the renderer sets playbackRate.
      body: JSON.stringify({ model, input: text, voice, response_format: "mp3" }),
    };
    return call(`${baseUrl}/audio/speech`, init, async (res) => {
      if (!res.ok) throw httpError(res.status, await res.text().catch(() => ""), res.headers, now());
      const mime = (res.headers.get("content-type") ?? "audio/mpeg").split(";")[0].trim().toLowerCase() || "audio/mpeg";
      if (mime.includes("json")) throw httpError(500, await res.text(), res.headers, now());
      const audio = Buffer.from(await res.arrayBuffer());
      if (!audio.length) throw new AIError("server", "The voice service returned no audio");
      spend(model, costUsd);
      if (!PLAYABLE_MIME.has(mime)) {
        throw new AIError("bad_request", `This voice returned ${mime} audio, which can't be played. Try another voice.`, { retryable: false });
      }
      return { audio, costUsd };
    });
  };

  const fromGoogle = async ({ model, voice }: PaidVoice, text: string, apiKey: string) => {
    const { url, init } = googleRequest(model, voice, text, apiKey);
    const { pcm, costUsd } = await call(url, init, async (res) => {
      if (!res.ok) throw googleError(res.status, await res.text().catch(() => ""), now());
      return parseGoogleReply(await res.json(), model, text, now(), (usd) => spend(model, usd));
    });
    return { audio: await toMp3(pcm), costUsd };
  };

  const request = async (v: PaidVoice, text: string) => {
    for (let attempt = 0; ; attempt++) {
      const refused = opts.guard?.();
      if (refused) throw refused;
      const apiKey = opts.getApiKey(v.service);
      if (!apiKey) throw new AIError("no_api_key", NO_KEY[v.service]);
      try {
        return await (v.service === "google" ? fromGoogle : fromOpenRouter)(v, text, apiKey);
      } catch (err) {
        if (!(err instanceof AIError) || !err.retryable || attempt >= MAX_RETRIES) throw err;
        const wait = err.retryAt ? Math.max(0, err.retryAt - now()) : 1000 * 2 ** attempt;
        if (wait > MAX_WAIT_MS) throw err;
        await sleep(wait);
      }
    }
  };

  const kept = (audio: string): PaidSynthResult => ({ audio, mime: "audio/mpeg", wordBoundaries: [], costUsd: 0, cached: true });

  const load = async (key: string, voiceId: string, v: PaidVoice, text: string): Promise<PaidSynthResult> => {
    const saved = await opts.store?.get(voiceId, text).catch(() => null);
    if (saved) {
      const audio = saved.toString("base64");
      remember(key, audio);
      return kept(audio);
    }
    const r = await request(v, text);
    const audio = r.audio.toString("base64");
    remember(key, audio);
    // A full or read-only disk must not stop the reading.
    await opts.store?.put(voiceId, text, r.audio).catch((err) => console.warn("[voices] audio not saved", err));
    return { ...kept(audio), costUsd: r.costUsd, cached: false };
  };

  return {
    async catalog(force = false) {
      return {
        keys: { openrouter: !!opts.getApiKey("openrouter"), google: !!opts.getApiKey("google") },
        models: [...googleModels(now()), ...(await loadModels(force))],
      };
    },

    async synthesize(voiceId, text) {
      const v = parsePaidVoice(voiceId);
      if (!v) throw new AIError("bad_request", `Unknown premium voice: ${voiceId}`, { retryable: false });
      const key = `${voiceId}\u0000${text}`;

      const hit = memory.get(key);
      if (hit !== undefined) {
        memory.delete(key); // refresh LRU position
        memory.set(key, hit);
        try { opts.store?.touch(voiceId, text); } catch { /* only its place in line */ }
        return kept(hit);
      }
      const running = inflight.get(key);
      if (running) return running.then((r) => kept(r.audio));

      const p = load(key, voiceId, v, text);
      inflight.set(key, p);
      try {
        return await p;
      } finally {
        inflight.delete(key);
      }
    },
  };
}
