/** The chapter as time: who speaks from when to when. Times are estimates, from the length of the text. */

import type { SpeechClip } from "@shared/speech/types";
import type { TTSItem } from "../../hooks/useTTS";

export interface Turn {
  /** Cast member, or null for the narrator. */
  speaker: string | null;
  /** Paragraph on the page, for playing from here. */
  index: number;
  start: number;
  end: number;
}

export interface Timeline {
  turns: Turn[];
  /** Start and length of each item, in seconds, by paragraph index. */
  items: Map<number, { start: number; length: number }>;
  total: number;
}

export function buildTimeline(items: readonly TTSItem[], total: number, plan: ((item: TTSItem) => SpeechClip[] | null) | null): Timeline {
  const chars = items.reduce((n, it) => n + it.text.length, 0);
  const perChar = chars ? total / chars : 0;
  const turns: Turn[] = [];
  const spans: Timeline["items"] = new Map();
  let at = 0;
  for (const it of items) {
    const clips = plan?.(it) ?? [{ start: 0, end: it.text.length, speaker: null }];
    for (const c of clips) turns.push({ speaker: c.speaker, index: it.index, start: at + c.start * perChar, end: at + c.end * perChar });
    spans.set(it.index, { start: at, length: it.text.length * perChar });
    at += it.text.length * perChar;
  }
  return { turns, items: spans, total: at };
}

export interface Lane {
  key: string;
  speaker: string | null;
  turns: Turn[];
}

/**
 * One lane per voice, in the order they first speak. Whoever hasn't spoken by paragraph `reached`
 * shares one unnamed lane: a name further on would give away who turns up.
 */
export function lanesOf(turns: readonly Turn[], reached: number): { heard: Lane[]; ahead: Turn[] } {
  const lanes = new Map<string | null, Turn[]>([[null, []]]);
  for (const t of turns) {
    const lane = lanes.get(t.speaker);
    if (lane) lane.push(t);
    else lanes.set(t.speaker, [t]);
  }
  const heard: Lane[] = [];
  const ahead: Turn[] = [];
  for (const [speaker, own] of lanes) {
    if (speaker === null || own[0].index <= reached) heard.push({ key: speaker ?? "", speaker, turns: own });
    else ahead.push(...own);
  }
  return { heard, ahead: ahead.sort((a, b) => a.start - b.start) };
}

/** "4:05", "1:02:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}
