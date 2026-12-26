/**
 * Free premium-voice previews. PURE: shared by the dev-only generator (`electron/tts/voice-previews.ts`)
 * and the reader's voice picker.
 *
 * Each premium voice (exact model + voice) gets one short clip, generated once with the developer's
 * key and shipped under `public/voice-previews/`. Hearing a voice in the picker then costs nothing.
 * Voices added to OpenRouter's catalog after the last generation simply have no clip.
 */

import { paidVoiceLabel } from "./voices";

/** URL path (served from `public/`) and repo folder of the clips. */
export const VOICE_PREVIEW_DIR = "voice-previews";
export const VOICE_PREVIEW_MANIFEST = "manifest.json";

export interface VoicePreviewManifest {
  version: 1;
  /** ISO time of the last generation run. */
  generatedAt: string;
  /** `${model}|${voice}` → file name inside `voice-previews/`. */
  clips: Record<string, string>;
}

export function previewKey(model: string, voice: string): string {
  return `${model}|${voice}`;
}

/** 32-bit FNV-1a, hex. Keeps file names unique after slugging. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "x";

/** File-system-safe clip name (ids hold `/` and `:`, which Windows rejects). */
export function previewFileName(model: string, voice: string): string {
  return `${slug(model)}--${slug(voice)}-${fnv1a(previewKey(model, voice))}.mp3`;
}

/**
 * Kokoro ids start with a language letter + gender: af_heart (US English), jf_alpha (Japanese),
 * zf_xiaobei (Mandarin), ef_dora (Spanish)… `paidVoiceLabel` only knows the English ones.
 */
const KOKORO_LANG: Record<string, string> = { a: "en", b: "en", j: "ja", z: "zh", e: "es", f: "fr", h: "hi", i: "it", p: "pt" };

/** Two-letter language a voice speaks, best effort ("en" when unknown). */
export function previewLanguage(model: string, voice: string): string {
  const locale = paidVoiceLabel(voice).locale;
  if (locale) return locale.split("-")[0].toLowerCase();
  if (model.startsWith("hexgrad/kokoro")) {
    const m = /^([a-z])[fm]_/.exec(voice);
    if (m && KOKORO_LANG[m[1]]) return KOKORO_LANG[m[1]];
  }
  return "en";
}

/** One short, gender-neutral line per language: "Hello. This is how your books will sound in this voice." */
const SAMPLE_TEXT: Record<string, string> = {
  en: "Hello. This is how your books will sound in this voice.",
  fr: "Bonjour. Voici comment vos livres sonneront avec cette voix.",
  es: "Hola. Así sonarán tus libros con esta voz.",
  de: "Hallo. So klingen deine Bücher mit dieser Stimme.",
  it: "Ciao. Ecco come suoneranno i tuoi libri con questa voce.",
  pt: "Olá. É assim que os seus livros vão soar com esta voz.",
  nl: "Hallo. Zo klinken je boeken met deze stem.",
  cs: "Dobrý den. Takhle budou vaše knihy znít tímto hlasem.",
  da: "Hej. Sådan kommer dine bøger til at lyde med denne stemme.",
  sv: "Hej. Så här kommer dina böcker att låta med den här rösten.",
  nb: "Hei. Slik vil bøkene dine høres ut med denne stemmen.",
  fi: "Hei. Tältä kirjasi kuulostavat tällä äänellä.",
  pl: "Cześć. Tak będą brzmieć twoje książki tym głosem.",
  hu: "Szia. Így fognak szólni a könyveid ezen a hangon.",
  ro: "Bună. Așa vor suna cărțile tale cu această voce.",
  ru: "Здравствуйте. Так будут звучать ваши книги этим голосом.",
  tr: "Merhaba. Kitaplarınız bu sesle böyle duyulacak.",
  id: "Halo. Beginilah buku Anda akan terdengar dengan suara ini.",
  vi: "Xin chào. Sách của bạn sẽ nghe như thế này với giọng đọc này.",
  th: "สวัสดี นี่คือเสียงที่จะอ่านหนังสือของคุณ",
  hi: "नमस्ते। इस आवाज़ में आपकी किताबें ऐसी सुनाई देंगी।",
  zh: "你好。用这个声音朗读，你的书听起来就是这样。",
  ja: "こんにちは。この声で、あなたの本はこのように読み上げられます。",
  ko: "안녕하세요. 이 목소리로 책을 읽으면 이렇게 들립니다.",
  ar: "مرحبًا. هكذا ستبدو كتبك بهذا الصوت.",
};

export function previewSampleText(model: string, voice: string): string {
  return SAMPLE_TEXT[previewLanguage(model, voice)] ?? SAMPLE_TEXT.en;
}
