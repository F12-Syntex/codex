/**
 * Premium voice ids and display helpers. PURE: shared by main (`electron/tts/`) and the reader (voice
 * picker, per-chapter cost, casting).
 *
 * Ids are `<service>|<model>|<voice>`; `|` never appears in a model or voice id (both may contain `/`
 * and `:`). `openrouter` voices are paid with the OpenRouter key, `google` ones with the reader's own
 * Gemini API key. Edge voices keep their plain short names and are free.
 */

export type VoiceService = "openrouter" | "google";
const SERVICES: readonly VoiceService[] = ["openrouter", "google"];

/** Read when a premium voice can't read a line (Codex's default narrator). */
export const FREE_VOICE = "en-US-ChristopherNeural";

export interface PaidVoice {
  service: VoiceService;
  model: string;
  voice: string;
}

export interface PaidVoiceModel {
  service: VoiceService;
  id: string;
  /** "ElevenLabs: Eleven v3" → name "Eleven v3", provider "ElevenLabs". */
  name: string;
  provider: string;
  description: string;
  /** USD per character read. An estimate for Google, which bills by the second. */
  usdPerChar: number;
  voices: string[];
}

export interface PaidVoiceCatalog {
  /** Which services have a key saved. */
  keys: Record<VoiceService, boolean>;
  models: PaidVoiceModel[];
}

/** Premium audio kept on this computer. */
export interface SavedAudio {
  bytes: number;
  clips: number;
  /** Null: no limit. */
  limitMb: number | null;
}

/** `ai:voices:*` channels. */
export interface PaidVoiceRpcMap {
  "ai:voices:list": (refresh?: boolean) => PaidVoiceCatalog;
  "ai:voices:saved": () => SavedAudio;
  "ai:voices:saved:limit": (mb: number | null) => SavedAudio;
  "ai:voices:saved:clear": () => SavedAudio;
}

export function paidVoiceId(service: VoiceService, model: string, voice: string): string {
  return `${service}|${model}|${voice}`;
}

export function parsePaidVoice(id: string | undefined | null): PaidVoice | null {
  const parts = (id ?? "").split("|");
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
  const service = SERVICES.find((s) => s === parts[0]);
  return service ? { service, model: parts[1], voice: parts[2] } : null;
}

export function isPaidVoice(id: string | undefined | null): boolean {
  return parsePaidVoice(id) !== null;
}

/** Language and accent a voice speaks. Premium voices that don't say are taken as American English. */
export function voiceLocale(id: string): string {
  const paid = parsePaidVoice(id);
  if (!paid) return id.split("-").slice(0, 2).join("-");
  return paidVoiceLabel(paid.voice).locale ?? "en-US";
}

/** Long enough for any normal paragraph, short enough for every premium model's own limit. */
export const MAX_CLIP_CHARS = 2500;

/** Cut `[start, end)` of `text` into pieces of at most `max`, after a sentence or else a word. */
export function splitForSpeech(text: string, start: number, end: number, max = MAX_CLIP_CHARS): [number, number][] {
  const out: [number, number][] = [];
  let at = start;
  while (end - at > max) {
    const piece = text.slice(at, at + max);
    let cut = -1;
    for (const m of piece.matchAll(/[.!?…。！？]["'”’»)\]]*\s*/gu)) cut = m.index + m[0].length;
    if (cut < max / 2) cut = piece.lastIndexOf(" ") + 1;
    if (cut < max / 2) cut = max;
    out.push([at, at + cut]);
    at += cut;
  }
  if (end > at) out.push([at, end]);
  return out;
}

/**
 * Human label for a provider voice id: "en-US-Harper:MAI-Voice-2.1" → { name: "Harper", locale: "en-US" },
 * "aura-2-agathe-fr" → { "Agathe", "fr" }, "English_expressive_narrator" → { "Expressive narrator", "en" },
 * "af_heart" → { "Heart", "en-US" }. Language codes found in the id are returned as `locale`.
 */
export function paidVoiceLabel(raw: string): { name: string; locale?: string } {
  let s = raw.split(":")[0];
  let locale: string | undefined;
  const take = (re: RegExp, code?: (m: RegExpExecArray) => string) => {
    const m = re.exec(s);
    if (!m) return;
    locale ??= code ? code(m) : m[1];
    s = s.slice(0, m.index) + s.slice(m.index + m[0].length);
  };
  take(/^([a-z]{2}-[A-Z]{2})[-_]/); // MAI: en-US-Harper
  s = s.replace(/^(aura-2|flux|aai)-/i, "");
  take(/^(English)_/, () => "en"); // MiniMax: English_expressive_narrator
  take(/^([ab])[fm]_/, (m) => (m[1] === "a" ? "en-US" : "en-GB")); // Kokoro: af_heart, bm_george
  take(/^(en|fr|es|de|it|pt|nl|ja|zh|ko|hi|ar)_/); // Voxtral: en_paul_sad
  take(/-(en|es|fr|de|it|ja|nl|pt|zh)$/i, (m) => m[1].toLowerCase()); // Deepgram: aura-2-agathe-fr
  s = s
    .replace(/_32$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!s) s = raw;
  return { name: s.charAt(0).toUpperCase() + s.slice(1), locale };
}

/** What to call any voice: "Christopher", "Heart", "Kore". */
export function voiceName(id: string): string {
  const paid = parsePaidVoice(id);
  if (paid) return paidVoiceLabel(paid.voice).name;
  return id.split("-").pop()?.replace("Neural", "") || id;
}

/** Readable price: "$0.012", "$1.60", "<$0.001". */
export function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0";
  if (usd < 0.001) return "<$0.001";
  if (usd < 0.1) return `$${usd.toFixed(3)}`;
  if (usd < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd)}`;
}
