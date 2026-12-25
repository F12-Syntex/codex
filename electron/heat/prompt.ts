/** What the model sees when it scores chapters. PURE. */

import { asData, dataRule, squash } from "../assistant/reading-scope";
import { excerpt } from "../ai/tasks/recap";
import { heatOf } from "../shared/heat/types";
import type { SourceChapter } from "../shared/pipeline/types";
import type { HeatRow } from "./store";

export const CHAPTER_CHARS = 30_000;
const RECENT = 10;

const SYSTEM = [
  "You score chapters of a novel by heat: how much a chapter matters to the person reading it, from 0 to 100.",
  "Heat is personal, not objective, and says nothing about the quality of the writing. Ask: would someone invested in this story remember this chapter, tell a friend about it, or have waited for it?",
  "",
  "What raises heat depends on the story. In cultivation or progression novels it is a breakthrough to a new level, an overpowered item or skill, a rival crushed. Elsewhere it may be a death, a betrayal, a secret coming out, a confession, a plan paying off, a reversal. These are examples, not a list: work out what this story makes its reader care about.",
  "What happened counts, not how loudly it is told. A long fight that changes nothing is cooler than a quiet line that changes everything. Preparation, travel, shopping and explanations are cool unless something turns on them.",
  "",
  "Scale: 0-20 almost nothing happens; 21-40 ordinary chapter; 41-60 real progress; 61-80 a big moment; 81-100 one of the moments of the whole story, about one chapter in twenty. Use exact numbers across the whole scale, and score against this story's own earlier chapters. With no earlier chapters, this one sets the baseline: most openings belong between 30 and 60.",
  "",
  "Where the reader gave their own score, theirs is right and yours was wrong. Find what they care about more or less than you assumed, and score as they would.",
  "",
  "Reply with JSON only:",
  '{"chapters": [{"key": "a", "heat": 57, "reason": "..."}], "learned": "..."}',
  "One entry for every chapter given, under its key.",
  "reason: one plain sentence, at most 20 words, naming the event that decided the score, or saying that little happens. Only what happens in that chapter. No mention of scores.",
  "learned: your updated notes for scoring later chapters, at most 90 words: what kind of story this is, what counts as big in it, what is routine by now, what this reader cares about. Keep what still holds from the earlier notes. No plot summary, nothing about other books.",
].join("\n");

const line = (r: HeatRow) => `"${squash(r.title).slice(0, 80)}": ${heatOf(r)}${r.reason ? `. ${squash(r.reason)}` : ""}`;
const corrected = (r: HeatRow) =>
  `"${squash(r.title).slice(0, 80)}": reader ${r.reader}${r.ai === null ? "" : `, you ${r.ai}`}${r.reason ? `. ${squash(r.reason)}` : ""}`;

export const keyOf = (i: number): string => String.fromCharCode(97 + i);

export interface HeatPromptInput {
  bookTitle: string;
  learned: string;
  /** Scored chapters before these, in order. */
  earlier: HeatRow[];
  corrections: HeatRow[];
  otherBooks: HeatRow[];
  chapters: SourceChapter[];
}

export function buildHeatPrompt(p: HeatPromptInput): { system: string; user: string } {
  // The first score set the baseline, the latest ones say what is normal now.
  const known = p.earlier.length > RECENT + 1 ? [p.earlier[0], ...p.earlier.slice(-RECENT)] : p.earlier;
  const part = (title: string, lines: string[]) => (lines.length ? `${title}\n${lines.join("\n")}` : "");
  const notes = [
    p.bookTitle && `Book: ${p.bookTitle}`,
    p.learned && `Your notes so far: ${p.learned}`,
    part("Chapters scored before:", known.map(line)),
    part("Scores the reader gave in this book:", p.corrections.map(corrected)),
    part("Scores the reader gave in other books:", p.otherBooks.map(corrected)),
  ].filter(Boolean).join("\n\n");
  const text = p.chapters
    .map((c, i) => `Chapter key ${keyOf(i)}, "${squash(c.title)}" (chapter ${c.index + 1} of the file)\n${excerpt(c, CHAPTER_CHARS)}`)
    .join("\n\n=====\n\n");
  return {
    system: `${SYSTEM}\n\n${dataRule("notes")} ${dataRule("chapters")}`,
    user: `${asData("notes", notes || "Nothing scored yet.")}\n\n${asData("chapters", text)}`,
  };
}
