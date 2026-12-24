/**
 * Casting: gives each speaker a voice, and turns a paragraph into clips to synthesize.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { isPaidVoice, voiceLocale } from "../tts/voices";
import { matchRoster, nameKey } from "./dialogue";
import type { CastMember, DialogueSpan, LineSpeaker, RosterEntry, SpeakerProfile, SpeechClip, VoiceAge, VoiceGender } from "./types";

export interface VoiceOption {
  shortName: string;
  gender: string;
  locale: string;
}

/** The person behind a voice: "en-US-AndrewMultilingualNeural" and "en-US-AndrewNeural" are one. */
export function voicePerson(shortName: string): string {
  if (isPaidVoice(shortName)) return shortName;
  return (shortName.split("-").pop() ?? shortName).replace(/(Multilingual)?Neural$/, "").toLowerCase();
}

/** Edge voices that sound like children. */
const CHILD_VOICES = new Set(["ana", "maisie", "yunxia"]);
/** Shifts that keep two characters sharing a voice apart. */
const PITCH_STEPS = [0, -14, 14, -26, 26];
const AGE_PITCH: Record<VoiceAge, number> = { child: 24, teen: 6, adult: 0, elderly: -10, unknown: 0 };

function candidates(gender: VoiceGender, voices: readonly VoiceOption[], narrator: string): VoiceOption[] {
  const locale = voices.find((v) => v.shortName === narrator)?.locale ?? voiceLocale(narrator);
  const lang = locale.split("-")[0];
  const seen = new Set([voicePerson(narrator)]);
  const pool = voices
    .filter((v) => v.locale.split("-")[0] === lang)
    // The narrator's own accent first, so the main characters get it.
    .sort((a, b) => Number(b.locale === locale) - Number(a.locale === locale))
    .filter((v) => {
      const p = voicePerson(v.shortName);
      if (seen.has(p) || CHILD_VOICES.has(p)) return false;
      seen.add(p);
      return true;
    });
  const of = (g: string) => pool.filter((v) => v.gender.toLowerCase() === g);
  if (gender === "female" || gender === "male") return of(gender);
  const [f, m] = [of("female"), of("male")];
  return Array.from({ length: Math.max(f.length, m.length) }, (_, i) => [f[i], m[i]]).flat().filter(Boolean);
}

/** A voice for a new character that nobody in `cast` has yet, for as long as there are any left. */
export function pickVoice(
  who: { gender: VoiceGender; age: VoiceAge },
  voices: readonly VoiceOption[],
  narrator: string,
  cast: readonly Pick<CastMember, "voice" | "pitch">[],
): { voice: string; pitch: number } {
  const taken = new Set(cast.map((c) => `${c.voice}|${c.pitch}`));
  const lang = voiceLocale(narrator).split("-")[0];
  const kids = who.age === "child"
    ? voices.filter((v) => v.locale.split("-")[0] === lang && CHILD_VOICES.has(voicePerson(v.shortName)) && v.shortName !== narrator)
    : [];
  const options = [
    { pool: kids, base: 0 },
    { pool: candidates(who.gender, voices, narrator), base: AGE_PITCH[who.age] },
  ];
  // Every person at their natural pitch before anyone is reused with a shifted one.
  for (const { pool, base } of options) {
    const used = new Set(cast.map((c) => c.voice));
    const fresh = pool.find((v) => !used.has(v.shortName));
    if (fresh) return { voice: fresh.shortName, pitch: base };
  }
  for (const { pool, base } of options) {
    for (const step of PITCH_STEPS) {
      const v = pool.find((o) => !taken.has(`${o.shortName}|${base + step}`));
      if (v) return { voice: v.shortName, pitch: base + step };
    }
  }
  const any = options.flatMap((o) => o.pool);
  if (any.length === 0) return { voice: narrator, pitch: AGE_PITCH[who.age] };
  return { voice: any[cast.length % any.length].shortName, pitch: AGE_PITCH[who.age] };
}

/** The cast row of a speaker, by wiki entry or by any of its names. */
export function findMember(name: string, cast: readonly CastMember[], roster: readonly RosterEntry[]): CastMember | null {
  const entry = matchRoster(name, roster);
  if (entry) {
    const byId = cast.find((c) => c.entityId === entry.id);
    if (byId) return byId;
  }
  const keys = new Set([nameKey(name), ...(entry?.names ?? []).map(nameKey)]);
  return cast.find((c) => keys.has(c.key)) ?? null;
}

const known = <T extends string>(a: T, b: T): T => (a !== "unknown" ? a : b);

