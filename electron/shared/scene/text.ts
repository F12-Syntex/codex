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
  "chapter part book volume level system quest skill rank status yes no oh ah well okay ok the a an and but or if then he she it they we you his her their my your this that what who why how when where there here not"
).split(" "));

const norm = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/'s?$/, "");

/**
 * Capitalised names that appear at least twice on the page, at least once mid-sentence, and share
 * no word with a name the wiki already has. Entity spans are matched on `known`, not on markup, so
 * this also works while highlights are off.
 */
export function findUnknownNames(paras: readonly ScenePara[], known: readonly string[], limit = 4): string[] {
  const knownWords = new Set<string>();
  for (const k of known) for (const w of k.split(/[\s-]+/)) if (w) knownWords.add(norm(w));
  const seen = new Map<string, { name: string; count: number; mid: boolean }>();
  for (const { text, html } of paras) {
    if (CARD_RE.test(html)) continue; // "Daily Quest", "Fire Resistance": labels, not people
    for (const m of text.matchAll(NAME_RE)) {
      const before = text.slice(0, m.index).trimEnd();
      const mid = before !== "" && !/[.!?…:"“”'‘’\]\)*—–-]$/.test(before);
      const words = m[0].split(/ /);
      // "Then Mira" at a sentence start: the opener isn't part of the name.
      while (words.length && COMMON.has(norm(words[0]))) words.shift();
      while (words.length && COMMON.has(norm(words[words.length - 1]))) words.pop();
      const name = words.join(" ").replace(/[’']s?$/, "");
      if (name.length < 3 || words.some((w) => knownWords.has(norm(w)))) continue;
      const key = norm(name);
      const hit = seen.get(key);
      if (hit) {
        hit.count++;
        hit.mid ||= mid;
      } else seen.set(key, { name, count: 1, mid });
    }
  }
  const all = [...seen.values()];
  return all
    .filter((n) => n.mid && n.count >= 2)
    // "Mira" and "Mira Vale": keep the fuller name.
    .filter((n) => !all.some((o) => o !== n && o.mid && o.name.length > n.name.length && o.name.split(" ").includes(n.name)))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((n) => n.name);
}

// ── Speech ──────────────────────────────────────────────────────────────────

const SAY = "(?:said|says|asked|asks|replied|answered|whispered|shouted|yelled|muttered|murmured|cried|called|added|snapped|growled|laughed|sighed|exclaimed|continued|spoke|declared|demanded|told)";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a speech verb is attributed to one of `names` in `text` ("Mira said", "said Mira"). */
export function speaksIn(text: string, names: readonly string[]): boolean {
  if (!/["“”「『]/.test(text) || names.length === 0) return false;
  const n = names.map(escapeRe).join("|");
  return new RegExp(`(?:\\b(?:${n})\\s+(?:\\w+ly\\s+)?${SAY}\\b|\\b${SAY}\\s+(?:${n})(?![\\p{L}]))`, "u").test(text);
}
