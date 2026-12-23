/**
 * Paragraphs a reading mode must leave exactly as they are: never sent to the model, never
 * reworded, never dropped. Game elements shown as cards, system messages, stat lines, tables, verse and scene breaks carry their
 * meaning in their exact wording or layout.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { gameParaIds, type GameProfile } from "./game";
import type { ParaId, SourceParaKind } from "./types";

interface ProtectablePara {
  id: ParaId;
  kind: SourceParaKind;
  html: string;
  text: string;
}

/** Layout inside the paragraph that plain rewritten text would lose. */
const LAYOUT_RE = /<(?:br|img|svg|table|tr|td|ul|ol|li|dl|pre|code|hr|ruby|math)\b/i;

/** The whole paragraph is one bracketed message: "[You have gained a level]", "【Quest】", "<Skill>". */
const MESSAGE_RE = /^\s*(?:\[[^\]]+\]|【[^】]+】|〔[^〕]+〕|<[^<>]+>|«?\s*\{[^}]+\})(?:\s*(?:\[[^\]]+\]|【[^】]+】|<[^<>]+>))*\s*[.!]?\s*$/;

/** "Strength: 14", "HP 120/200", "Level - 7", "+50 XP". */
const STAT_RE = [
  /^\s*[\p{L}][\p{L}\p{N} '’()/&-]{0,40}\s*[:=]\s*[+\-−]?\d[\d,.]*\s*(?:%|\/\s*\d[\d,.]*)?(?:\s*(?:\([^)]*\)|[-–>→]+\s*\d[\d,.]*|\p{Lu}{2,4}))?\s*$/u,
  /^\s*\p{Lu}{2,4}\s*[:=]?\s*\d[\d,.]*\s*\/\s*\d[\d,.]*\s*$/u,
  /^\s*[+\-−]\s*\d[\d,.]*\s*%?\s*(?:to\s+)?[\p{L} ]{0,30}[.!]?\s*$/u,
];

/** Nothing to read out: "* * *", "———". */
const BREAK_RE = /^[^\p{L}\p{N}]*$/u;

function isProtected(p: ProtectablePara): boolean {
  if (p.kind !== "text") return true;
  if (BREAK_RE.test(p.text)) return true;
  return LAYOUT_RE.test(p.html) || MESSAGE_RE.test(p.text) || STAT_RE.some((re) => re.test(p.text));
}

/** Ids of the paragraphs of a chapter that every reading mode shows word for word. `game`: the book's
 *  profile, which says whether it uses game elements at all. */
export function verbatimParaIds(paras: readonly ProtectablePara[], game?: GameProfile | null): Set<ParaId> {
  const out = gameParaIds(paras, game);
  for (const p of paras) if (isProtected(p)) out.add(p.id);
  return out;
}
