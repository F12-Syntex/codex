/**
 * Full-cast read-aloud contracts: who says each line, and which voice each speaker has.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import type { ParaId } from "../pipeline/types";

export type VoiceGender = "female" | "male" | "nonbinary" | "unknown";
export type VoiceAge = "child" | "teen" | "adult" | "elderly" | "unknown";

/** One character's voice in one book (`voice_cast` row). */
export interface CastMember {
  /** `nameKey(name)`: identity of the row within the book. */
  key: string;
  name: string;
  /** Wiki entry, once the name is known there. Rows also match by name, so merges are harmless. */
  entityId?: string;
  gender: VoiceGender;
  age: VoiceAge;
  /** Edge voice short name, e.g. "en-US-AvaNeural", or a premium voice id (`shared/tts/voices.ts`). */
  voice: string;
  /** Pitch shift in Hz, on top of the reader's own pitch setting. */
  pitch: number;
  /** Chosen by the reader: never reassigned automatically. */
  pinned: boolean;
}

/** A character the attribution may name. `names[0]` is the canonical name. */
export interface RosterEntry {
  id: string;
  names: string[];
}

/** A stretch of a paragraph: narration, or one quoted line (marks included). */
export interface DialogueSpan {
  start: number;
  end: number;
  quote: boolean;
}

/** Speaker of one quote: a name, null = not speech (read by the narrator), undefined = unknown. */
export type LineSpeaker = string | null | undefined;

export interface SpeakerProfile {
  name: string;
  gender: VoiceGender;
  age: VoiceAge;
}

/** `chapter.speakers` input: one chunk of a chapter. */
export interface SpeakersInput {
  book: string;
  paras: { id: ParaId; text: string; quotes: [number, number][] }[];
  /** Characters known at the reader's position (never later ones). */
  roster: string[][];
  /** Speakers named earlier in this chapter, so the same person keeps one name. */
  known: string[];
  /** The last lines before this chunk, for turn-taking. */
  before: { speaker: string; line: string }[];
}

export interface SpeakersOutput {
  /** Per paragraph, one entry per quote: a name, null (not speech) or "" (could not tell). */
  lines: Record<ParaId, (string | null)[]>;
  speakers: SpeakerProfile[];
}

/** One request to the speech engine: a slice of a paragraph read in one voice. */
export interface SpeechClip {
  start: number;
  end: number;
  voice: string;
  /** Hz, relative to the reader's pitch setting. */
  pitch: number;
  /** Cast member key, or null for the narrator. */
  speaker: string | null;
}

/** `book:cast:*` channels. */
export interface SpeechRpcMap {
  "book:cast:list": (filePath: string) => CastMember[];
  /** Upserts by key; returns the whole cast. */
  "book:cast:save": (filePath: string, members: CastMember[]) => CastMember[];
}
