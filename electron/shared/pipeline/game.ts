/**
 * Game elements: the system messages, status screens, level-ups, skills, quests and items of
 * LitRPG and progression novels, found in the text and laid out as cards.
 *
 * PURE: no `electron`, Node or DOM imports, and no AI. It runs in `buildChapter` right after the
 * rewrite and format layers, on whatever text they left, so it looks the same in every reading mode.
 *
 * Rules:
 * - Every character of the book stays, in order. Only tags are added; brackets, colons and drawn
 *   lines that the card itself replaces are wrapped in `ai-fmt-game-mark` (hidden by CSS, still
 *   there for search, copying and read-aloud). `sameText` checks each card; one that fails is
 *   dropped and the paragraphs stay as they were.
 * - Nothing happens in a book that doesn't use game elements (`gameProfile`).
 * - Consecutive paragraphs of one card merge into the first, like the format layer's merges.
 *
 * Reading it: `classify` says what one line is, `runsOf` finds lines that belong together,
 * `segment` cuts a run into cards, `renderCard` draws one.
 */

import type { ParaId, SourceParaKind } from "./types";
import type { LayeredPara } from "./layers";
import { walkText } from "./html";
import { decorate, type DecorRange } from "./decorate";
import { cut, linesOfHtml, trimRange, type Line, type Mark } from "./game-lines";
import {
  rarityOf, barKind, DANGER, GAIN, GAME_NOUN, isSection, isTelling, labelGroup, LEVEL_UP, normalizeLabel, SYSTEM_OPENING, tierOf,
  type LabelGroup, type Tier,
} from "./game-words";

/** Bump when the same text would be laid out differently (part of `variantKey`). */
export const GAME_VERSION = "g1";

export type GameKind = "status" | "levelup" | "skill" | "quest" | "item" | "notice";
export const GAME_KINDS: readonly GameKind[] = ["status", "levelup", "skill", "quest", "item", "notice"];

export interface GamePara {
  id: ParaId;
  html: string;
  kind?: SourceParaKind;
  /** Dropped by a rewrite: skipped, without ending a card. */
  hidden?: boolean;
}

export interface GameProfile {
  /** The book uses game elements. */
  active: boolean;
}

export interface GameBlock {
  kind: GameKind;
  /** Paragraphs shown by the card, in order; the first one hosts it. */
  ids: ParaId[];
  html: string;
}

// ── One line ────────────────────────────────────────────────────────────────

interface Row {
  label: [number, number];
  /** Between label and value: ":", "–", "=" or nothing. */
  sep: [number, number];
  value: [number, number];
  group: LabelGroup | null;
  telling: boolean;
  numeric: boolean;
}

type LineType =
  | { t: "prose" }
  | { t: "rule" }
  | { t: "rows"; rows: Row[] }
  /** "Quest: The Goblin Menace", "Status", "Skills:". `section` heads a list inside a card. */
  | { t: "header"; kind: GameKind | null; section: boolean; row?: Row }
  | { t: "level" }
  /** "[Basic Stealth (Inferior)] – description", "Iron Sword (Common)". */
  | { t: "entity"; kind: GameKind; name: [number, number]; tier: Tier | null }
  | { t: "notice" }
  /** The title of the card, found above its first field. */
  | { t: "name" };

type Classified = LineType & {
  line: Line;
  /** The text inside bullets and brackets. */
  inner: [number, number];
  /** The whole line is one bracketed message. */
  bracket: boolean;
  bullet: boolean;
};

