"use client";

/**
 * useTTS — read-aloud playback over the pipeline's SPEECH projection (AI_AUDIT §4.5, S2-8/S2-9).
 *
 * - Items are the displayed paragraphs' `RenderedPara.speech` (lexicon(speech) applied,
 *   `[data-tts-skip]` speaker badges excluded), so TTS reads exactly what's on the page.
 * - Position is tracked by ParaId and every long-running chain reads REFS only. When the variant
 *   changes mid-playback (concise/formatting lands), the current paragraph finishes and playback
 *   continues after `resolveIndex(currentParaId)` in the NEW items.
 * - Edge word boundaries are aligned to speech tokens (`alignBoundaries`); each token knows the
 *   DOM word it came from (`domWord`), which the page highlights with `wordRangesInNodes`.
 * - The word and the place in the paragraph go to `playhead`, not to state: a word is read several
 *   times a second, and the reader must not render for each.
 * - Premium voices (`@shared/tts/voices`) come without word timings, so their highlight is estimated,
 *   and are always made at normal speed: changing the speed never pays for a passage again.
 * - A paragraph is read as one or more clips (`planRef`): with a full cast, each speaker's lines
 *   are synthesized in their own voice and played back to back.
 */

import { useState, useCallback, useRef, useEffect, useMemo, type RefObject } from "react";
import type { ParaId, SpeechToken } from "@shared/pipeline/types";
import { alignBoundaries } from "@shared/pipeline/speech";
import type { SpeechClip } from "@shared/speech/types";
import { placeAt, placeMarks, type PlaceMark } from "@shared/speech/progress";
import { FREE_VOICE, isPaidVoice, splitForSpeech } from "@shared/tts/voices";
import type { EdgeVoice, TTSState, WordBoundary } from "../lib/types";
import { Playhead } from "../lib/playhead";
import type { ParagraphTiming } from "./useTTSMetrics";

/** One speakable paragraph, in page order. */
export interface TTSItem {
  id: ParaId;
  /** Index of the paragraph element on the page (`data-para-idx`). */
  index: number;
  text: string;
  tokens: SpeechToken[];
  /** Source paragraphs this item's text covers (itself first): a merge host also speaks the
   *  paragraphs merged into it, so playback must not continue into them after a variant swap. */
  covers?: ParaId[];
}

interface UseTTSOptions {
  items: TTSItem[];
  /**
   * Index into `items` of the item that now shows paragraph `id` (merge host / next visible),
   * or -1. Used after a variant swap; defaults to an exact id lookup.
   */
  resolveIndex?: (id: ParaId, items: TTSItem[]) => number;
  voice: string;
  rate: number;
  pitch: number;
  volume: number;
  autoAdvance: boolean;
  onChapterEnd: () => void;
  /** A paragraph was read to the end (read marks, frontier). */
  onParagraphDone?: (item: TTSItem) => void;
  onParagraphTiming?: (timing: ParagraphTiming) => void;
  /** Voices within a paragraph (full cast). Read when a paragraph starts; null = one voice. */
  planRef?: RefObject<((item: TTSItem) => SpeechClip[] | null) | null>;
}

interface SynthResult {
  audio: string;
  wordBoundaries: WordBoundary[];
  /** The speed already in the audio; the rest is applied while playing. */
  madeAt: number;
}

/** A voice said why it can't read this. */
class VoiceError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

type Span = { start: number; end: number; token: number };
/** Word times of the clip being heard, and the places between them. */
interface Track { spans: Span[]; marks: PlaceMark[] }

/** Word times by position in the text, for audio that comes without them. */
function estimateSpans(tokens: readonly SpeechToken[], textLength: number, durationMs: number): Span[] {
  return tokens.map((t, i) => ({
    start: (t.start / textLength) * durationMs,
    end: ((tokens[i + 1]?.start ?? textLength) / textLength) * durationMs,
    token: i,
  }));
}

