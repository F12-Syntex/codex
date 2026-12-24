"use client";

import { useState, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useClickOutside } from "@/hooks/useClickOutside";
import {
  Play, Pause, Square, Loader2, SkipBack, SkipForward, RotateCcw, Headphones,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AudioWaveform } from "@/components/ui/audio-waveform";
import type { EdgeVoice, ThemeClasses, TTSHighlightMode } from "../lib/types";
import type { TTSPlaybackState } from "../hooks/useTTS";
import type { CastStatus, HeardMember } from "../hooks/useVoiceCast";
import { VoiceRow, voiceName } from "./VoiceRow";
import { PANEL_SPRING, PanelHeader, READER_PANEL, riseIn, stopNavKeys } from "./chrome";
import { formatHms } from "../lib/format";

interface TTSPanelProps {
  theme: ThemeClasses;
  state: TTSPlaybackState;
  voices: EdgeVoice[];
  selectedVoice: string;
  rate: number;
  volume: number;
  autoAdvance: boolean;
  highlightMode: TTSHighlightMode;
  showReadMark: boolean;
  currentParagraph: number;
  totalParagraphs: number;
  estimatedSeconds: number;
  onPlayFromStart: () => void;
  onPlayFromCurrent: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onSkipPrev: () => void;
  onSkipNext: () => void;
  onVoiceChange: (voice: string) => void;
  onRateChange: (rate: number) => void;
  onVolumeChange: (volume: number) => void;
  onAutoAdvanceChange: (enabled: boolean) => void;
  onHighlightModeChange: (mode: TTSHighlightMode) => void;
  onShowReadMarkChange: (enabled: boolean) => void;
  onClose: () => void;
  /** Text on the page, for trying out narrators. */
  sample: string;
  fullCast: boolean;
  onFullCastChange: (enabled: boolean) => void;
  castStatus: CastStatus;
  /** Characters heard so far in this chapter. */
  cast: HeardMember[];
  onCastVoiceChange: (key: string, voice: string) => void;
  onCastVoiceReset: (key: string) => void;
  onListenToRecap?: () => void;
}

const NARRATOR_ROW = "\u0000narrator";

/**
 * Read Aloud — a small media player that rises in the left gutter (the Reader
 * insets the text column while it is open, so it never covers the page):
 * live waveform, a big accent transport, voice picker and fine controls.
 */