/**
 * Add the speakers nobody has cast yet, and re-cast unpinned ones that clash with a newly chosen
 * narrator or whose gender has only just become known. Returns the changed rows only.
 */
export function castSpeakers(
  speakers: readonly SpeakerProfile[],
  cast: readonly CastMember[],
  opts: { roster: readonly RosterEntry[]; voices: readonly VoiceOption[]; narrator: string },
): CastMember[] {
  if (opts.voices.length === 0) return [];
  const all = [...cast];
  const changed = new Map<string, CastMember>();
  const put = (m: CastMember) => {
    const i = all.findIndex((c) => c.key === m.key);
    if (i >= 0) all[i] = m;
    else all.push(m);
    changed.set(m.key, m);
  };
  for (const s of speakers) {
    const entry = matchRoster(s.name, opts.roster);
    const cur = findMember(s.name, all, opts.roster);
    if (!cur) {
      const name = entry?.names[0] ?? s.name.trim();
      const key = nameKey(name);
      if (!key) continue;
      const row: CastMember = { key, name, gender: s.gender, age: s.age, ...pickVoice(s, opts.voices, opts.narrator, all), pinned: false };
      if (entry) row.entityId = entry.id;
      put(row);
      continue;
    }
    const gender = known(cur.gender, s.gender);
    const age = known(cur.age, s.age);
    const entityId = cur.entityId ?? entry?.id;
    const learned = cur.gender === "unknown" && (gender === "female" || gender === "male");
    const wrong = learned && opts.voices.find((v) => v.shortName === cur.voice)?.gender.toLowerCase() !== gender;
    const clash = voicePerson(cur.voice) === voicePerson(opts.narrator);
    const next: CastMember = { ...cur, gender, age };
    if (entityId) next.entityId = entityId;
    if (!cur.pinned && (wrong || clash)) {
      Object.assign(next, pickVoice(next, opts.voices, opts.narrator, all.filter((c) => c.key !== cur.key)));
    }
    if (JSON.stringify(next) !== JSON.stringify(cur)) put(next);
  }
  return [...changed.values()];
}

const speakable = (t: string) => /[\p{L}\p{N}]/u.test(t);

/**
 * Clips for one paragraph. `lines[i]` is the speaker of its i-th quote. Neighbours in the same
 * voice are read in one go, and stray punctuation joins the clip next to it.
 */
export function planClips(
  text: string,
  spans: readonly DialogueSpan[],
  lines: readonly LineSpeaker[],
  narrator: string,
  memberOf: (name: string) => CastMember | null,
): SpeechClip[] {
  const out: SpeechClip[] = [];
  let q = 0;
  for (const s of spans) {
    const name = s.quote ? lines[q++] : null;
    const m = name ? memberOf(name) : null;
    const last = out[out.length - 1];
    if (!speakable(text.slice(s.start, s.end))) {
      if (last) last.end = s.end;
      continue;
    }
    const voice = m?.voice ?? narrator;
    const pitch = m?.pitch ?? 0;
    const speaker = m?.key ?? null;
    if (last && last.voice === voice && last.pitch === pitch && last.speaker === speaker) last.end = s.end;
    else out.push({ start: last ? s.start : 0, end: s.end, voice, pitch, speaker });
  }
  return out;
}

// ── Gender and age from the wiki ────────────────────────────────────────────

const GENDERS = new Set<string>(["female", "male", "nonbinary"]);
const AGES = new Set<string>(["child", "teen", "adult", "elderly"]);

/** Read a wiki entry: its "gender" / "age" facts, else the pronouns of its description. */
export function profileFromEntity(e: { shortDescription: string; details: { category: string; content: string; superseded: boolean }[] }): { gender: VoiceGender; age: VoiceAge } {
  const fact = (cat: string, allowed: Set<string>) => {
    const hit = [...e.details].reverse().find((d) => !d.superseded && d.category.toLowerCase() === cat && allowed.has(d.content.trim().toLowerCase()));
    return hit?.content.trim().toLowerCase();
  };
  const count = (re: RegExp) => (e.shortDescription.match(re) ?? []).length;
  const f = count(/\b(she|her|hers|woman|girl|daughter|mother|sister|queen|princess|wife|lady|aunt|grandmother)\b/gi);
  const m = count(/\b(he|him|his|man|boy|son|father|brother|king|prince|husband|lord|uncle|grandfather)\b/gi);
  return {
    gender: (fact("gender", GENDERS) as VoiceGender | undefined) ?? (f > m ? "female" : m > f ? "male" : "unknown"),
    age: (fact("age", AGES) as VoiceAge | undefined) ?? "unknown",
  };
}