/** Length in ms once known; 0 when the audio doesn't say in time (then no word lights up). */
function durationOf(audio: HTMLAudioElement): Promise<number> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve(Number.isFinite(audio.duration) ? audio.duration * 1000 : 0);
    };
    const timer = setTimeout(done, 3000);
    if (audio.readyState >= 1) done();
    else {
      audio.addEventListener("loadedmetadata", done, { once: true });
      audio.addEventListener("error", done, { once: true });
    }
  });
}

export interface TTSPlaybackState extends TTSState {
  /** ParaId being read (null when idle). */
  currentParaId: ParaId | null;
  /** Cast member being heard (null = the narrator). */
  speaker: string | null;
  /** Why reading aloud stopped by itself, in plain words. */
  error?: string;
}

/** Returns true if the text has no speakable content (empty, whitespace, or punctuation-only) */
export function isSpeakable(text: string | undefined): boolean {
  if (!text) return false;
  return text.replace(/[\s\p{P}\p{S}]/gu, "").length > 0;
}

const exactIndex = (id: ParaId, items: TTSItem[]) => items.findIndex((it) => it.id === id);

/** First speakable item at or after `from`, or -1. */
function nextSpeakableIn(list: TTSItem[], from: number): number {
  for (let i = Math.max(0, from); i < list.length; i++) if (isSpeakable(list[i].text)) return i;
  return -1;
}

/** Requests in flight at once: a dialogue page is many short clips and the engine rate-limits. */
const MAX_REQUESTS = 3;
/** Edge pads every clip with silence; inside a paragraph the next voice comes in after this. */
const TURN_GAP_MS = 160;

const clipKey = (it: TTSItem, c: SpeechClip) => `${it.id}\u0000${c.voice}\u0000${c.pitch}\u0000${it.text.slice(c.start, c.end)}`;

let voicesPromise: Promise<EdgeVoice[]> | null = null;
/** The voice list, fetched once per window. A failure is retried by the next caller. */
function loadVoices(): Promise<EdgeVoice[]> {
  voicesPromise ??= Promise.resolve(window.electronAPI?.ttsGetVoices() ?? []).then((v) => (Array.isArray(v) ? v : []));
  voicesPromise.catch(() => { voicesPromise = null; });
  return voicesPromise;
}