export function TTSPanel({
  state,
  voices,
  selectedVoice,
  rate,
  volume,
  autoAdvance,
  highlightMode,
  showReadMark,
  currentParagraph,
  totalParagraphs,
  estimatedSeconds,
  onPlayFromStart,
  onPlayFromCurrent,
  onPause,
  onResume,
  onStop,
  onSkipPrev,
  onSkipNext,
  onVoiceChange,
  onRateChange,
  onVolumeChange,
  onAutoAdvanceChange,
  onHighlightModeChange,
  onShowReadMarkChange,
  onClose,
  sample,
  fullCast,
  onFullCastChange,
  castStatus,
  cast,
  onCastVoiceChange,
  onCastVoiceReset,
  onListenToRecap,
}: TTSPanelProps) {
  const reduceMotion = useReducedMotion();
  const [openPicker, setOpenPicker] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Click outside to close (the toggles live in the header and footer)
  useClickOutside(panelRef, onClose, "[data-reader-header], [data-reader-footer]");

  // ttsGetVoices can resolve null — never let that white-screen the reader.
  const voiceList: EdgeVoice[] = Array.isArray(voices) ? voices : [];
  const voice = voiceList.find((v) => v.shortName === selectedVoice);
  const voiceLabel = voice ? voiceName(voice) : "Select voice";

  const isActive = state.status !== "idle";
  const isPlaying = state.status === "playing";
  const isPaused = state.status === "paused";
  const isSynthesizing = state.status === "synthesizing";
  const progress = isActive && totalParagraphs > 0 ? (currentParagraph + 1) / totalParagraphs : undefined;

  const mainAction = !isActive ? onPlayFromCurrent : isPlaying ? onPause : isPaused ? onResume : undefined;
  const mainLabel = !isActive ? "Play from here" : isPlaying ? "Pause" : isPaused ? "Resume" : "Preparing…";

  // A character can only be read well by a voice that speaks the book's language.
  const lang = selectedVoice.split("-")[0];
  const castVoices = voiceList.filter((v) => v.locale.split("-")[0] === lang);
  const speaker = isActive && fullCast ? cast.find((m) => m.key === state.speaker)?.name : undefined;

  return (
    <div className="pointer-events-none absolute bottom-17 left-3 z-30 flex">
      <motion.div
        ref={panelRef}
        {...riseIn}
        initial={reduceMotion ? false : riseIn.initial}
        transition={PANEL_SPRING}
        onKeyDown={stopNavKeys}
        className={cn(READER_PANEL, "pointer-events-auto relative origin-bottom-left")}
        style={{ maxHeight: "calc(100vh - 128px)" }}
      >
        <PanelHeader
          title="Read Aloud"
          subtitle={speaker ? `${speaker} is speaking` : voice ? `${voiceLabel} · ${voice.locale}` : "Choose a voice"}
          onClose={onClose}
          closeLabel="Close read aloud"
        />
        <div className="overflow-y-auto px-4 pb-4">
          {/* ── Waveform ────────────────────────────── */}
          <div className="rounded-lg bg-fill-quaternary px-3 py-2.5">
            <AudioWaveform
              label={isPlaying ? "Reading aloud" : "Read aloud idle"}
              bars={36}
              barWidth={3}
              gap={4}
              height={36}
              playing={isPlaying}
              progress={progress}
              barClassName={isActive ? "bg-brand" : "bg-label-quaternary"}
              className="justify-between"
            />
            <div className="mt-2 flex items-center justify-between text-2xs tabular-nums text-label-secondary">
              <span>{isActive && totalParagraphs > 0 ? `¶ ${currentParagraph + 1} of ${totalParagraphs}` : "Ready"}</span>
              <span>{isActive && totalParagraphs > 0 ? `−${formatHms(estimatedSeconds)}` : "Resumes where you left off"}</span>
            </div>
          </div>

          {/* ── Transport ───────────────────────────── */}
          <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center">
            <div className="flex justify-start">
              {isActive ? (
                <button
                  onClick={onStop}
                  title="Stop"
                  aria-label="Stop"
                  className="focus-ring pressable -ml-2 grid size-8 place-items-center rounded-full text-label-secondary transition-colors hover:bg-fill-tertiary hover:text-label"
                >
                  <Square className="size-3.5 fill-current" strokeWidth={1.75} />
                </button>
              ) : (
                <button
                  onClick={onPlayFromStart}
                  title="Play chapter from the start"
                  className="focus-ring pressable -ml-2.5 flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-label-secondary transition-colors hover:bg-fill-tertiary hover:text-label"
                >
                  <RotateCcw className="size-3.5" strokeWidth={1.75} />
                  Start
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={onSkipPrev}
                disabled={!isActive}
                aria-label="Previous paragraph"
                className="focus-ring pressable grid size-10 place-items-center rounded-full text-label transition-colors hover:bg-fill-tertiary disabled:opacity-30"
              >
                <SkipBack className="size-5 fill-current" strokeWidth={1.5} />
              </button>
              <motion.button
                onClick={mainAction}
                disabled={isSynthesizing}
                aria-label={mainLabel}
                title={mainLabel}
                whileTap={reduceMotion ? undefined : { scale: 0.92 }}
                transition={{ type: "spring", stiffness: 500, damping: 28 }}
                className="focus-ring relative grid size-14 place-items-center rounded-full bg-brand text-brand-fg shadow-[0_0_24px_-6px_var(--accent-brand)] transition-[filter] hover:brightness-110 disabled:cursor-wait"
              >
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={isSynthesizing ? "load" : isPlaying ? "pause" : "play"}
                    initial={{ scale: 0.5, opacity: 0, rotate: -30 }}
                    animate={{ scale: 1, opacity: 1, rotate: 0 }}
                    exit={{ scale: 0.5, opacity: 0, rotate: 30 }}
                    transition={{ type: "spring", stiffness: 520, damping: 28 }}
                    className="grid place-items-center"
                  >
                    {isSynthesizing ? (
                      <Loader2 className="size-5 animate-spin" strokeWidth={2} />
                    ) : isPlaying ? (
                      <Pause className="size-5 fill-current" strokeWidth={1.5} />
                    ) : (
                      <Play className="ml-0.5 size-5 fill-current" strokeWidth={1.5} />
                    )}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
              <button
                onClick={onSkipNext}
                disabled={!isActive}
                aria-label="Next paragraph"
                className="focus-ring pressable grid size-10 place-items-center rounded-full text-label transition-colors hover:bg-fill-tertiary disabled:opacity-30"
              >
                <SkipForward className="size-5 fill-current" strokeWidth={1.5} />
              </button>
            </div>

            {/* Speed is owned by the slider below — no duplicate chip here. */}
            <div aria-hidden />
          </div>

          {/* ── Voices ──────────────────────────────── */}
          <div className="mt-3">
            <VoiceRow
              label={fullCast ? "Narrator" : "Voice"}
              detail={voice?.gender}
              voices={voiceList}
              selected={selectedVoice}
              sample={sample}
              open={openPicker === NARRATOR_ROW}
              onOpenChange={(o) => setOpenPicker(o ? NARRATOR_ROW : null)}
              onSelect={onVoiceChange}
            />
            <div className="flex h-8 items-center justify-between gap-3">
              <span className="text-sm text-label">Full cast</span>
              <Switch checked={fullCast} onCheckedChange={onFullCastChange} aria-label="Full cast: a voice for each character" />
            </div>
            {fullCast ? (
              <div className="mt-1 mb-2 rounded-lg bg-fill-quaternary p-1.5">
                {cast.map((m) => (
                  <VoiceRow
                    key={m.key}
                    label={m.name}
                    speaking={isActive && state.speaker === m.key}
                    voices={castVoices}
                    selected={m.voice}
                    pitch={m.pitch}
                    sample={m.sample}
                    open={openPicker === m.key}
                    onOpenChange={(o) => setOpenPicker(o ? m.key : null)}
                    onSelect={(v) => onCastVoiceChange(m.key, v)}
                    onAutomatic={m.pinned ? () => onCastVoiceReset(m.key) : undefined}
                    inset
                  />
                ))}
                {castStatus === "working" ? (
                  <ShimmerText className="block px-2 py-1.5 text-xs">Working out who says what…</ShimmerText>
                ) : castStatus === "basic" ? (
                  <p className="px-2 py-1.5 text-xs text-label-secondary">
                    AI isn’t available, so only lines that name their speaker get a voice of their own.
                  </p>
                ) : cast.length === 0 ? (
                  <p className="px-2 py-1.5 text-xs text-label-secondary">Characters appear here once they speak.</p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-label-secondary">Give each character a voice of their own.</p>
            )}
          </div>

          {/* ── Speed & volume ──────────────────────── */}
          <div className="mt-1 space-y-1">
            <div className="flex h-8 items-center gap-3">
              <span className="w-14 shrink-0 text-sm text-label">Speed</span>
              <Slider className="flex-1" aria-label="Speed" value={[rate]} min={0.5} max={3} step={0.25} onValueChange={([v]) => onRateChange(v)} />
              <span className="w-10 shrink-0 text-right text-2xs tabular-nums text-label-secondary">{rate.toFixed(2).replace(/0$/, "")}×</span>
            </div>
            <div className="flex h-8 items-center gap-3">
              <span className="w-14 shrink-0 text-sm text-label">Volume</span>
              <Slider className="flex-1" aria-label="Volume" value={[volume]} min={0} max={100} step={5} onValueChange={([v]) => onVolumeChange(v)} />
              <span className="w-10 shrink-0 text-right text-2xs tabular-nums text-label-secondary">{Math.round(volume)}%</span>
            </div>
          </div>

          <div className="my-3 h-px bg-separator" />

          {/* ── Highlight & behaviour ───────────────── */}
          <div className="space-y-3">
            <div className="flex h-8 items-center justify-between gap-3">
              <span className="text-sm text-label">Highlight</span>
              <SegmentedControl
                size="sm"
                value={highlightMode}
                onValueChange={onHighlightModeChange}
                options={[
                  { value: "none", label: "Off" },
                  { value: "word", label: "Word" },
                  { value: "paragraph", label: "Para" },
                  { value: "both", label: "Both" },
                ]}
              />
            </div>
            <div className="flex h-8 items-center justify-between gap-3">
              <span className="text-sm text-label">Auto-advance chapters</span>
              <Switch checked={autoAdvance} onCheckedChange={onAutoAdvanceChange} aria-label="Auto-advance chapters" />
            </div>
            <div className="flex h-8 items-center justify-between gap-3">
              <span className="text-sm text-label">Dim read paragraphs</span>
              <Switch checked={showReadMark} onCheckedChange={onShowReadMarkChange} aria-label="Dim read paragraphs" />
            </div>
            {onListenToRecap && (
              <div className="flex h-8 items-center justify-between gap-3">
                <span className="text-sm text-label">The story so far</span>
                <Button variant="secondary" size="sm" onClick={onListenToRecap}>
                  <Headphones strokeWidth={1.75} />
                  Hear a recap
                </Button>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
