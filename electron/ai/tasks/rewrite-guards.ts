/**
 * What a reading mode may not do to a paragraph. Each check compares the edit with the original
 * and names the problem in words the model can act on: the task asks once more with these reasons,
 * and a paragraph that still fails is shown as written.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import type { RewriteMode } from "../../shared/pipeline/types";
import { RETENTION } from "../prompts/condense";
import { quotedSegments, textSimilarity } from "../prompts/util";

/** Share of an edited paragraph's longer words that may be new to the chapter. */
const NEW_WORDS: Record<RewriteMode, number> = { polish: 0.12, clean: 0.22, concise: 0.12, brief: 0.15 };
/** Always allowed, however short the paragraph. */
const NEW_WORDS_FREE = 2;
/** How alike a line of speech must stay when a mode may fix mistakes in it. */
const SPEECH_KEPT: Partial<Record<RewriteMode, number>> = { polish: 0.75, clean: 0.5 };
/** Paragraphs shorter than this may shrink freely. */
const PARA_MIN_WORDS = 25;

const LETTERS_RE = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
const NUMBER_RE = /(?<![\p{L}\p{N}])\d+(?:[.,:]\d+)*/gu;
const TERM_RE = /\[[^\]]+\]|【[^】]+】|「[^」]*」|『[^』]*』/g;
/** Scripts written without spaces: one character counts as one word. */
const UNSPACED_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0e7f]/g;
const FIRST_PERSON_RE = /(?<![\p{L}\p{N}'’])(?:I|I['’](?:m|d|ll|ve)|me|my|mine|myself)(?![\p{L}\p{N}])/gu;

export function lengthOf(text: string): number {
  const unspaced = text.match(UNSPACED_RE)?.length ?? 0;
  return unspaced + (text.replace(UNSPACED_RE, " ").match(/\S+/g)?.length ?? 0);
}

