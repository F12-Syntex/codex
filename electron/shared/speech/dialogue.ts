/**
 * Finds the spoken lines of a paragraph and works out who says them without AI.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { walkText } from "../pipeline/html";
import type { DialogueSpan, LineSpeaker, RosterEntry } from "./types";

// ── Quotes ──────────────────────────────────────────────────────────────────

const CLOSERS: Record<string, string> = { "“": "”", "„": "“”", "«": "»", "「": "」", "『": "』", '"': '"' };
const LETTER = /[\p{L}\p{N}]/u;

/** End (exclusive) of a single-quoted line opened at `i`, or -1 when it is only an apostrophe. */
function singleQuoteEnd(text: string, i: number): number {
  if (i > 0 && !/[\s([—–-]/.test(text[i - 1])) return -1;
  if (!LETTER.test(text[i + 1] ?? "")) return -1;
  for (let k = i + 2; k < text.length; k++) {
    if (text[k] !== "’" && text[k] !== "'") continue;
    // "don’t" has a letter after it, "the boys’ coats" has one before it.
    if (LETTER.test(text[k + 1] ?? "") || !/[.,!?…—–-]/.test(text[k - 1])) continue;
    return k + 1;
  }
  return -1;
}

/**
 * Split a paragraph into narration and quoted lines, covering the text exactly. A quote left open
 * runs to the end (a speech that continues in the next paragraph). Single quotes count only in
 * paragraphs without double ones, where they would be nested or apostrophes.
 */
export function splitDialogue(text: string): DialogueSpan[] {
  const out: DialogueSpan[] = [];
  const hasDouble = /[“„«「『"]/.test(text);
  let from = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    let end = -1;
    const closers = CLOSERS[c];
    if (closers) {
      end = text.length;
      for (let k = i + 1; k < text.length; k++) {
        if (closers.includes(text[k])) { end = k + 1; break; }
      }
    } else if (!hasDouble && (c === "‘" || c === "'")) {
      end = singleQuoteEnd(text, i);
    }
    if (end < 0) { i++; continue; }
    if (i > from) out.push({ start: from, end: i, quote: false });
    out.push({ start: i, end, quote: true });
    from = i = end;
  }
  if (from < text.length) out.push({ start: from, end: text.length, quote: false });
  return out;
}

export const quotesOf = (spans: readonly DialogueSpan[]): DialogueSpan[] => spans.filter((s) => s.quote);

// ── Speaker badges ──────────────────────────────────────────────────────────

/**
 * AI formatting can put a speaker's name in front of a line (`<span data-tts-skip>Mara</span>“…”`).
 * Returns the offsets of those names in the paragraph's visible text (badges excluded).
 */
export function speakerBadges(html: string): { at: number; name: string }[] {
  if (!html.includes("data-tts-skip")) return [];
  const map = walkText(html);
  const out: { at: number; name: string }[] = [];
  let visible = "";
  let badge = "";
  for (const seg of map.segs) {
    const t = map.text.slice(seg.start, seg.end);
    if (seg.skip) { badge += t; continue; }
    if (badge.trim()) out.push({ at: visible.length, name: badge.trim().replace(/[:：]\s*$/, "") });
    badge = "";
    if (seg.sep) { if (visible && !visible.endsWith("\n")) visible += "\n"; } else visible += t;
  }
  return out;
}

// ── Names ───────────────────────────────────────────────────────────────────

export function nameKey(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[’']s$/u, "").replace(/^the\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** The roster entry a name refers to: exact name or alias, else the only one containing its words. */
export function matchRoster(name: string, roster: readonly RosterEntry[]): RosterEntry | null {
  const key = nameKey(name);
  if (!key) return null;
  const exact = roster.find((r) => r.names.some((n) => nameKey(n) === key));
  if (exact) return exact;
  const words = key.split(" ");
  const partial = roster.filter((r) => {
    const own = new Set(nameKey(r.names[0] ?? "").split(" "));
    return words.every((w) => own.has(w));
  });
  return partial.length === 1 ? partial[0] : null;
}

// ── Attribution without AI ──────────────────────────────────────────────────

const VERBS =
  "said|says|asked|asks|replied|replies|answered|answers|cried|cries|shouted|shouts|yelled|yells|whispered|whispers|" +
  "muttered|mutters|murmured|murmurs|called|calls|exclaimed|exclaims|added|adds|continued|continues|snapped|snaps|" +
  "growled|growls|laughed|laughs|sighed|sighs|told|tells|demanded|demands|insisted|insists|agreed|agrees|began|begins|" +
  "hissed|hisses|screamed|screams|roared|roars|grumbled|grumbles|declared|declares|responded|responds|remarked|observed|" +
  "admitted|admits|warned|warns|explained|explains|interrupted|repeated|repeats|returned|protested|pleaded|gasped|groaned";
const NAME = "\\p{Lu}[\\p{L}’'-]*(?:\\s(?:\\p{Lu}\\.\\s)?\\p{Lu}[\\p{L}’'-]*){0,2}";
const TITLE = "(?:(?:Mr|Mrs|Ms|Dr|St)\\.\\s)?";
const AFTER_VERB_NAME = new RegExp(`^[\\s,.—–-]*(?:${VERBS})\\s(${TITLE}${NAME})`, "u");
const AFTER_NAME_VERB = new RegExp(`^[\\s,.—–-]*(${TITLE}${NAME})\\s(?:\\p{Ll}+ly\\s)?(?:${VERBS})\\b`, "u");
const BEFORE_NAME_VERB = new RegExp(`(${TITLE}${NAME})\\s(?:\\p{Ll}+ly\\s)?(?:${VERBS})\\b[^.!?“”"]{0,60}[,:]\\s*$`, "u");
const NOT_NAMES = new Set(["he", "she", "they", "i", "it", "we", "you", "the", "a", "an", "and", "but", "then", "this", "that", "his", "her", "their", "my", "someone", "nobody", "everyone", "so", "as", "when", "no", "yes"]);

function taggedSpeaker(before: string, after: string, roster: readonly RosterEntry[]): string | undefined {
  for (const m of [AFTER_VERB_NAME.exec(after), AFTER_NAME_VERB.exec(after), BEFORE_NAME_VERB.exec(before)]) {
    if (!m) continue;
    const name = m[1].trim();
    if (NOT_NAMES.has(name.split(/\s/)[0].toLowerCase())) continue;
    return matchRoster(name, roster)?.names[0] ?? name;
  }
  return undefined;
}

export interface AttributionPara {
  /** Visible text, speaker badges excluded. */
  text: string;
  spans: DialogueSpan[];
  badges?: { at: number; name: string }[];
}

/**
 * Speakers from what the page says outright: badges, "said Mara" tags, and two people taking turns.
 * Anything else stays undefined (the narrator reads it).
 */
export function attributeByTags(paras: readonly AttributionPara[], roster: readonly RosterEntry[]): LineSpeaker[][] {
  /** Speakers of the last two paragraphs of an unbroken exchange. */
  let turns: (string | undefined)[] = [];
  return paras.map(({ text, spans, badges = [] }) => {
    const lines: LineSpeaker[] = [];
    spans.forEach((sp, i) => {
      if (!sp.quote) return;
      const badge = badges.find((b) => b.at <= sp.start && text.slice(b.at, sp.start).trim() === "");
      const prev = spans[i - 1];
      const next = spans[i + 1];
      lines.push(
        badge
          ? matchRoster(badge.name, roster)?.names[0] ?? badge.name
          : taggedSpeaker(prev && !prev.quote ? text.slice(prev.start, prev.end) : "", next && !next.quote ? text.slice(next.start, next.end) : "", roster),
      );
    });
    if (lines.length === 0) {
      turns = [];
      return lines;
    }
    let speaker = lines.find((l): l is string => !!l);
    const onlySpeech = spans.every((s) => s.quote || !text.slice(s.start, s.end).trim());
    if (!speaker && onlySpeech && turns.length === 2 && turns[0] && turns[1] && turns[0] !== turns[1]) speaker = turns[0];
    turns = [...turns, speaker].slice(-2);
    return lines.map((l) => l ?? speaker);
  });
}