const PAIRS: Record<string, string> = { "[": "]", "【": "】", "〖": "〗", "<": ">", "«": "»", "{": "}", "『": "』", "［": "］", "≪": "≫" };
const CLOSERS = new Set(Object.values(PAIRS));
const BULLET = /^\s*(?:[•●▪◆◇■□►▶➤✦✧○◦‣]|[-–—*](?=\s))\s*/;
const RULE = /^\s*[-=_─━═~—–+|*·•]{5,}\s*$/;
const NUMERIC = /^(?:[+\-−]?\s?\d|\?{1,}|n\/a\b|none\b|max\b|∞|unknown\b|(?:in)?complete\b|locked\b|unlocked\b|\(?\d+\s*\/\s*\d+)/i;
const OPENS_QUOTE = /^(?![\W_]*ding\b)[“"‘'「]/i;
/** "Warning: …", "System: …": the label is part of the message, not a field. */
const ALERT = /^(?:warning|system|system message|notice|alert|error|notification|ding|congratulations|attention|caution|announcement)$/i;
const ITEM_NOUN = /\b(?:sword|blade|dagger|axe|bow|spear|staff|wand|mace|hammer|arrows?|armou?r|mail|robe|cloak|cape|boots|gloves|gauntlets?|helm|helmet|hat|shield|ring|amulet|necklace|pendant|bracelet|belt|potion|elixir|pill|flask|scroll|tome|book|key|box|chest|crate|ore|ingot|gem|crystal|core|token|coin|bag|pouch|hide|pelt|meat|weapon|item|tunic|trousers|pants|ingredient|herb|seed|egg|orb|stone)s?\b/i;
const SPEECH_VERB = /\b(?:said|says|asked|thought|whispered|replied|added|read|was|were|is|are|had|knew)\b/i;
const HEADER_WORDS = /^(?:(?:character |player |personal |your |current )?(?:status|stats|stat sheet|status screen|status window|status page|character sheet|character screen|attributes)|profile)$/i;
const QUEST_HEAD = /^((?:(?:new|hidden|daily|main|side|bonus|emergency|urgent|class|system|tutorial|job change|chain|event|world|epic|legendary|special|optional|personal|weekly|unique)\s+)*(?:quest|mission))(?:\s+(?:information|info|updated?|accepted|completed?|received|issued|unlocked|details|log|failed|started))?\s*(?=[:：!–—-]|$)/i;
const CARD_HEAD = /^(?:new\s+)?(skill|spell|ability|technique|item|weapon|equipment|armor|armour|trait|title)(?:\s+(?:learned|learnt|acquired|unlocked|obtained|evolved|upgraded|information|info|description|gained|earned|received))?\s*[:：]\s*(?=\S)/i;
const ENTITY = /^(.{2,60}?)\s*(?:\(([^()]{1,30})\)|[-–—,]?\s*\b(?:lv|lvl|level)\.?\s*(\d+|max|\?+)(?:\s*\/\s*\d+)?)(?=$|\s*[-–—:：.]|\s+\()/i;

/** A sentence, not a name: "Daily Quest: Strength Training has arrived." */
const TOLD = /\b(?:has|have|is|was|were|been|will)\b.*[.!]$/i;

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** [from, to) without a pair of brackets that spans it, or null. Closing punctuation may follow. */
function insideBrackets(text: string, from: number, to: number): [number, number] | null {
  const close = PAIRS[text[from]];
  if (!close) return null;
  const open = text[from];
  let depth = 0;
  for (let i = from; i < to; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) {
      return /^[\s.!。]*$/.test(text.slice(i + 1, to)) ? trimRange(text, from + 1, i) : null;
    }
  }
  return null;
}

function rowAt(text: string, from: number, to: number): Row | null {
  const s = text.slice(from, to);
  // "Strength: 12"
  const colon = s.match(/^([^:：|=]{1,44}?)(\s*(?:[:：]|=(?=\s))\s*)(?=\S)/);
  // "Strength 8 → 10", "STR 12", "Level – 4": only for labels that are known.
  const plain = colon ? null : s.match(/^([A-Za-z][A-Za-z .'()-]{0,30}?)(\s*[-–—|]\s+|\s+)(?=[+\-−]?\d|\?{2,})/);
  const m = colon ?? plain;
  if (!m) return null;
  const label = m[1];
  const value = s.slice(m[0].length);
  if (!/[A-Za-z\u00C0-\uFFFF]/.test(label) || wordCount(label) > 5 || !value.trim()) return null;
  const group = labelGroup(label);
  if (plain && (!group || !/^[+\-−]?[\d?][\d,.?]*(?:\s*(?:\/|→|->|=>|➔|\()\s*[+\-−\d?].*|%.*)?$/.test(value.trim()))) return null;
  const a = trimRange(text, from, from + label.length);
  const v = trimRange(text, from + m[0].length, to);
  return { label: a, sep: [a[1], v[0]], value: v, group, telling: isTelling(label, value), numeric: NUMERIC.test(value.trim()) };
}

/** Several stats on one line: "HP 110/110 | MP 40/40", "STR: 12, AGI: 9". */
function rowsAt(text: string, from: number, to: number): Row[] | null {
  const s = text.slice(from, to);
  const cuts: number[] = [];
  const re = /\s*[|｜•·]\s*|\s{3,}|[\t\u00a0]{2,}|[,;]\s+(?=[A-Z][A-Za-z ]{1,18}\s*[:：]\s*[+\-−]?\d)|\s+(?=[A-Z][A-Za-z ]{1,18}[:：]\s*[+\-−]?\d)/g;
  let m: RegExpExecArray | null;
  const parts: [number, number][] = [];
  let at = 0;
  while ((m = re.exec(s))) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    if (m.index > at) parts.push([from + at, from + m.index]);
    cuts.push(m.index);
    at = m.index + m[0].length;
  }
  if (cuts.length > 0) {
    if (at < s.length) parts.push([from + at, to]);
    const rows = parts.map(([a, b]) => rowAt(text, a, b));
    if (rows.length > 1 && rows.every((r): r is Row => !!r) && rows.filter((r) => r.group).length * 2 >= rows.length) return rows;
  }
  const one = rowAt(text, from, to);
  return one && [one];
}

/** A label such as "Mana Affinity": every main word starts with a capital. */
function isTitleCase(s: string): boolean {
  const ws = s.replace(/[([].*?[)\]]/g, "").split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
  return ws.length > 0 && ws.every((w, i) => /^[^A-Za-z]*[A-Z]/.test(w) || (i > 0 && /^(?:of|the|to|and|in|for|per|with|a)$/.test(w)));
}

function lineType(text: string, a: number, b: number, bracket: boolean): LineType {
  const s = text.slice(a, b);
  if (RULE.test(s)) return { t: "rule" };
  if (!/[A-Za-z\u00C0-\uFFFF]/.test(s)) return bracket && /\d/.test(s) && s.length > 3 ? { t: "notice" } : { t: "prose" };
  if (OPENS_QUOTE.test(s)) return { t: "prose" };
  const n = wordCount(s);
  if (n > (bracket ? 90 : 70)) return { t: "prose" };

  if (HEADER_WORDS.test(s.replace(/[\s:：.!]+$/, ""))) return { t: "header", kind: "status", section: false };
  const bare = s.replace(/[\s:：]+$/, "");
  if (bare.length < s.length && n <= 4 && isSection(bare)) return { t: "header", kind: null, section: true };

  const quest = s.match(QUEST_HEAD);
  if (quest && bracket && TOLD.test(s)) return { t: "notice" };
  if (quest && n <= 16 && !TOLD.test(s)) {
    return { t: "header", kind: "quest", section: false, row: rowAt(text, a, b) ?? undefined };
  }
  const told = /^(?:level|rank)(?:l?ed)?[\s-]*up\b/i.test(s) && !/\d/.test(s) && !/up[\s!.*]*$/i.test(s); // "Level up! That was what he wanted."
  if (!bracket && told) return { t: "prose" };
  if (LEVEL_UP.test(s) && n <= 26 && (bracket || SYSTEM_OPENING.test(s.replace(/^[*_\s]+/, "")) || /^(?:level|rank)(?:l?ed)?[\s-]*up\b/i.test(s))) return { t: "level" };
  const card = s.match(CARD_HEAD);
  if (card && n <= 14) {
    return { t: "header", kind: /item|weapon|equip|armou?r/i.test(card[1]) ? "item" : "skill", section: false, row: rowAt(text, a, b) ?? undefined };
  }

  const opening = SYSTEM_OPENING.test(s.replace(/^[*_\s]+/, ""));
  if (!opening) {
    const rows = rowsAt(text, a, b);
    if (rows && ALERT.test(text.slice(...rows[0].label).trim())) return bracket || GAME_NOUN.test(s) ? { t: "notice" } : { t: "prose" };
    if (rows) {
      const free = rows.some((r) => {
        if (r.group) return false;
        const label = text.slice(r.label[0], r.label[1]);
        return SPEECH_VERB.test(label) || !(isTitleCase(label) || r.numeric);
      });
      if (!free) return { t: "rows", rows };
    }
  }

  // "[Basic Stealth (Inferior)] – description", "Fireball Lv. 3", "Iron Sword (Common)"
  const nameBox = PAIRS[s[0]] ? insideFirst(text, a, b) : null;
  const head = nameBox ? text.slice(nameBox[0], nameBox[1]) : s;
  const e = head.match(ENTITY);
  if (e && !SPEECH_VERB.test(e[1]) && isTitleCase(e[1]) && wordCount(e[1]) <= 8 && (nameBox || e[0].length >= head.length - 1 || /^\s*[-–—:：]/.test(head.slice(e[0].length)))) {
    const tier = e[2] ? rarityOf(e[2]) : null;
    const lv = e[3] ?? e[2]?.match(/^(?:lv|lvl|level|rank)\.?\s*(\d+|max|\?+)/i)?.[1];
    if (tier || lv) {
      const name: [number, number] = nameBox ? [a, nameBox[1] + 1] : [a, a + e[0].length];
      return { t: "entity", kind: !lv && ITEM_NOUN.test(e[1]) ? "item" : "skill", name, tier };
    }
  }

  if (bracket) return { t: "notice" };
  if (opening && n <= 34 && (GAME_NOUN.test(s) || /[[【]/.test(s))) return { t: "notice" };
  return { t: "prose" };
}

/** The first bracketed name of a line that goes on after it. */
function insideFirst(text: string, from: number, to: number): [number, number] | null {
  const end = text.indexOf(PAIRS[text[from]], from + 1);
  return end > from && end < to ? [from + 1, end] : null;
}

const count = (text: string, c: string) => text.split(c).length - 1;
const balanced = (text: string) => count(text, "[") === count(text, "]") && count(text, "【") === count(text, "】");

function classify(line: Line): Classified {
  const { text } = line;
  const [start, b] = trimRange(text, 0, text.length);
  let a = start;
  const bl = text.slice(a, b).match(BULLET);
  const bullet = !!bl && bl[0].length < b - a && !RULE.test(text);
  if (bullet) a += bl[0].length;
  const box = insideBrackets(text, a, b);
  // «Bonjour» is speech in half of Europe, and <…> can be a thought: they need game words inside.
  const sure = box && !("«『<≪".includes(text[a]) && !GAME_NOUN.test(text.slice(...box)) && !LEVEL_UP.test(text.slice(...box)) && !rowsAt(text, ...box)?.some((r) => r.group));
  // "[1]", "[sic]", "[…]" are notes, not messages.
  const note = box && /^(?:\d{1,3}|sic|\.{3}|…|[a-z]{1,12}|t\/?n\b.*|note\b.*|image.*|illustration.*)$/i.test(text.slice(...box)) && !GAME_NOUN.test(text.slice(...box)) && !HEADER_WORDS.test(text.slice(...box));
  if (box && (!sure || note)) return { t: "prose", line, inner: [a, b], bracket: false, bullet };
  const inner: [number, number] = box ?? [a, b];
  // Half of a bracket that other paragraphs share: `closingAt` reads those whole, or nobody does.
  if (!box && !balanced(text)) return { t: "prose", line, inner, bracket: false, bullet };
  if (box) return { ...lineType(text, inner[0], inner[1], true), line, inner, bracket: true, bullet };
  return { ...lineType(text, a, b, false), line, inner, bracket: false, bullet };
}

// ── The book ────────────────────────────────────────────────────────────────

const MAYBE = /[[【〖『<«{≪［:：|]|\b(?:lv|lvl|level|hp|mp|xp|exp|quest|skill|ding|status|str|agi|strength|you have)\b/i;

/** How much a paragraph's text says "this is a game novel". */
function signal(text: string): number {
  if (text.length > 700 || !MAYBE.test(text)) return 0;
  let n = 0;
  for (const part of text.split("\n")) {
    if (!part.trim()) continue;
    const c = classify({ text: part, runs: [] });
    if (c.t === "prose" || c.t === "rule") continue;
    const s = part.slice(...c.inner);
    if (c.t === "rows") n += c.rows.some((r) => r.telling) ? 1 : 0;
    else if (c.bracket) n += GAME_NOUN.test(s) || c.t === "level" ? 1 : 0;
    else if (c.t === "level" || c.t === "notice" || (c.t === "header" && c.kind === "quest")) n += 1;
    else if (c.t === "entity") n += 0.5;
  }
  return n;
}

const profiles = new WeakMap<object, GameProfile>();

/** Does this book use game elements? Read once per book: a stray "[note]" or "Level 3" in an
 *  ordinary novel must not turn into a card. */
export function gameProfile(chapters: readonly { paras: readonly { text: string }[] }[]): GameProfile {
  const known = profiles.get(chapters);
  if (known) return known;
  let score = 0;
  let total = 0;
  for (const ch of chapters) {
    total += ch.paras.length;
    for (const p of ch.paras) score += signal(p.text);
  }
  const out = { active: score >= Math.max(3, total / 1500) };
  profiles.set(chapters, out);
  return out;
}

// ── Lines that belong together ──────────────────────────────────────────────

interface Item {
  para: GamePara;
  lines: Classified[];
  /** Html table: kept as it is, inside a card. */
  table: boolean;
}

function readPara(p: GamePara): Item | null {
  if (p.kind === "image" || p.kind === "rule" || p.kind === "heading" || p.html.length > 40_000) return null;
  const lines = linesOfHtml(p.html);
  if (!lines || lines.length === 0) return null;
  if (/<table\b/i.test(p.html)) {
    const cells = lines.map((l) => l.text.trim());
    const telling = cells.filter((c, i) => isTelling(c, cells[i + 1] ?? "") || rowsAt(c, 0, c.length)?.some((r) => r.telling)).length;
    return telling >= 2 ? { para: p, lines: [], table: true } : null;
  }
  if (lines.length === 1 && !MAYBE.test(lines[0].text) && lines[0].text.length > 90) return { para: p, lines: [prose(lines[0])], table: false };
  return { para: p, lines: lines.map(classify), table: false };
}

const prose = (line: Line): Classified => ({ t: "prose", line, inner: trimRange(line.text, 0, line.text.length), bracket: false, bullet: false });
const isGame = (it: Item | null): it is Item => !!it && !it.table && it.lines.every((l) => l.t !== "prose" && l.t !== "rule");
const isList = (it: Item) => { const l = it.lines[it.lines.length - 1]; return !!l && l.t === "header" && l.section; };
const isRule = (it: Item | null) => !!it && !it.table && it.lines.every((l) => l.t === "rule");

/** "[Name: Jin" … "Luck: 5]": one bracket around many paragraphs. The index that closes it, or -1. */
function closingAt(items: (Item | null)[], from: number): number {
  const first = items[from];
  if (!first || first.table) return -1;
  const text = first.lines[0].line.text.trimStart();
  const close = PAIRS[text[0]];
  if (!close || "«『<".includes(text[0])) return -1;
  let depth = 0;
  for (let i = from; i < Math.min(items.length, from + 60); i++) {
    const it = items[i];
    if (!it || it.table) return -1;
    for (const l of it.lines) {
      const line = l.line.text;
      for (let k = 0; k < line.length; k++) {
        if (line[k] === text[0]) depth++;
        else if (line[k] === close) depth--;
        // Story text after the bracket ("Agility: 12] He looked away.") isn't part of the message.
        if (depth <= 0) return i > from && l === it.lines[it.lines.length - 1] && /^[\s.!]*$/.test(line.slice(k + 1)) ? i : -1;
      }
      if (l.line.text.length > 500) return -1;
    }
  }
  return -1;
}

/** Inside one big bracket: strip the outer pair from its first and last lines, and read the
 *  lines between as part of the message whatever they look like. */
function readBracketed(items: Item[]): Item[] {
  const lastItem = items.length - 1;
  return items.map((it, i) => ({
    ...it,
    lines: it.lines.map((l, k) => {
      const { text } = l.line;
      let [a, b] = trimRange(text, 0, text.length);
      if (i === 0 && k === 0) a = trimRange(text, a + 1, b)[0];
      if (i === lastItem && k === it.lines.length - 1) {
        while (b > a && !CLOSERS.has(text[b - 1])) b--;
        b = trimRange(text, a, b - 1)[1];
      }
      if (b <= a) return { t: "rule", line: l.line, inner: [a, a], bracket: true, bullet: false } as Classified;
      const bl = text.slice(a, b).match(BULLET);
      if (bl && bl[0].length < b - a) a += bl[0].length;
      const box = insideBrackets(text, a, b);
      const inner: [number, number] = box ?? [a, b];
      const type = lineType(text, inner[0], inner[1], true);
      return { ...(type.t === "prose" ? { t: "notice" as const } : type), line: l.line, inner, bracket: true, bullet: !!bl };
    }),
  }));
}

const BARE_VALUE = /^[+\-−]?[\d?][\d,.]*(?:\s*(?:\/\s*[\d,.?]+|%|\([^)]{1,12}\)))*$/;

/** Tables whose cells were paragraphs arrive as "Strength" / "12" / "Agility" / "9". Returns how
 *  many paragraphs from `at` are such pairs (0 when fewer than two pairs). */
function pairsFrom(items: (Item | null)[], at: number): number {
  let n = 0;
  while (at + n + 1 < items.length) {
    const l = items[at + n];
    const v = items[at + n + 1];
    if (!l || !v || l.table || v.table || l.lines.length !== 1 || v.lines.length !== 1) break;
    const label = l.lines[0].line.text.trim();
    if (label.length > 30 || !labelGroup(label) || !BARE_VALUE.test(v.lines[0].line.text.trim())) break;
    n += 2;
  }
  return n >= 4 ? n : 0;
}

interface Run {
  items: Item[];
  /** The lines go in pairs of label and value. */
  pairs?: boolean;
  bracketed?: boolean;
}

function runsOf(items: (Item | null)[]): Run[] {
  const runs: Run[] = [];
  let i = 0;
  /** First paragraph no run has used. */
  let taken = 0;
  while (i < items.length) {
    const it = items[i];
    if (it?.table) { runs.push({ items: [it] }); i++; continue; }
    const pairs = pairsFrom(items, i);
    if (pairs) {
      runs.push({ items: items.slice(i, i + pairs) as Item[], pairs: true });
      i += pairs;
      continue;
    }
    const close = closingAt(items, i);
    if (close > i) {
      runs.push({ items: readBracketed(items.slice(i, close + 1) as Item[]), bracketed: true });
      i = taken = close + 1;
      continue;
    }
    // A line drawn above and below the message is its frame.
    const start = i;
    let j = isRule(it) && !/^[\s*·•~]+$/.test(it!.lines[0].line.text) ? i + 1 : i;
    const framed = j > i;
    if (!isGame(items[j])) { i++; continue; }
    let end = j; // last game paragraph
    let rule = -1;
    for (j = end + 1; j < items.length; j++) {
      if (closingAt(items, j) > j || pairsFrom(items, j) || items[j]?.table) break;
      if (isGame(items[j])) { end = j; continue; }
      if (isRule(items[j]) && (framed || isGame(items[j + 1] ?? null))) { rule = j; if (!isGame(items[j + 1] ?? null)) break; continue; }
      // A line of description between two fields of the same card.
      const l = items[j]?.lines.length === 1 ? items[j]!.lines[0] : null;
      const next = items[j + 1] ?? null;
      // "Rewards:" and then "- 500 Gold", which on its own says nothing.
      if (l && l.t === "prose" && l.bullet && wordCount(l.line.text) <= 24 && (isList(items[end]!) || items[end]!.lines.some((x) => x.bullet))) {
        items[j] = { ...items[j]!, lines: [{ ...l, t: "notice" }] };
        end = j;
        continue;
      }
      const before = items[end]!.lines[items[end]!.lines.length - 1];
      const field = (c: Classified | undefined) => !!c && c.t === "rows" && c.rows.some((r) => r.group);
      if (l && l.t === "prose" && !OPENS_QUOTE.test(l.line.text.trim()) && wordCount(l.line.text) <= 45
        && (field(before) || before.t === "entity" || before.t === "header" || (before.t === "notice" && isReward(next?.lines[0]))) && isGame(next) && field(next.lines[0])) continue;
      break;
    }
    const closed = framed && rule > end;
    let from = framed && !closed ? start + 1 : start;
    // A plain title right above the fields of an item or skill.
    const top = items[from]!.lines[0];
    const above = from > taken ? items[from - 1] : null;
    if (top.t === "rows" && top.rows.some((r) => r.group === "item" || r.group === "skill") && above && !above.table && above.lines.length === 1 && above.lines[0].t === "prose" && isName(above.lines[0])) {
      from--;
      items[from] = { ...above, lines: [{ ...above.lines[0], t: "name" }] };
    }
    runs.push({ items: items.slice(from, (closed ? rule : end) + 1) as Item[] });
    i = taken = (closed ? rule : end) + 1;
  }
  return runs;
}

// ── Cards ───────────────────────────────────────────────────────────────────

interface Card {
  kind: GameKind;
  items: Item[];
  pairs?: boolean;
}

const isListed = (c: Card) => { const it = c.items[c.items.length - 1]; return !!it && isList(it); };

const isReward = (c: Classified | undefined) => c?.t === "rows" && /^(?:completion )?rewards?$/.test(normalizeLabel(c.line.text.slice(...c.rows[0].label)));

/** A line that can be the name of the card below it. */
function isName(l: Classified): boolean {
  const s = l.line.text.slice(...l.inner);
  return wordCount(s) <= 9 && !/[.!?,;:…]$/.test(s) && !GAIN.test(s) && !DANGER.test(s) && !SPEECH_VERB.test(s) && !/\d\s*(?:xp|exp)\b/i.test(s) && isTitleCase(s);
}

/** The kind a line opens a new card with, or null when it carries on with the current one. */
function opens(c: Classified, cur: Card | null): GameKind | null {
  switch (c.t) {
    case "header":
      if (c.section) return cur ? null : "status";
      if (c.kind === "skill" && cur?.kind === "status") return null; // "Skill: Swordsmanship" in a sheet
      if (c.kind === "status" && cur?.kind === "status") return null; // "Stats" half-way down a sheet
      if (c.bullet && cur) return null; // a reward in a list
      return c.kind ?? "status";
    case "level":
      return cur?.kind === "levelup" && cur.items.every((it) => it.lines.some((l) => l.t === "level")) ? null : "levelup";
    case "entity":
      if (cur && (cur.kind === "status" || cur.kind === "quest")) return null; // listed under "Skills:"
      if (cur && cur.items.length > 0 && cur.items.every((it) => it.lines.every((l) => l.t === "entity"))) return null; // a loot list
      return c.kind;
    case "notice":
      if (cur && isListed(cur)) return null;
      return cur && (cur.kind === "notice" || cur.kind === "levelup") ? null : c.bullet && cur ? null : "notice";
    case "rows":
      if (cur?.kind === "notice" && isReward(c)) return null;
      return cur && cur.kind !== "notice" ? null : "status";
    case "name":
      return "status";
    default:
      return cur ? null : "notice";
  }
}

function segment(run: Run): Card[] {
  if (run.pairs) return [{ kind: "status", items: run.items, pairs: true }];
  const cards: Card[] = [];
  let lead: Item[] = [];
  for (const it of run.items) {
    const cur = cards[cards.length - 1] ?? null;
    if (it.table) { cards.push({ kind: "status", items: [it] }); continue; }
    if (it.lines.every((l) => l.t === "rule")) {
      if (cur) cur.items.push(it); else lead.push(it);
      continue;
    }
    const first = it.lines.find((l) => l.t !== "rule")!;
    let kind = opens(first, cur);
    if (run.bracketed && cur && first.t !== "level") kind = null; // one bracket, one card
    if (kind && cur && first.t === "header" && kind === cur.kind && cur.items.every((x) => x.lines.every((l) => l.t === "header" && !l.row))) kind = null;
    if (kind) { cards.push({ kind, items: [...lead, it] }); lead = []; }
    else cur!.items.push(it);
  }
  // "[Fang of the Pale Drake]" above "Rarity: …": the last message is the name of what follows.
  for (let i = cards.length - 1; i > 0; i--) {
    const above = cards[i - 1];
    const name = above.items[above.items.length - 1];
    const below = cards[i].items[0].lines[0];
    if (above.kind !== "notice" || below?.t !== "rows" || name.lines.length !== 1 || name.lines[0].t !== "notice" || !isName(name.lines[0])) continue;
    above.items.pop();
    cards[i].items.unshift({ ...name, lines: [{ ...name.lines[0], t: "name" }] });
    if (above.items.length === 0) cards.splice(i - 1, 1);
  }
  return cards.filter(worthACard).map(settle);
}

const linesIn = (c: Card) => c.items.flatMap((it) => it.lines);

function worthACard(c: Card): boolean {
  if (c.items.some((it) => it.table)) return true;
  const lines = linesIn(c);
  const rows = lines.flatMap((l) => (l.t === "rows" ? l.rows : []));
  const boxed = lines.some((l) => l.bracket);
  const known = rows.filter((r) => r.group).length;
  if (rows.length > 0 && lines.every((l) => l.t === "rows" || l.t === "rule" || l.t === "prose" || l.t === "name")) {
    if (boxed) return true;
    if (rows.some((r) => r.telling)) return rows.length > 1 || rows[0].numeric || known > 0;
    return known >= 3 && rows.some((r) => r.numeric);
  }
  // A lone word such as "Status" or "Skills:" is a heading of something else.
  if (lines.every((l) => l.t === "header" && !l.row && !l.bracket)) return false;
  return true;
}

/** Name the card after what is in it: "Name / Rarity / Damage" without a header is an item. */
function settle(c: Card): Card {
  if (c.kind !== "status" || c.pairs || c.items.some((it) => it.table)) return c;
  const lines = linesIn(c);
  if (lines.some((l) => l.t === "header" && l.kind === "status")) return c;
  const groups = lines.flatMap((l) => (l.t === "rows" ? l.rows.map((r) => r.group) : []));
  const count = (g: LabelGroup) => groups.filter((x) => x === g).length;
  const sheet = count("attr") + count("vital") + count("ident");
  for (const g of ["quest", "item", "skill"] as const) if (count(g) > 0 && count(g) >= sheet && count(g) >= groups.length / 3) return { ...c, kind: g };
  return c;
}

// ── Drawing ─────────────────────────────────────────────────────────────────

const G = "ai-fmt-game";
const GRADED = /^(?:rarity|grade|quality|rank|tier|difficulty|quest rank|item class|item rank|skill rank)$/;
const mark = (html: string) => (html ? `<span class="${G}-mark">${html}</span>` : "");
const div = (cls: string, html: string) => `<div class="${cls}">${html}</div>`;

/** Terms, rarities, gains and before → after inside a stretch of a line. */
function accents(text: string, from: number, to: number): Mark[] {
  const out: Mark[] = [];
  const free = (a: number, b: number) => !out.some((m) => a < m.end && b > m.start);
  const add = (a: number, b: number, cls: string) => { if (b > a && free(a, b)) out.push({ start: a, end: b, cls: `${G}-${cls}` }); };
  const each = (re: RegExp, fn: (m: RegExpExecArray, at: number) => void) => {
    const s = text.slice(from, to);
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) fn(m, from + m.index);
  };
  each(/[[【]([^[\]【】]{2,60})[\]】]/g, (m, at) => {
    const tier = rarityOf(m[1].match(/\(([^()]{1,24})\)\s*$/)?.[1] ?? "");
    add(at, at + m[0].length, tier ? `term ${G}-is-${tier}` : "term");
  });
  each(/(\d[\d,.]*%?)(\s*(?:→|->|=>|➔|➜|⇒)\s*)(\d[\d,.]*%?)/g, (m, at) => {
    add(at, at + m[1].length, "was");
    add(at + m[1].length + m[2].length, at + m[0].length, "now");
  });
  each(/\(([^()]{1,24})\)/g, (m, at) => {
    const tier = rarityOf(m[1]);
    if (tier) add(at, at + m[0].length, `tier ${G}-is-${tier}`);
    else if (/^\+\s?\d/.test(m[1])) add(at, at + m[0].length, "up");
    else if (/^[-−]\s?\d/.test(m[1])) add(at, at + m[0].length, "down");
  });
  each(/(^|[\s(])(\+\s?\d[\d,.]*%?)/g, (m, at) => add(at + m[1].length, at + m[0].length, "up"));
  each(/\b(?:(?:[Ll]evel|LEVEL|[Ll]vl|[Ll]v)\.?\s*\d+|[Rr]ank\s+(?:\d+|[SABCDEF]{1,3}))\b/g, (m, at) => add(at, at + m[0].length, "num"));
  return out.sort((x, y) => x.start - y.start);
}

const show = (l: Line, a: number, b: number, extra: Mark[] = []) => cut(l, a, b, [...extra, ...accents(l.text, a, b).filter((m) => !extra.some((x) => m.start < x.end && m.end > x.start))]);

const numberOf = (s: string) => parseFloat(s.replace(/[,\s]/g, ""));

/** Bar for "450/500" or "45%", rounded to 5% (the width is a class: inline styles never pass the
 *  sanitizer). */
function bar(label: string, value: string, card?: GameKind): string {
  const kind = barKind(label) ?? (card === "quest" && /\d\s*\/\s*[1-9]/.test(value) ? "plain" : null);
  if (!kind) return "";
  const f = value.match(card === "quest" ? /([\d,.]+)\s*\/\s*([\d,.]+)/ : /^\s*([\d,.]+)\s*\/\s*([\d,.]+)/);
  const p = value.match(/^\s*([\d.]+)\s*%/) ?? value.match(/\(\s*([\d.]+)\s*%\s*\)/);
  const share = f ? numberOf(f[1]) / numberOf(f[2]) : p ? parseFloat(p[1]) / 100 : NaN;
  if (!Number.isFinite(share) || share < 0) return "";
  const pct = share <= 0 ? 0 : Math.min(100, Math.max(5, Math.round(share * 20) * 5));
  return `<span class="${G}-bar ${G}-bar-${kind} ${G}-fill-${pct}"></span>`;
}

/** Text around the rows and brackets that the card stands in for. Spaces stay outside so words
 *  never run together. */
function hidden(l: Line, a: number, b: number): string {
  const [x, y] = trimRange(l.text, a, b);
  if (y <= x) return b > a ? cut(l, a, b) : "";
  return cut(l, a, x) + mark(cut(l, x, y)) + cut(l, y, b);
}

function drawRow(l: Line, r: Row, card: GameKind, before = "", after = ""): string {
  const label = l.text.slice(...r.label);
  const value = l.text.slice(...r.value);
  const tier = rarityOf(value) ?? (GRADED.test(normalizeLabel(label)) ? tierOf(value) : null);
  const meter = bar(label, value, card);
  const long = value.length > 34 || label.length + value.length > 52;
  const cls = [`${G}-row`, meter ? `${G}-row-meter` : "", long ? `${G}-row-long` : ""].filter(Boolean).join(" ");
  const val = tier ? `<span class="${G}-tier ${G}-is-${tier}">${cut(l, ...r.value)}</span>` : show(l, ...r.value);
  return div(cls, `${before}<span class="${G}-label">${cut(l, ...r.label)}</span>${hidden(l, ...r.sep)}<span class="${G}-value">${val}</span>${meter}${after}`);
}

const isCompact = (l: Line, r: Row) => r.value[1] - r.value[0] <= 14 && r.label[1] - r.label[0] <= 18 && !bar(l.text.slice(...r.label), l.text.slice(...r.value));

type Piece = { html: string; compact?: boolean };

function drawLine(c: Classified, kind: GameKind, first: boolean): Piece[] {
  const { line: l } = c;
  const [a, b] = c.inner;
  const before = hidden(l, 0, a);
  const after = hidden(l, b, l.text.length);
  const wrap = (cls: string, html: string): Piece[] => [{ html: div(cls, before + html + after) }];
  switch (c.t) {
    case "rule":
      return [{ html: div(`${G}-rule`, mark(cut(l, 0, l.text.length))) }];
    case "rows": {
      // Separators and brackets around the rows go with the row they stand next to.
      return c.rows.map((r, i) => ({
        html: drawRow(l, r, kind, hidden(l, i > 0 ? c.rows[i - 1].value[1] : 0, r.label[0]), i === c.rows.length - 1 ? hidden(l, r.value[1], l.text.length) : ""),
        compact: isCompact(l, r),
      }));
    }
    case "header": {
      if (c.section) {
        const [x, y] = [a, a + l.text.slice(a, b).replace(/[\s:：]+$/, "").length];
        return wrap(`${G}-section`, cut(l, x, y) + hidden(l, y, b));
      }
      const r = c.row;
      if (!first && (c.bullet || kind !== c.kind || kind === "status")) return r ? [{ html: drawRow(l, r, kind, before, after) }] : wrap(`${G}-section`, show(l, a, b));
      if (!r) return wrap(`${G}-head`, `<span class="${G}-title">${show(l, a, b)}</span>`);
      return wrap(`${G}-head`, `<span class="${G}-over">${cut(l, ...r.label)}</span>${hidden(l, ...r.sep)}<span class="${G}-title">${show(l, ...r.value)}</span>`);
    }
    case "level":
      return wrap(first ? `${G}-hero` : `${G}-line`, show(l, a, b));
    case "name":
      return wrap(`${G}-head`, `<span class="${G}-title">${show(l, a, b)}</span>`);
    case "entity": {
      const [x, y] = c.name;
      const box = PAIRS[l.text[x]] && CLOSERS.has(l.text[y - 1]);
      const name = box ? hidden(l, x, x + 1) + show(l, x + 1, y - 1) + hidden(l, y - 1, y) : show(l, x, y);
      const rest = l.text.slice(y, b);
      const dash = rest.match(/^\s*[-–—:：]+\s*/)?.[0].length ?? 0;
      const body = rest.trim() ? hidden(l, y, y + dash) + `<span class="${G}-text">${show(l, y + dash, b)}</span>` : cut(l, y, b);
      return wrap(`${G}-entity`, `<span class="${G}-title">${name}</span>${body}`);
    }
    default:
      return wrap(c.t === "prose" ? `${G}-text` : c.bullet ? `${G}-li` : `${G}-line`, show(l, a, b));
  }
}

function toneOf(c: Card): "danger" | "gain" | null {
  if (c.kind !== "notice" && c.kind !== "quest") return null;
  const heads = c.kind === "quest" ? linesIn(c).slice(0, 1) : linesIn(c);
  const text = heads.map((l) => l.line.text).join(" ");
  if (c.kind === "quest") return /\bfail/i.test(text) ? "danger" : /\bcomplete/i.test(text) ? "gain" : null;
  return DANGER.test(text) ? "danger" : GAIN.test(text) || /(?:^|[\s[【])\+\s?\d/.test(text) ? "gain" : null;
}

function tierOfCard(c: Card): Tier | null {
  if (c.kind !== "item" && c.kind !== "skill") return null;
  for (const l of linesIn(c)) {
    if (l.t === "entity" && l.tier) return l.tier;
    if (l.t === "rows") for (const r of l.rows) if (GRADED.test(normalizeLabel(l.line.text.slice(...r.label)))) {
      const t = tierOf(l.line.text.slice(...r.value));
      if (t) return t;
    }
    if (l.t === "header" && l.row) {
      const m = l.line.text.match(/\(([^()]{1,24})\)/);
      const t = m && rarityOf(m[1]);
      if (t) return t;
    }
  }
  return null;
}

/** Draw a card. Long ones may run over a page; `ai-fmt-game-tall` lets them. */
function renderCard(c: Card): string {
  const tier = tierOfCard(c);
  const tone = toneOf(c);
  const cls = [G, `${G}-${c.kind}`, tier ? `${G}-is-${tier}` : "", tone ? `${G}-${tone}` : ""];
  let body = "";
  let count = 0;
  if (c.pairs) {
    const rows: string[] = [];
    for (let i = 0; i + 1 < c.items.length; i += 2) {
      const l = c.items[i].lines[0].line;
      const v = c.items[i + 1].lines[0].line;
      rows.push(div(`${G}-row`, `<span class="${G}-label">${cut(l, 0, l.text.length)}</span> <span class="${G}-value">${show(v, 0, v.text.length)}</span>${bar(l.text, v.text)}`));
    }
    count = rows.length;
    body = div(`${G}-grid`, rows.join(""));
  } else if (c.items[0].table) {
    body = div(`${G}-table`, c.items[0].para.html);
    count = (body.match(/<tr\b/gi) ?? []).length;
  } else {
    let first = true;
    const pieces: Piece[] = [];
    for (const l of linesIn(c)) {
      pieces.push(...drawLine(l, c.kind, first));
      if (l.t !== "rule") first = false;
    }
    count = pieces.length;
    // Four or more short stats in a row sit side by side.
    for (let i = 0; i < pieces.length;) {
      let j = i;
      while (j < pieces.length && pieces[j].compact) j++;
      if (j - i >= 4) {
        body += div(`${G}-grid`, pieces.slice(i, j).map((p) => p.html).join(""));
        i = j;
      } else {
        const to = Math.max(i + 1, j);
        body += pieces.slice(i, to).map((p) => p.html).join("");
        i = to;
      }
    }
  }
  if (count > 12) cls.push(`${G}-tall`);
  return div(cls.filter(Boolean).join(" "), body);
}

const letters = (html: string) => walkText(html).text.replace(/\s+/g, "");
const wordsIn = (html: string) => walkText(html).text.split(/\s+/).filter(Boolean).join(" ");

/** The card shows exactly the paragraphs' characters, with no two words run together. */
export function sameText(before: readonly string[], after: string): boolean {
  return letters(before.join("")) === letters(after) && wordsIn(before.map((h) => `<div>${h}</div>`).join("")).split(" ").length <= wordsIn(after).split(" ").length;
}

/** Marks are invisible, so only punctuation may go in one: never a word or a number of the book. */
const HIDES_WORDS = /<span class="ai-fmt-game-mark">[^<]*[\p{L}\p{N}]/u;

function finish(c: Card): GameBlock | null {
  const html = renderCard(c);
  if (HIDES_WORDS.test(html.replace(/&[^;\s]{1,8};/g, "&")) || !sameText(c.items.map((it) => it.para.html), html)) return null;
  return { kind: c.kind, ids: c.items.map((it) => it.para.id), html };
}

/** The game cards of a chapter, in order. Paragraphs not listed stay as they are. */
export function gameBlocks(paras: readonly GamePara[], profile: GameProfile | null | undefined): GameBlock[] {
  if (!profile?.active) return [];
  const items = paras.filter((p) => !p.hidden).map(readPara);
  return runsOf(items).flatMap(segment).map(finish).filter((b): b is GameBlock => !!b);
}

/** Paragraphs shown as game elements. A rewrite must leave these word for word. */
export function gameParaIds(paras: readonly GamePara[], profile: GameProfile | null | undefined): Set<ParaId> {
  return new Set(gameBlocks(paras, profile).flatMap((b) => b.ids));
}

/** Draw paragraphs someone else (the AI) recognised as one element. Null when they can't be. */
export function gameCard(kind: GameKind, paras: readonly GamePara[]): GameBlock | null {
  const items: Item[] = [];
  for (const p of paras) {
    const lines = p.kind === "image" ? null : linesOfHtml(p.html);
    if (!lines || lines.length === 0) return null;
    items.push({
      para: p,
      table: false,
      lines: lines.map((l) => {
        const c = classify(l);
        return c.t === "prose" ? { ...c, t: "notice" as const } : c;
      }),
    });
  }
  return items.length > 0 ? finish({ kind, items }) : null;
}

// ── Into the chapter ────────────────────────────────────────────────────────

/**
 * Put the game cards of a chapter into its layered paragraphs. `base` is the text without the
 * format layer; a card replaces AI formatting of the same paragraphs, except where that
 * formatting also covers others or the reader asked for it by hand (`pinned`).
 */
export function applyGame(
  shown: LayeredPara[],
  base: readonly LayeredPara[],
  src: readonly { id: ParaId; kind: SourceParaKind }[],
  profile: GameProfile | null | undefined,
  pinned: (id: ParaId) => boolean = () => false,
): LayeredPara[] {
  if (!profile?.active) return shown;
  const index = new Map(src.map((p, i) => [p.id, i]));
  const out = shown.map((p) => (p.hidden || p.from === "format" ? p : { ...p, html: markGameTerms(p.html) }));
  const paras = src.map((p, i) => ({ id: p.id, kind: p.kind, html: base[i].html, hidden: base[i].hidden }));
  for (const b of gameBlocks(paras, profile)) {
    const mine = new Set(b.ids);
    const clash = b.ids.some((id) => {
      const p = shown[index.get(id)!];
      return pinned(id) || p.covers.some((c) => !mine.has(c)) || (p.mergedInto !== undefined && !mine.has(p.mergedInto));
    });
    if (clash) continue;
    const [host, ...rest] = b.ids;
    out[index.get(host)!] = { html: b.html, hidden: false, dropped: false, covers: b.ids.slice(), from: "game" };
    for (const id of rest) out[index.get(id)!] = { html: "", hidden: true, dropped: false, mergedInto: host, covers: [id], from: "game" };
  }
  return out;
}

// ── Terms inside prose ──────────────────────────────────────────────────────

const NOT_A_TERM = /^\s*(?:\d+|sic|\.{3}|…|[a-z].*|t\/?n\b.*|note\b.*)\s*$/;

/** "[Shadow Step]" and "[Iron Sword (Rare)]" in running text, set off from the prose. */
export function markGameTerms(html: string): string {
  if (!/[[【]/.test(html)) return html;
  const map = walkText(html);
  const ranges: DecorRange[] = [];
  const re = /[[【]([^[\]【】\n]{2,60})[\]】]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(map.text))) {
    if (NOT_A_TERM.test(m[1]) || wordCount(m[1]) > 8) continue;
    const inner = m[1].match(/\(([^()]{1,24})\)\s*$/);
    const tier = inner ? rarityOf(inner[1]) : null;
    ranges.push({
      start: m.index, end: m.index + m[0].length, priority: 0,
      open: `<span class="${G}-term${tier ? ` ${G}-is-${tier}` : ""}">`, close: "</span>",
    });
  }
  return ranges.length > 0 ? decorate(map, ranges) : html;
}