const lettersOf = (text: string) => (text.match(LETTERS_RE) ?? []).map((w) => w.toLowerCase().replace(/’/g, "'"));
/** Crude stem: enough to see "walked" and "walking" as the author's "walk". */
const stem = (w: string) => w.replace(/'.*$/, "").slice(0, 5);

/** Everything the author can be said to have written around here. */
export interface Vocabulary {
  words: ReadonlySet<string>;
  stems: ReadonlySet<string>;
}

export function vocabularyOf(texts: readonly string[]): Vocabulary {
  const words = new Set<string>();
  const stems = new Set<string>();
  for (const t of texts) {
    for (const w of lettersOf(t)) {
      words.add(w);
      stems.add(stem(w));
    }
  }
  return { words, stems };
}

/** British books quote speech with ‘…’, where the closing mark is also the apostrophe. */
function speechIn(text: string): string[] {
  const double = quotedSegments(text);
  const single = double.length > 0 ? [] : [...text.matchAll(/(?<![\p{L}\p{N}])‘((?:[^’]|’(?=\p{L}))*)’/gu)].map((m) => m[1]);
  return [...double, ...single].map((s) => s.replace(/\s+/g, " ").trim());
}

export const hasSpeech = (text: string) => speechIn(text).length > 0;

const narrationOf = (text: string) => text.replace(/“[^”]*”|"[^"]*"/g, " ").replace(/(?<![\p{L}\p{N}])‘(?:[^’]|’(?=\p{L}))*’/gu, " ");
const allOf = (text: string, re: RegExp): string[] => text.match(re) ?? [];
const countOf = (text: string, re: RegExp) => allOf(text, re).length;

/** `need` ⊆ `have`, counting repeats. Returns what is missing. */
function missing(need: string[], have: string[]): string[] {
  const left = [...have];
  return need.filter((n) => {
    const i = left.indexOf(n);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

function speechProblem(mode: RewriteMode, source: string, edit: string): string | null {
  const was = speechIn(source);
  const is = speechIn(edit);
  const similar = SPEECH_KEPT[mode];
  if (similar !== undefined) {
    if (was.length !== is.length) return "speech was added, removed or merged";
    return was.every((q, i) => q === is[i] || textSimilarity(q, is[i]) >= similar) ? null : "a line of speech was reworded; only fix mistakes in it";
  }
  if (mode === "concise") return was.length === is.length && was.every((q, i) => q === is[i]) ? null : "speech inside quotation marks must stay word for word";
  // brief: lines may go, but what is kept is the character's own words, in order.
  let from = 0;
  for (const q of is) {
    const bare = q.replace(/[\s.,!?…—–-]+$/, "");
    const at = was.findIndex((w, i) => i >= from && w.includes(bare));
    if (at < 0) return "speech that is kept must be word for word";
    from = at;
  }
  return was.length > 0 && is.length === 0 ? "keep at least one of the lines spoken here" : null;
}

/** Capitalised mid-sentence: a name (or a word the author treats as one). */
function namesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<=[\p{Ll}\p{N},;]['’)]?\s)\p{Lu}[\p{Ll}\p{M}]+/gu)) out.push(m[0].toLowerCase());
  return out;
}

export interface GuardInput {
  mode: RewriteMode;
  /** Both without emphasis marks. */
  source: string;
  edit: string;
  vocabulary: Vocabulary;
}

/** Why the edit can't be shown, or null when it can. */
export function rewriteProblem({ mode, source, edit, vocabulary }: GuardInput): string | null {
  const speech = speechProblem(mode, source, edit);
  if (speech) return speech;

  const before = lengthOf(source);
  const ratio = before ? lengthOf(edit) / before : 1;
  const limits = RETENTION[mode];
  if (before >= PARA_MIN_WORDS && ratio < limits.paraMin) return "too much was cut; this reads like a summary";
  const added = lengthOf(edit) - before;
  if (mode === "concise" || mode === "brief" ? added > 0 : ratio > 1.3 && added > 4) return "it came back longer than the original";

  const terms = { was: allOf(source, TERM_RE), is: allOf(edit, TERM_RE) };
  const numbers = { was: allOf(source, NUMBER_RE), is: allOf(edit, NUMBER_RE) };
  const newTerm = missing(terms.is, terms.was)[0];
  if (newTerm) return `${newTerm} is not in the original as written`;
  if (mode !== "brief") {
    const lostTerm = missing(terms.was, terms.is)[0];
    if (lostTerm) return `${lostTerm} must be kept exactly`;
    const lost = missing(numbers.was, numbers.is)[0];
    if (lost) return `the number ${lost} was lost`;
  }
  const invented = numbers.is.find((n) => !numbers.was.includes(n));
  if (invented) return `the number ${invented} is not in the original`;

  const name = namesIn(edit).find((n) => !vocabulary.words.has(n) && !vocabulary.stems.has(stem(n)));
  if (name) return `"${name}" is not a name from this chapter`;

  const wasI = countOf(narrationOf(source), FIRST_PERSON_RE);
  const isI = countOf(narrationOf(edit), FIRST_PERSON_RE);
  if ((wasI === 0 && isI > 0) || (wasI >= 2 && isI === 0 && ratio > 0.5)) return "the narrator's person changed (I / he / she)";

  for (const [mark, called] of [["—", "dashes"], [";", "semicolons"]] as const) {
    if (edit.split(mark).length > source.split(mark).length) return `${called} were added that the author did not use here`;
  }

  const long = lettersOf(edit).filter((w) => w.length > 3);
  const fresh = [...new Set(long.filter((w) => !vocabulary.words.has(w) && !vocabulary.stems.has(stem(w))))];
  if (fresh.length > Math.max(NEW_WORDS_FREE, Math.ceil(long.length * NEW_WORDS[mode]))) {
    return `too many words the author does not use here (${fresh.slice(0, 5).join(", ")})`;
  }
  return null;
}