export function useTTS({
  items,
  resolveIndex,
  voice,
  rate,
  pitch,
  volume,
  autoAdvance,
  onChapterEnd,
  onParagraphDone,
  onParagraphTiming,
  planRef,
}: UseTTSOptions) {
  const [state, setState] = useState<TTSPlaybackState>({ status: "idle", currentParagraph: 0, currentParaId: null, speaker: null });
  const [voices, setVoices] = useState<EdgeVoice[]>([]);
  const [playhead] = useState(() => new Playhead());
  /** The item being spoken (as synthesized) and the token under the playhead. */
  const playingRef = useRef<{ item: TTSItem; token: number } | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const currentIdRef = useRef<ParaId | null>(null);
  const trackRef = useRef<Track | null>(null);
  const prefetchCache = useRef<Map<string, Promise<SynthResult | null>>>(new Map());
  const lastAudioEndRef = useRef<number | null>(null);
  /** Paused by the reader; also holds back the next clip of a paragraph. */
  const pausedRef = useRef(false);
  const requestsRef = useRef<{ active: number; waiting: (() => void)[] }>({ active: 0, waiting: [] });

  // Everything long-running reads refs (S2-8: no stale closures).
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const resolveRef = useRef(resolveIndex ?? exactIndex);
  resolveRef.current = resolveIndex ?? exactIndex;
  const autoAdvanceRef = useRef(autoAdvance);
  autoAdvanceRef.current = autoAdvance;
  const onChapterEndRef = useRef(onChapterEnd);
  onChapterEndRef.current = onChapterEnd;
  const onParagraphDoneRef = useRef(onParagraphDone);
  onParagraphDoneRef.current = onParagraphDone;
  const onParagraphTimingRef = useRef(onParagraphTiming);
  onParagraphTimingRef.current = onParagraphTiming;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const pitchRef = useRef(pitch);
  pitchRef.current = pitch;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  useEffect(() => {
    loadVoices().then(setVoices).catch(() => {});
  }, []);

  // Voice settings changed: cached audio no longer matches.
  useEffect(() => {
    prefetchCache.current.clear();
  }, [voice, rate, pitch, volume]);

  useEffect(() => {
    const session = sessionRef;
    return () => {
      session.current++;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const stopWordTracking = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  /**
   * DOM word to highlight. The token index is mapped through the CURRENT items, so after a
   * variant swap (e.g. a speaker badge added) the highlight follows the new markup; when the
   * paragraph's speech text itself changed, there is no reliable word → no word highlight.
   */
  const domWordOf = useCallback((item: TTSItem, token: number): number => {
    if (token < 0) return -1;
    const now = itemsRef.current.find((it) => it.id === item.id);
    return now && now.text === item.text ? now.tokens[token]?.domWord ?? -1 : -1;
  }, []);

  const setPlaying = useCallback((item: TTSItem | null) => {
    playingRef.current = item && { item, token: -1 };
    playhead.move(item?.index ?? -1, 0, -1);
  }, [playhead]);

  useEffect(() => {
    const p = playingRef.current;
    if (p) playhead.move(playhead.index, playhead.frac, domWordOf(p.item, p.token));
  }, [items, playhead, domWordOf]);

  const startWordTracking = useCallback((item: TTSItem) => {
    const track = trackRef.current;
    if (!track) return;
    const { spans, marks } = track;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    let last = -2;
    const tick = () => {
      const audio = audioRef.current;
      if (!audio) return;
      if (!audio.paused) {
        const ms = audio.currentTime * 1000;
        const ahead = ms + 20;
        let tok = -1;
        for (const s of spans) {
          if (ahead >= s.start && ahead < s.end) { tok = s.token; break; }
        }
        if (tok === -1) {
          for (let i = spans.length - 1; i >= 0; i--) {
            if (ms >= spans[i].start) { tok = spans[i].token; break; }
          }
        }
        const fresh = tok !== last;
        if (fresh) {
          last = tok;
          playingRef.current = { item, token: tok };
        }
        const word = fresh ? domWordOf(item, tok) : playhead.word;
        playhead.move(item.index, item.text.length ? placeAt(marks, ms) / item.text.length : 0, word);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [playhead, domWordOf]);

  const callTTSAPI = useCallback(async (text: string, voiceName: string, clipPitch: number): Promise<SynthResult | null> => {
    const ttsRate = Math.min(rateRef.current, 2);
    const rateStr = `${ttsRate >= 1 ? "+" : ""}${Math.round((ttsRate - 1) * 100)}%`;
    const hz = pitchRef.current + clipPitch;
    const pitchStr = `${hz >= 0 ? "+" : ""}${hz}Hz`;
    const volStr = `${volumeRef.current}%`;
    const res = await window.electronAPI?.ttsSynthesize(text, voiceName, rateStr, pitchStr, volStr);
    if (!res) return null;
    if ("error" in res) throw new VoiceError(res.error.code, res.error.message);
    return { ...res, madeAt: isPaidVoice(voiceName) ? 1 : ttsRate };
  }, []);

  /** Synthesize with at most `MAX_REQUESTS` in flight; dropped if playback moved on meanwhile. */
  const request = useCallback(async (text: string, clip: SpeechClip): Promise<SynthResult | null> => {
    const session = sessionRef.current;
    const q = requestsRef.current;
    if (q.active >= MAX_REQUESTS) await new Promise<void>((go) => q.waiting.push(go));
    else q.active++;
    try {
      if (session !== sessionRef.current) return null;
      const tryVoice = async (voiceName: string, clipPitch: number) => {
        try {
          return await callTTSAPI(text, voiceName, clipPitch);
        } catch (err) {
          // Some services refuse a violent or explicit passage: a free voice reads that one.
          if (!(err instanceof VoiceError && err.code === "content_filtered") || session !== sessionRef.current) throw err;
          return callTTSAPI(text, FREE_VOICE, 0);
        }
      };
      try {
        return await tryVoice(clip.voice, clip.pitch);
      } catch (err) {
        // A character's voice may be gone from the engine: the narrator reads the line instead.
        if (clip.voice === voiceRef.current || session !== sessionRef.current) throw err;
        return await tryVoice(voiceRef.current, 0);
      }
    } finally {
      const next = q.waiting.shift();
      if (next) next(); // hands over this slot
      else q.active--;
    }
  }, [callTTSAPI]);

  /** The clips of a paragraph: one per voice, or the whole text in the narrator's. */
  const clipsOf = useCallback((it: TTSItem): SpeechClip[] => {
    if (!isSpeakable(it.text)) return [];
    const planned = planRef?.current?.(it);
    const clips = planned?.length ? planned : [{ start: 0, end: it.text.length, voice: voiceRef.current, pitch: 0, speaker: null }];
    return clips.flatMap((c) => (isPaidVoice(c.voice) ? splitForSpeech(it.text, c.start, c.end).map(([start, end]) => ({ ...c, start, end })) : [c]));
  }, [planRef]);

  const load = useCallback((it: TTSItem, clip: SpeechClip): Promise<SynthResult | null> => {
    const key = clipKey(it, clip);
    let p = prefetchCache.current.get(key);
    if (!p) {
      p = request(it.text.slice(clip.start, clip.end), clip);
      p.catch(() => {}); // reported when the clip is played
      prefetchCache.current.set(key, p);
    }
    return p;
  }, [request]);

  /**
   * Where to continue after `id` finished: resolves through a variant swap. `covers` are the
   * paragraphs the finished item spoke (a merge host's merged paragraphs): they are skipped even
   * if the new variant shows them separately again (format switched off mid-paragraph, QA-P2-1).
   */
  const nextAfter = useCallback((id: ParaId, sourceIndex: number, covers?: readonly ParaId[]): number => {
    const list = itemsRef.current;
    const spoken = new Set(covers ?? []);
    const skipSpoken = (n: number): number => {
      while (n >= 0 && spoken.has(list[n].id)) n = nextSpeakableIn(list, n + 1);
      return n;
    };
    let i = exactIndex(id, list);
    if (i >= 0) return skipSpoken(nextSpeakableIn(list, i + 1));
    i = resolveRef.current(id, list);
    if (i < 0) {
      // Unknown id: continue at the first item after the old position.
      const k = list.findIndex((it) => it.index > sourceIndex);
      return k < 0 ? -1 : skipSpoken(nextSpeakableIn(list, k));
    }
    // Dropped → the resolved paragraph hasn't been read yet; merged → its host already has.
    return skipSpoken(nextSpeakableIn(list, list[i].index > sourceIndex ? i : i + 1));
  }, []);

  const prefetch = useCallback((after: number) => {
    const n = nextSpeakableIn(itemsRef.current, after + 1);
    if (n < 0) return;
    const it = itemsRef.current[n];
    for (const c of clipsOf(it)) void load(it, c);
  }, [clipsOf, load]);

  /** Play one clip to its end. Resolves at once when playback was stopped or moved elsewhere. */
  const playClip = useCallback(async (it: TTSItem, clip: SpeechClip, result: SynthResult, session: number, more: boolean) => {
    const words = result.wordBoundaries.filter((b) => (b as { type?: string }).type !== "SentenceBoundary");
    // The clip's own words, with offsets into its text.
    const first = it.tokens.findIndex((t) => t.end > clip.start);
    const own = it.tokens
      .filter((t) => t.end > clip.start && t.start < clip.end)
      .map((t) => ({ ...t, start: Math.max(t.start, clip.start) - clip.start, end: Math.min(t.end, clip.end) - clip.start }));
    const map = alignBoundaries(own, it.text.slice(clip.start, clip.end), words);
    const timed: Span[] = words.map((b, i) => ({ start: b.offset / 10_000, end: (b.offset + b.duration) / 10_000, token: map[i] }));
    const lastWordMs = timed[timed.length - 1]?.end;

    const audio = new Audio(`data:audio/mp3;base64,${result.audio}`);
    const spans = timed.length ? timed : estimateSpans(own, clip.end - clip.start, await durationOf(audio));
    if (session !== sessionRef.current) return { startedAt: 0, words: 0 };
    const placed = spans.map((s) => ({ ...s, token: s.token < 0 ? -1 : s.token + first }));
    trackRef.current = { spans: placed, marks: placeMarks(placed, it.tokens, clip.start, clip.end) };
    audioRef.current = audio;
    audio.volume = volumeRef.current / 100;
    audio.playbackRate = rateRef.current / result.madeAt;

    let startedAt = 0;
    let watch: ReturnType<typeof setInterval> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error("Audio playback error"));
        watch = setInterval(() => {
          if (session !== sessionRef.current) resolve();
          else if (more && lastWordMs && audio.currentTime * 1000 >= lastWordMs + TURN_GAP_MS) resolve();
        }, 40);
        const begin = () => {
          startedAt = Date.now();
          setState({ status: "playing", currentParagraph: it.index, currentParaId: it.id, speaker: clip.speaker });
          startWordTracking(it);
        };
        if (pausedRef.current) {
          // Paused between two voices: `resume` starts this clip.
          audio.addEventListener("play", begin, { once: true });
          return;
        }
        audio.play().then(() => {
          if (session !== sessionRef.current) { audio.pause(); resolve(); return; }
          begin();
          if (pausedRef.current) { audio.pause(); setState((s) => ({ ...s, status: "paused" })); }
        }).catch(reject);
      });
    } finally {
      clearInterval(watch);
    }
    if (session === sessionRef.current) {
      audio.pause();
      audioRef.current = null;
      stopWordTracking();
    }
    return { startedAt, words: words.length || own.length };
  }, [startWordTracking, stopWordTracking]);

  const speak = useCallback(async (at: number, session: number): Promise<void> => {
    const it = itemsRef.current[at];
    if (!it || session !== sessionRef.current) return;
    currentIdRef.current = it.id;
    const clips = clipsOf(it);
    setState({ status: pausedRef.current ? "paused" : "synthesizing", currentParagraph: it.index, currentParaId: it.id, speaker: clips[0]?.speaker ?? null });
    setPlaying(it);

    try {
      const gapStart = lastAudioEndRef.current ?? Date.now();
      let firstStart = 0;
      let playbackMs = 0;
      let words = 0;
      for (const c of clips) void load(it, c);
      for (let i = 0; i < clips.length; i++) {
        const result = await load(it, clips[i]);
        if (session !== sessionRef.current) return;
        if (!result) continue;
        if (i === 0) prefetch(at);
        const played = await playClip(it, clips[i], result, session, i < clips.length - 1);
        if (session !== sessionRef.current) return;
        const end = Date.now();
        if (played.startedAt > 0) {
          firstStart ||= played.startedAt;
          playbackMs += end - played.startedAt;
          words += played.words;
        }
        lastAudioEndRef.current = end;
      }
      for (const c of clips) prefetchCache.current.delete(clipKey(it, c));
      if (firstStart === 0) {
        const n = nextAfter(it.id, it.index, it.covers);
        if (n >= 0) return speak(n, session);
        throw new Error("synthesis failed");
      }
      onParagraphTimingRef.current?.({ rate: rateRef.current, wordCount: words, playbackMs, gapMs: firstStart - gapStart });
      onParagraphDoneRef.current?.(it);

      const n = nextAfter(it.id, it.index, it.covers);
      if (n >= 0) return speak(n, session);
      setState({ status: "idle", currentParagraph: it.index, currentParaId: null, speaker: null });
      setPlaying(null);
      currentIdRef.current = null;
      if (autoAdvanceRef.current) onChapterEndRef.current();
    } catch (err) {
      if (session === sessionRef.current) {
        stopWordTracking();
        prefetchCache.current.clear();
        const error = err instanceof VoiceError ? err.message : navigator.onLine ? "The voice didn’t answer. Try again, or choose another voice." : "Reading aloud needs the internet. It stopped here.";
        setState({ status: "idle", currentParagraph: it.index, currentParaId: null, speaker: null, error });
        setPlaying(null);
      }
    }
  }, [clipsOf, load, playClip, nextAfter, prefetch, stopWordTracking, setPlaying]);

  /** Start at the first speakable item at or after page paragraph `index` (default: current). */
  const playFrom = useCallback((index?: number) => {
    const session = ++sessionRef.current;
    pausedRef.current = false;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    stopWordTracking();
    prefetchCache.current.clear();
    const list = itemsRef.current;
    let at: number;
    if (index === undefined) {
      const cur = currentIdRef.current;
      at = cur ? Math.max(0, exactIndex(cur, list)) : 0;
    } else {
      at = list.findIndex((it) => it.index >= index);
    }
    at = at < 0 ? -1 : nextSpeakableIn(itemsRef.current, at);
    if (at < 0) return;
    void speak(at, session);
  }, [speak, stopWordTracking]);

  const pause = useCallback(() => {
    // While synthesizing, the clip on its way waits for `resume` instead of starting.
    if (state.status !== "playing" && state.status !== "synthesizing") return;
    pausedRef.current = true;
    audioRef.current?.pause();
    stopWordTracking();
    setState((s) => ({ ...s, status: "paused" }));
  }, [state.status, stopWordTracking]);

  const resume = useCallback(() => {
    if (state.status !== "paused") return;
    pausedRef.current = false;
    const audio = audioRef.current;
    audio?.play().catch(() => {});
    setState((s) => ({ ...s, status: audio ? "playing" : "synthesizing" }));
    if (playingRef.current) startWordTracking(playingRef.current.item);
  }, [state.status, startWordTracking]);

  const stop = useCallback(() => {
    sessionRef.current++;
    pausedRef.current = false;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    stopWordTracking();
    prefetchCache.current.clear();
    trackRef.current = null;
    currentIdRef.current = null;
    lastAudioEndRef.current = null;
    setPlaying(null);
    setState({ status: "idle", currentParagraph: 0, currentParaId: null, speaker: null });
  }, [stopWordTracking, setPlaying]);

  const skipNext = useCallback(() => {
    const cur = currentIdRef.current;
    const list = itemsRef.current;
    const i = cur ? exactIndex(cur, list) : -1;
    const n = nextSpeakableIn(itemsRef.current, i + 1);
    if (n >= 0) playFrom(list[n].index);
  }, [playFrom]);

  const skipPrev = useCallback(() => {
    const cur = currentIdRef.current;
    const list = itemsRef.current;
    const i = cur ? exactIndex(cur, list) : -1;
    for (let k = i - 1; k >= 0; k--) {
      if (isSpeakable(list[k].text)) {
        playFrom(list[k].index);
        return;
      }
    }
  }, [playFrom]);

  const togglePlay = useCallback(() => {
    if (state.status === "paused") resume();
    else playFrom();
  }, [state.status, resume, playFrom]);

  const actions = useMemo(
    () => ({ play: togglePlay, playFrom, pause, stop, skipNext, skipPrev }),
    [togglePlay, playFrom, pause, stop, skipNext, skipPrev],
  );

  return { state, voices, playhead, actions };
}

export type TTSActions = ReturnType<typeof useTTS>["actions"];
