/**
 * Premium voice ids and display helpers. PURE: shared by main (`electron/tts/paid-voices.ts`) and
 * the reader (voice picker, per-chapter cost).
 *
 * Voice ids are `openrouter|<model>|<voice>`; `|` never appears in OpenRouter model or voice ids
 * (both may contain `/` and `:`). Edge voices keep their plain short names.
 */

export const PAID_VOICE_PREFIX = "openrouter|";

export function isPaidVoice(voice: string | undefined | null): boolean {
  return !!voice && voice.startsWith(PAID_VOICE_PREFIX);
}

export function paidVoiceId(model: string, voice: string): string {
  return `${PAID_VOICE_PREFIX}${model}|${voice}`;
}

export function parsePaidVoice(voice: string): { model: string; voice: string } | null {
  if (!isPaidVoice(voice)) return null;
  const rest = voice.slice(PAID_VOICE_PREFIX.length);
  const i = rest.indexOf("|");
  if (i <= 0 || i === rest.length - 1) return null;
  return { model: rest.slice(0, i), voice: rest.slice(i + 1) };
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

/** Readable price: "$0.012", "$1.60", "<$0.001". */
export function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0";
  if (usd < 0.001) return "<$0.001";
  if (usd < 0.1) return `$${usd.toFixed(3)}`;
  if (usd < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd)}`;
}

/** Price per million characters, as providers quote it: "$80 / 1M chars". */
export function formatPerMillionChars(usdPerChar: number): string {
  const perM = usdPerChar * 1_000_000;
  const n = perM >= 10 ? Math.round(perM).toString() : perM >= 1 ? perM.toFixed(1).replace(/\.0$/, "") : perM.toFixed(2);
  return `$${n} / 1M chars`;
}
