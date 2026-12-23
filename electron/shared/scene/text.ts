/**
 * Text heuristics for the scene companion: time cues, stat lines, mood, unknown names.
 * They run on every page turn, so each is one linear pass with precompiled patterns.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { decodeEntities } from "../pipeline/html";
import type { SceneMood, ScenePara, SceneStat, SceneTimeCue } from "./types";

// ── Time cues ───────────────────────────────────────────────────────────────

const NUM = "(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|many|some|a few|a couple of|\\d+)";
const UNIT = "(?:second|minute|hour|day|night|week|month|season|year|decade|century|centurie)s?";
const SKIP_RE = new RegExp(`^(?:${NUM} (?:more )?${UNIT} (?:had )?(?:later|passed|went by)|the (?:next|following) (?:day|morning|evening|night|week|month|year))\\b`, "i");
const BACK_RE = new RegExp(`^${NUM} (?:more )?${UNIT} (?:earlier|ago|before)\\b`, "i");
const MEANWHILE_RE = /^(?:meanwhile|at the same time|elsewhere)\b/i;

/** The latest time cue that opens a paragraph on the page. */
export function findTimeCue(paras: readonly ScenePara[]): SceneTimeCue | null {
  for (let i = paras.length - 1; i >= 0; i--) {
    const { html } = paras[i];
    const text = paras[i].text.trim().replace(/^[\s*~—–\-[("“]+/, "");
    if (html.includes("ai-fmt-flashback")) return { kind: "flashback", text: BACK_RE.exec(text)?.[0] ?? "A memory" };
    const back = BACK_RE.exec(text);
    if (back) return { kind: "flashback", text: back[0] };
    const skip = SKIP_RE.exec(text);
    if (skip) return { kind: "skip", text: skip[0] };
    if (html.includes("ai-fmt-timeskip") && text && text.length <= 60) return { kind: "skip", text: text.replace(/[\s*~—–\-\])"”.]+$/, "") };
    const mean = MEANWHILE_RE.exec(text);
    if (mean) return { kind: "meanwhile", text: mean[0] };
  }
  return null;
}

// ── Stats ───────────────────────────────────────────────────────────────────

const ROW_RE = /<span class="[^"]*ai-fmt-(?:stat|window|game)-label[^"]*">([\s\S]*?)<\/span>\s*<span class="[^"]*ai-fmt-(?:stat|window|game)-value[^"]*">([\s\S]*?)<\/span>\s*(?=<|$)/g;
/** "Strength: 12", "[HP: 450/500]", "Level – 25 (+1)". The value has to start with a number. */
const LINE_RE = /^[[【<(]?\s*([A-Z][\p{L} .'’/-]{1,23}?)\s*[:：–]\s*(\+?\d[\d,./%]*(?:\s*(?:\([^)]{1,16}\)|→\s*\d[\d,./%]*|\/\s*\d[\d,]*))?)\s*[\]】>)]?$/u;
/** Clock times and references look like stats but aren't. */
const NOT_STAT = /^(?:chapter|part|volume|book|page|date|time|year|day|note)\b/i;
const GAME_RE = /ai-fmt-(?:system-msg|notification|stat-block|window|skill-activate|quest-card|game-(?:status|levelup|skill|quest|item|notice))/;
/** A whole paragraph drawn as a game card (`pipeline/game.ts`). */
const CARD_RE = /<div class="ai-fmt-game /;

const strip = (h: string) => decodeEntities(h.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

export function findStats(paras: readonly ScenePara[]): SceneStat[] {
  const rows = new Map<string, SceneStat>();
  const add = (name: string, value: string) => {
    if (!name || !value || name.length > 32 || value.length > 48 || NOT_STAT.test(name)) return;
    rows.set(name.toLowerCase(), { name, value });
  };
  for (const p of paras) {
    const before = rows.size;
    if (p.html.includes("-label")) {
      // Drop empty icon spans and the hidden colon of a game card, so the label/value pair is flat.
      const flat = p.html.replace(/<span class="ai-fmt-icon[^"]*"><\/span>|<span class="ai-fmt-game-mark">[^<]*<\/span>/g, "");
      for (const m of flat.matchAll(ROW_RE)) add(strip(m[1]), strip(m[2]));
    }
    if (rows.size > before) continue;
    for (const line of p.text.split("\n")) {
      const m = line.length <= 64 ? LINE_RE.exec(line.trim()) : null;
      if (m) add(m[1].trim(), m[2].trim());
    }
  }
  return [...rows.values()];
}

export function hasGameWindow(paras: readonly ScenePara[]): boolean {
  return paras.some((p) => GAME_RE.test(p.html));
}

// ── Mood ────────────────────────────────────────────────────────────────────

const MOOD_WORDS: Record<SceneMood, string> = {
  battle: "sword|swords|blade|blades|slash\\w*|strike|struck|parr(?:y|ied)|dodg\\w+|lunge[ds]?|attack\\w*|battle|fight\\w*|fought|enemy|enemies|clash\\w*|explo(?:de|ded|sion)\\w*|arrow|arrows|spear|spears|shield|charged|roared|wound\\w*",
  dread: "dread|terror|fear\\w*|afraid|shadow\\w*|scream\\w*|corpse\\w*|horror|trembl\\w+|shiver\\w*|darkness|whisper\\w*|creep\\w*|crept|ghost\\w*|haunt\\w*|nightmare\\w*|rotting|grave|graves|monstrous",
  sorrow: "tear|tears|wept|weep\\w*|sob|sobs|sobb\\w+|grief|griev\\w+|mourn\\w*|funeral|sorrow\\w*|loss|farewell|lonely|loneliness|ache[ds]?|heartbr\\w+|cried|buried",
  warmth: "smile[ds]?|smiling|laugh\\w*|kiss\\w*|embrace[ds]?|hug|hugged|gentl[ey]|warmth|tender\\w*|love[ds]?|lovely|cheerful\\w*|giggl\\w+|blush\\w*|grin|grinned|fond\\w*|delight\\w*",
  wonder: "wonder\\w*|star|stars|starlight|glow\\w*|shimmer\\w*|magnificent|vast|ancient|awe|marvel\\w*|breathtaking|dazzl\\w+|radian\\w+|sky|heavens?|magic\\w*|luminous|gleam\\w*",
};
const MOODS = Object.keys(MOOD_WORDS) as SceneMood[];
const MOOD_RES = MOODS.map((m) => new RegExp(`\\b(?:${MOOD_WORDS[m]})\\b`, "gi"));

/** A mood only when the page clearly has one: at least four cues, well ahead of the runner-up. */
export function findMood(paras: readonly ScenePara[]): SceneMood | null {
  const text = paras.map((p) => p.text).join("\n");
  const scores = MOOD_RES.map((re) => text.match(re)?.length ?? 0);
  let top = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[top]) top = i;
  const next = Math.max(...scores.filter((_, i) => i !== top));
  // Long spreads collect stray cues: ask for about one per 120 words as well.
  const words = text.length / 5.7;
  return scores[top] >= Math.max(4, words / 120) && scores[top] >= next * 1.5 ? MOODS[top] : null;
}

// ── Names the wiki doesn't know ─────────────────────────────────────────────

const NAME_RE = /\p{Lu}[\p{Ll}’']+(?:[ -]\p{Lu}[\p{Ll}’']+){0,2}/gu;
const COMMON = new Set((
  "i i'm i'll i've i'd god lord lady sir king queen prince princess mr mrs ms miss dr captain master father mother dad mom mum uncle aunt grandma grandpa brother sister professor doctor " +
  "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december christmas " +
  "english french german chinese japanese korean spanish russian american british european " +
  "chapter part book volume level system quest skill rank status yes no oh ah well okay ok the a an and but or if then he she it they we you his her their my your this that what who why how when where there here not nobody somebody anybody everybody someone everyone anyone none one another both all neither either each"
).split(" "));

/** Kept when a name follows ("Captain Ilse Harrow"), dropped when alone ("the Captain"). */
const TITLES = new Set("lord lady sir king queen prince princess mr mrs ms miss dr captain master father mother uncle aunt brother sister professor doctor".split(" "));

const norm = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/'s?$/, "");

const SAY = "(?:said|says|asked|asks|replied|answered|whispered|shouted|yelled|muttered|murmured|cried|called|added|snapped|growled|laughed|sighed|exclaimed|continued|spoke|declared|demanded|told)";
const SAID_AFTER = new RegExp(`^\\s+(?:\\w+ly\\s+)?${SAY}\\b`);
const SAID_BEFORE = new RegExp(`\\b${SAY}\\s+$`);
/** Words that put someone somewhere. Not "at" or "to": people are looked at and spoken to. */
const INTO_RE = /\b(?:in|into|inside|within|through|reached|entered|across|crossed|outside)\s+(?:the\s+)?$/i;

export interface SceneName {
  name: string;
  /** Null: named, but the text doesn't say what it is. */
  kind: "person" | "place" | null;
}

/**
 * Names on the page the wiki doesn't know, judged on everything read of the chapter so far (`paras`
 * up to `last`; nothing after the page is looked at). A capitalised word counts as a name when it
 * speaks, or turns up twice and either sits mid-sentence or has two words. A short form shows as the
 * full name ("Mara" → "Mara Venn") unless two names share it.
 */
export function findNames(paras: readonly ScenePara[], first: number, last: number, known: readonly string[], limit = 6): SceneName[] {
  const knownWords = new Set<string>();
  for (const k of known) for (const w of k.split(/[\s-]+/)) if (w && !TITLES.has(norm(w))) knownWords.add(norm(w));
  interface Hit { name: string; key: string; count: number; mid: boolean; said: boolean; placed: number; onPage: number }
  const seen = new Map<string, Hit>();
  for (let i = 0; i <= Math.min(last, paras.length - 1); i++) {
    const { text, html } = paras[i];
    if (CARD_RE.test(html)) continue; // "Daily Quest", "Fire Resistance": labels, not people
    for (const m of text.matchAll(NAME_RE)) {
      const words = m[0].split(" ");
      let from = m.index;
      const drop = (w: string, next: string | undefined) => COMMON.has(norm(w)) && !(next && TITLES.has(norm(w)));
      // "Then Mira" at a sentence start: the opener isn't part of the name.
      while (words.length && drop(words[0], words[1])) from += words.shift()!.length + 1;
      while (words.length && COMMON.has(norm(words[words.length - 1]))) words.pop();
      const name = words.join(" ").replace(/[’']s?$/, "");
      if (name.length < 3 || words.some((w) => knownWords.has(norm(w)))) continue;
      const lead = text.slice(Math.max(0, from - 32), from);
      const before = lead.trimEnd();
      const key = norm(name);
      const hit = seen.get(key) ?? { name, key, count: 0, mid: false, said: false, placed: 0, onPage: 0 };
      hit.count++;
      hit.mid ||= from > 0 && !/[.!?…:"“”'‘’\]\)*—–-]$/.test(before) && before !== "";
      hit.said ||= SAID_AFTER.test(text.slice(from + name.length, from + name.length + 32)) || SAID_BEFORE.test(lead);
      if (INTO_RE.test(lead)) hit.placed++;
      if (i >= first) hit.onPage++;
      seen.set(key, hit);
    }
  }
  const real = [...seen.values()].filter((n) => n.said || (n.count >= 2 && (n.mid || n.name.includes(" "))));
  const out = new Map<string, Hit>();
  for (const n of real) {
    if (n.onPage === 0) continue;
    const fuller = real.filter((o) => o !== n && ` ${o.key} `.includes(` ${n.key} `));
    // "Ilse" in both "Ilse Harrow" and "Captain Ilse Harrow": the longest holds the others.
    const full = fuller.sort((a, b) => b.key.length - a.key.length)[0];
    const same = full && fuller.every((o) => ` ${full.key} `.includes(` ${o.key} `)) ? full : n;
    const had = out.get(same.key);
    out.set(same.key, had
      ? { ...had, onPage: had.onPage + n.onPage, said: had.said || n.said }
      : { ...same, onPage: n.onPage, said: same.said || n.said });
  }
  return [...out.values()]
    .sort((a, b) => b.onPage + (b.said ? 2 : 0) - a.onPage - (a.said ? 2 : 0))
    .slice(0, limit)
    .map((n) => ({ name: n.name, kind: n.said ? "person" : n.placed > 0 && n.placed * 2 >= n.count ? "place" : null }));
}

// ── Speech ──────────────────────────────────────────────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a speech verb is attributed to one of `names` in `text` ("Mira said", "said Mira"). */
export function speaksIn(text: string, names: readonly string[]): boolean {
  if (!/["“”「『]/.test(text) || names.length === 0) return false;
  const n = names.map(escapeRe).join("|");
  return new RegExp(`(?:\\b(?:${n})\\s+(?:\\w+ly\\s+)?${SAY}\\b|\\b${SAY}\\s+(?:${n})(?![\\p{L}]))`, "u").test(text);
}
