/**
 * The author's voice notes: read from the book's `voice` artifact, or made once from a few passages
 * spread over the book and stored there. Runs inside the rewrite task, so it is paid for only by
 * readers who use a reading mode. Best effort: without notes a rewrite still works, guided by the
 * text itself.
 */

import type { ChapterId, SourceChapter } from "../../shared/pipeline/types";
import { gameProfile, type GameProfile } from "../../shared/pipeline/game";
import { verbatimParaIds } from "../../shared/pipeline/protected";
import { VOICE_MAX_NOTES, VOICE_NOTE_MAX_CHARS, buildVoiceMessages } from "../prompts/voice";
import { hashOf } from "../prompts/util";
import { isCancellation, type ChapterTaskContext } from "./chapter-task";

export const VOICE_VERSION = 1;
/** Stands in for a chapter id on artifacts that belong to the whole book. */
export const BOOK_CHAPTER_ID: ChapterId = "book";

const PASSAGES = 3;
const PASSAGE_CHARS = 2400;
/** Shorter chapters are front matter, notices or interludes: not typical of the prose. */
const TYPICAL_CHARS = 1500;

export interface VoiceNotes {
  notes: string[];
}

/** Running text from a fifth of the way in (chapter openings are often untypical). */
function passageOf(ch: SourceChapter, game: GameProfile): string {
  const skip = verbatimParaIds(ch.paras, game);
  const paras = ch.paras.filter((p) => !skip.has(p.id));
  const total = paras.reduce((n, p) => n + p.text.length, 0);
  let before = 0;
  let out = "";
  for (const p of paras) {
    const room = PASSAGE_CHARS - out.length;
    if (room <= 0) break;
    if (total > PASSAGE_CHARS * 1.5 && before < total * 0.2) { before += p.text.length; continue; }
    out += `${out ? "\n" : ""}${p.text.slice(0, room)}`;
  }
  return out.trim();
}

export function voicePassages(chapters: readonly SourceChapter[]): string[] {
  const size = (c: SourceChapter) => c.paras.reduce((n, p) => n + (p.kind === "text" ? p.text.length : 0), 0);
  const typical = chapters.filter((c) => size(c) >= TYPICAL_CHARS);
  const from = typical.length ? typical : [...chapters].sort((a, b) => size(b) - size(a)).slice(0, 1);
  const at = Array.from({ length: Math.min(PASSAGES, from.length) }, (_, i, all = Math.min(PASSAGES, from.length)) => Math.floor((i * from.length) / all));
  const game = gameProfile(chapters);
  return at.map((i) => passageOf(from[i], game)).filter(Boolean);
}

export function cleanNotes(value: unknown): string[] {
  const list = value && typeof value === "object" ? (value as { notes?: unknown }).notes : null;
  if (!Array.isArray(list)) return [];
  return list
    .filter((n): n is string => typeof n === "string" && n.trim() !== "")
    .map((n) => n.replace(/\s+/g, " ").trim().slice(0, VOICE_NOTE_MAX_CHARS))
    .slice(0, VOICE_MAX_NOTES);
}

export async function voiceNotes(book: string, ctx: ChapterTaskContext): Promise<string[]> {
  const filePath = ctx.scope?.filePath;
  if (!filePath) return [];
  const stored = () => {
    const a = ctx.artifacts.get<VoiceNotes>(filePath, BOOK_CHAPTER_ID, "voice");
    return a && a.taskVersion === VOICE_VERSION ? a.data.notes : null;
  };
  try {
    const known = stored();
    if (known) return known;
    const { chapters } = await ctx.books.getBook(filePath);
    const passages = voicePassages(chapters);
    if (passages.length === 0) return [];
    const { value, completion } = await ctx.completeJson({
      role: "rewrite",
      messages: buildVoiceMessages(book, passages),
      temperature: 0.2,
      maxTokens: 1200,
      check: (v) => (cleanNotes(v).length >= 3 ? undefined : ['Expected {"notes": [string, ...]} with 6 to 10 notes']),
    });
    // Two chapters may have asked at once: the first answer stays, so both sound the same from here on.
    const first = stored();
    if (first) return first;
    const data: VoiceNotes = { notes: cleanNotes(value) };
    ctx.artifacts.put<VoiceNotes>({
      filePath, chapterId: BOOK_CHAPTER_ID, chapterIndex: -1, kind: "voice", variant: "",
      sourceHash: hashOf(passages), baseHash: "", taskVersion: VOICE_VERSION, model: completion.model,
      artifactHash: hashOf(data.notes), data, createdAt: Date.now(),
    });
    return data.notes;
  } catch (err) {
    if (isCancellation(err, ctx.signal)) throw err;
    ctx.log("warn", "rewrite: no voice notes for this book; going by the text alone", err);
    return [];
  }
}
