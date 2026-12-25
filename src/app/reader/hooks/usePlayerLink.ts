"use client";

/**
 * The open book's side of the player bar: says what is playing and how far along it is, and carries
 * out what the bar asks for. Time is an estimate from the words of the chapter at the current speed
 * (`useTTSMetrics`, which learns from every paragraph read); in silence it stands for the page.
 */

import { useEffect, useMemo, useRef } from "react";
import { clearPlayer, publishPlayer, type PlayerControls } from "@/lib/shell/player";
import type { OpenBook, ReaderMode } from "@/lib/shell/reader-session";
import { isSpeakable, type TTSItem, type TTSPlaybackState } from "./useTTS";

interface PlayerLinkOptions {
  book: OpenBook;
  chapterIndex: number;
  chapterTitle: string;
  items: TTSItem[];
  state: TTSPlaybackState;
  /** Word being spoken in the current paragraph (-1 = none). */
  wordIndex: number;
  /** About to read, waiting for the chapter or the voices. */
  pending: boolean;
  /** Paragraph reading would start from. */
  from: number;
  rate: number;
  /** Seconds to read `words` in `paragraphs` aloud. */
  estimate: (rate: number, words: number, paragraphs: number) => number;
  mode: ReaderMode;
  helpOpen: boolean;
  /** Nothing to read aloud here (a contents page, pictures). */
  silent: boolean;
  play: () => void;
  pause: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onSeekParagraph: (index: number) => void;
  onSeekPage: (fraction: number) => void;
  onRateChange: (rate: number) => void;
  onModeChange: (mode: ReaderMode) => void;
  onToggleHelp: () => void;
}

export function usePlayerLink(o: PlayerLinkOptions): void {
  const { book, chapterIndex, chapterTitle, items, state, wordIndex, pending, from, rate, estimate, mode, helpOpen, silent } = o;

  /** Words before each paragraph read aloud, and in all of them. */
  const words = useMemo(() => {
    const said = items.filter((it) => isSpeakable(it.text));
    const before: number[] = [];
    let total = 0;
    for (const it of said) {
      before.push(total);
      total += it.tokens.length;
    }
    return { said, before, total };
  }, [items]);

  const speaking = state.status !== "idle";
  const at = speaking
    ? words.said.findIndex((it) => it.id === state.currentParaId)
    : words.said.findIndex((it) => it.index >= from);
  const done = at < 0 ? 0 : words.before[at] + (speaking ? Math.min(Math.max(0, wordIndex), words.said[at].tokens.length) : 0);
  const total = silent || words.total === 0 ? 0 : Math.round(estimate(rate, words.total, words.said.length));
  const elapsed = words.total === 0 ? 0 : Math.round((done / words.total) * total);

  const status = pending || state.status === "synthesizing" ? "loading" : state.status;
  const hasPrev = o.onPrev !== null;
  const hasNext = o.onNext !== null;

  const latest = useRef({ ...o, words, speaking });
  useEffect(() => { latest.current = { ...o, words, speaking }; });

  const controls = useMemo<PlayerControls>(() => ({
    play: () => latest.current.play(),
    pause: () => latest.current.pause(),
    prev: hasPrev ? () => latest.current.onPrev?.() : null,
    next: hasNext ? () => latest.current.onNext?.() : null,
    seek: (fraction) => {
      const { words: w, state: s, onSeekParagraph, onSeekPage } = latest.current;
      if (s.status === "playing" || s.status === "synthesizing") {
        const i = w.before.findLastIndex((n) => n <= fraction * w.total);
        if (i >= 0) onSeekParagraph(w.said[i].index);
      } else onSeekPage(fraction);
    },
    setRate: (r) => latest.current.onRateChange(r),
    setMode: (m) => latest.current.onModeChange(m),
    toggleHelp: () => latest.current.onToggleHelp(),
  }), [hasPrev, hasNext]);

  const { filePath, title, author, cover } = book;
  useEffect(() => {
    publishPlayer({ filePath, title, author, cover, chapterTitle, chapterIndex, status, elapsed, total, rate, mode, helpOpen, silent }, controls);
  }, [filePath, title, author, cover, chapterTitle, chapterIndex, status, elapsed, total, rate, mode, helpOpen, silent, controls]);

  useEffect(() => clearPlayer, []);
}
