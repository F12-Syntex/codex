/**
 * Fill-in-the-blank helpers for vocabulary drills.
 *
 * PURE: no `electron`, Node or DOM imports (main builds the blanks, the renderer grades answers).
 */

import type { SrsGrade } from "../srs";

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const isLetter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Whole-word positions of `word` in `sentence` (case-insensitive). */
function occurrences(sentence: string, word: string): number[] {
  const out: number[] = [];
  const hay = sentence.toLowerCase();
  const needle = word.toLowerCase();
  if (!needle || hay.length !== sentence.length) return out;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    if (!isLetter(sentence[i - 1]) && !isLetter(sentence[i + needle.length])) out.push(i);
  }
  return out;
}

/** True when `form` is plausibly an inflection of `term` ("whispered" of "whisper"). */
export function isFormOf(form: string, term: string): boolean {
  const a = norm(form);
  const b = norm(term);
  if (!a || !b) return false;
  if (a === b) return true;
  let shared = 0;
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
  return shared >= Math.max(2, Math.ceil(Math.min(a.length, b.length) * 0.6));
}

/**
 * Remove `answer` from `sentence`. Null unless it appears exactly once as a whole word, so a
 * drill never shows its own answer.
 */
export function blankOut(sentence: string, answer: string): { before: string; after: string; answer: string } | null {
  const s = sentence.replace(/\s+/g, " ").trim();
  const a = answer.replace(/\s+/g, " ").trim();
  const at = occurrences(s, a);
  if (at.length !== 1) return null;
  const i = at[0];
  const before = s.slice(0, i);
  const after = s.slice(i + a.length);
  if (norm(`${before} ${after}`).length < 8) return null;
  return { before, after, answer: s.slice(i, i + a.length) };
}

/** True when the strings differ by at most one inserted, removed, changed or swapped letter. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const ra = a.slice(i, a.length - j);
  const rb = b.slice(i, b.length - j);
  if (ra.length <= 1 && rb.length <= 1) return true;
  return ra.length === 2 && rb.length === 2 && ra[0] === rb[1] && ra[1] === rb[0];
}

export type DrillVerdict = "right" | "close" | "wrong";

/** `accepted`: the blanked form plus the saved word and its dictionary form. */
export function checkDrill(typed: string, accepted: readonly (string | null | undefined)[]): DrillVerdict {
  const t = norm(typed);
  if (!t) return "wrong";
  const forms = accepted.map((x) => norm(x ?? "")).filter(Boolean);
  if (forms.includes(t)) return "right";
  return forms.some((f) => f.length >= 5 && oneSlip(t, f)) ? "close" : "wrong";
}

/** Drill results on the deck's own SM-2 grades: a hint or a slip counts as "hard". */
export function drillGrade(verdict: DrillVerdict, hinted: boolean): SrsGrade {
  if (verdict === "wrong") return "again";
  return verdict === "close" || hinted ? "hard" : "good";
}
