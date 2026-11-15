"use client";

/**
 * Free premium-voice previews: plays the clips shipped in `public/voice-previews/` (generated once by
 * `yarn voice-previews`), so hearing a voice never touches the OpenRouter key. One audio element for
 * the whole picker; starting a preview stops the previous one.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  VOICE_PREVIEW_DIR, VOICE_PREVIEW_MANIFEST, previewKey, type VoicePreviewManifest,
} from "@shared/tts/previews";

let manifestPromise: Promise<Record<string, string>> | null = null;

function loadClips(): Promise<Record<string, string>> {
  manifestPromise ??= fetch(`/${VOICE_PREVIEW_DIR}/${VOICE_PREVIEW_MANIFEST}`)
    .then((r) => (r.ok ? (r.json() as Promise<VoicePreviewManifest>) : null))
    .then((m) => (m && m.clips && typeof m.clips === "object" ? m.clips : {}))
    .catch(() => {
      manifestPromise = null; // let a later open retry
      return {};
    });
  return manifestPromise;
}

export interface VoicePreview {
  /** True when this exact model + voice has a free clip. */
  has: (model: string, voice: string) => boolean;
  /** Play (or, if it's the one playing, stop) a voice's clip. */
  toggle: (model: string, voice: string) => void;
  stop: () => void;
  /** `model|voice` of the clip playing now. */
  playingKey: string | null;
}

export function useVoicePreview({ enabled, volume, onStart }: {
  /** Load the manifest only once the picker is open. */
  enabled: boolean;
  /** 0–100, the Read Aloud volume. */
  volume: number;
  /** Called before a clip starts (pause the reader's own playback). */
  onStart?: () => void;
}): VoicePreview {
  const [clips, setClips] = useState<Record<string, string>>({});
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadClips().then((c) => { if (alive) setClips(c); });
    return () => { alive = false; };
  }, [enabled]);

  const stop = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.onended = a.onerror = null;
      a.pause();
      audioRef.current = null;
    }
    setPlayingKey(null);
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = Math.max(0, Math.min(1, volume / 100));
  }, [volume]);

  // Stop when the picker closes or the panel unmounts.
  useEffect(() => { if (!enabled) stop(); }, [enabled, stop]);
  useEffect(() => stop, [stop]);

  const has = useCallback((model: string, voice: string) => !!clips[previewKey(model, voice)], [clips]);

  const toggle = useCallback((model: string, voice: string) => {
    const key = previewKey(model, voice);
    const file = clips[key];
    if (!file) return;
    if (playingKey === key) { stop(); return; }
    stop();
    onStartRef.current?.();
    const a = new Audio(`/${VOICE_PREVIEW_DIR}/${encodeURIComponent(file)}`);
    a.volume = Math.max(0, Math.min(1, volume / 100));
    a.onended = a.onerror = () => {
      if (audioRef.current === a) { audioRef.current = null; setPlayingKey(null); }
    };
    audioRef.current = a;
    setPlayingKey(key);
    a.play().catch(() => {
      if (audioRef.current === a) { audioRef.current = null; setPlayingKey(null); }
    });
  }, [clips, playingKey, stop, volume]);

  return { has, toggle, stop, playingKey };
}
