"use client";

import { useState, useRef, useMemo, useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useClickOutside } from "@/hooks/useClickOutside";
import {
  Play, Pause, Square, ChevronDown, ChevronRight, Loader2, SkipBack, SkipForward, Search,
  RotateCcw, Check, Sparkles, AlertCircle, RefreshCw,
} from "lucide-react";
import {
  formatPerMillionChars, formatUsd, isPaidVoice, paidVoiceLabel, paidVoiceId, parsePaidVoice,
} from "@shared/tts/voices";
import { cn } from "@/lib/utils";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AudioWaveform } from "@/components/ui/audio-waveform";
import type { EdgeVoice, ThemeClasses, TTSState, TTSHighlightMode } from "../lib/types";
import { PANEL_SPRING, PanelHeader, READER_PANEL, riseIn, stopNavKeys } from "./chrome";
import { formatHms } from "../lib/format";
import { useVoicePreview } from "../hooks/useVoicePreview";

interface TTSPanelProps {
  theme: ThemeClasses;
  state: TTSState;
  voices: EdgeVoice[];
  /** Premium voices (OpenRouter), priced per character. */
  paidCatalog: PaidVoiceCatalog;
  /** Why playback stopped (premium voice failures). */
  error: string | null;
  /** Characters in this chapter's speech text, and from the current/next paragraph on. */
  chapterChars: number;
  remainingChars: number;
  onRefreshPaidVoices: () => void;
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
}

const voiceName = (v: EdgeVoice) => v.shortName.split("-").pop()?.replace("Neural", "") ?? v.shortName;

type VoiceTab = "free" | "premium";

/**
 * Read Aloud — a small media player that rises in the left gutter (the Reader
 * insets the text column while it is open, so it never covers the page):
 * live waveform, a big accent transport, voice picker and fine controls.
 */
export function TTSPanel({
  state,
  voices,
  paidCatalog,
  error,
  chapterChars,
  remainingChars,
  onRefreshPaidVoices,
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
}: TTSPanelProps) {
  const reduceMotion = useReducedMotion();
  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);

  // Click outside to close (the toggles live in the header and footer)
  useClickOutside(panelRef, onClose, "[data-reader-header], [data-reader-footer]");

  // ttsGetVoices can resolve null — never let that white-screen the reader.
  const voiceList: EdgeVoice[] = Array.isArray(voices) ? voices : [];
  const paidModels = useMemo(() => paidCatalog?.models ?? [], [paidCatalog]);

  const selectedPaid = parsePaidVoice(selectedVoice);
  const paidModel = selectedPaid ? paidModels.find((m) => m.id === selectedPaid.model) : undefined;
  const paidLabel = selectedPaid ? paidVoiceLabel(selectedPaid.voice) : null;
  const voice = selectedPaid ? undefined : voiceList.find((v) => v.shortName === selectedVoice);
  const voiceLabel = paidLabel ? paidLabel.name : voice ? voiceName(voice) : "Select voice";
  const subtitle = paidLabel
    ? `${paidLabel.name} · ${paidModel ? `${paidModel.provider} ${paidModel.name}` : selectedPaid?.model}`
    : voice ? `${voiceLabel} · ${voice.locale}` : "Choose a voice";

  const [tab, setTab] = useState<VoiceTab>(isPaidVoice(selectedVoice) ? "premium" : "free");
  const [openModel, setOpenModel] = useState<string | null>(selectedPaid?.model ?? null);

  const isActive = state.status !== "idle";
  const isPlaying = state.status === "playing";
  const isPaused = state.status === "paused";
  const isSynthesizing = state.status === "synthesizing";
  const progress = isActive && totalParagraphs > 0 ? (currentParagraph + 1) / totalParagraphs : undefined;

  // Free samples of premium voices (bundled clips). A sample pauses the book; playing the book stops it.
  const preview = useVoicePreview({
    enabled: showVoicePicker && tab === "premium",
    volume,
    onStart: () => { if (isPlaying) onPause(); },
  });
  const stopPreview = preview.stop;
  useEffect(() => { if (isPlaying) stopPreview(); }, [isPlaying, stopPreview]);
  const anyPreviews = paidModels.some((m) => m.voices.some((v) => preview.has(m.id, v)));

  const mainAction = !isActive ? onPlayFromCurrent : isPlaying ? onPause : isPaused ? onResume : undefined;
  const mainLabel = !isActive ? "Play from here" : isPlaying ? "Pause" : isPaused ? "Resume" : "Preparing…";

  const filteredVoices = voiceList.filter((v) => {
    if (!voiceSearch) return true;
    const q = voiceSearch.toLowerCase();
    return v.shortName.toLowerCase().includes(q) || v.locale.toLowerCase().includes(q) || v.gender.toLowerCase().includes(q);
  });

  /** Premium models (cheapest first) with the voices that match the search. */
  const filteredModels = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    return paidModels
      .map((m) => {
        const voices = m.voices.map((raw) => ({ raw, ...paidVoiceLabel(raw) }));
        if (!q) return { model: m, voices, matched: false };
        const modelHit = `${m.provider} ${m.name}`.toLowerCase().includes(q);
        const hits = voices.filter((v) => `${v.name} ${v.locale ?? ""} ${v.raw}`.toLowerCase().includes(q));
        return { model: m, voices: modelHit ? voices : hits, matched: !modelHit && hits.length > 0 };
      })
      .filter((g) => g.voices.length > 0);
  }, [paidModels, voiceSearch]);

  const chapterCost = paidModel ? chapterChars * paidModel.usdPerChar : 0;
  const remainingCost = paidModel ? remainingChars * paidModel.usdPerChar : 0;

  const pickVoice = (id: string) => {
    onVoiceChange(id);
    setShowVoicePicker(false);
    setVoiceSearch("");
  };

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
          subtitle={subtitle}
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

          {/* ── Error (premium voice failures stop playback instead of skipping) ── */}
          {error && (
            <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
              <AlertCircle className="mt-px size-3.5 shrink-0" strokeWidth={2} />
              <span className="min-w-0 flex-1">{error}</span>
            </div>
          )}

          {/* ── Voice ───────────────────────────────── */}
          <div className="mt-3">
            <button
              onClick={() => {
                setShowVoicePicker((v) => !v);
                setVoiceSearch("");
                setTab(isPaidVoice(selectedVoice) ? "premium" : "free");
                setOpenModel(selectedPaid?.model ?? null);
              }}
              aria-expanded={showVoicePicker}
              className="focus-ring group/voice flex h-8 w-full items-center gap-2 rounded-md text-left"
            >
              <span className="flex-1 text-sm text-label">Voice</span>
              {selectedPaid && <Sparkles className="size-3.5 shrink-0 text-brand" strokeWidth={1.75} aria-label="Premium voice" />}
              <span className="min-w-0 truncate text-sm text-label-secondary transition-colors group-hover/voice:text-label">{voiceLabel}</span>
              {voice && <span className="shrink-0 text-2xs text-label-secondary">{voice.gender}</span>}
              {selectedPaid && paidModel && chapterChars > 0 && (
                <span className="shrink-0 text-2xs tabular-nums text-label-secondary">≈{formatUsd(chapterCost)}/ch</span>
              )}
              <ChevronDown
                className={cn("size-4 shrink-0 text-label-tertiary transition-transform duration-300 ease-apple", showVoicePicker && "rotate-180")}
                strokeWidth={1.75}
              />
            </button>

            {/* Selected premium voice: what this chapter costs */}
            {selectedPaid && !showVoicePicker && (
              <div className="mt-1 rounded-lg bg-fill-quaternary px-3 py-2">
                {paidModel ? (
                  <>
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="text-label">≈ {formatUsd(chapterCost)} this chapter</span>
                      <span className="tabular-nums text-label-secondary">{formatUsd(remainingCost)} {isActive ? "left" : "from here"}</span>
                    </div>
                    <p className="mt-0.5 text-2xs text-label-secondary">
                      {paidModel.provider} {paidModel.name} · {formatPerMillionChars(paidModel.usdPerChar)} · {chapterChars.toLocaleString()} chars
                    </p>
                  </>
                ) : (
                  <p className="text-2xs text-label-secondary">Price unavailable — this voice isn&apos;t in OpenRouter&apos;s current catalog.</p>
                )}
              </div>
            )}

            <AnimatePresence initial={false}>
              {showVoicePicker && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ type: "spring", bounce: 0, duration: 0.35 }}
                  className="overflow-hidden"
                >
                  <div className="mt-1 rounded-lg bg-fill-quaternary p-1.5">
                    <SegmentedControl
                      size="sm"
                      className="mb-1.5 w-full"
                      value={tab}
                      onValueChange={(v) => { setTab(v); setVoiceSearch(""); }}
                      options={[
                        { value: "free", label: "Free" },
                        { value: "premium", label: "Premium" },
                      ]}
                    />
                    <label className="flex h-8 items-center gap-2 rounded-full bg-fill-tertiary px-3">
                      <Search className="size-3.5 shrink-0 text-label-tertiary" strokeWidth={1.75} />
                      <input
                        type="text"
                        value={voiceSearch}
                        onChange={(e) => setVoiceSearch(e.target.value)}
                        placeholder={tab === "premium" ? "Search models and voices" : "Search voices"}
                        autoFocus
                        className="min-w-0 flex-1 bg-transparent text-xs text-label outline-none placeholder:text-label-tertiary"
                      />
                    </label>
                    {tab === "premium" ? (
                      <div className="mt-1 max-h-72 overflow-y-auto">
                        <p className="px-2 pb-1.5 pt-1 text-2xs text-label-secondary">
                          {paidCatalog?.hasKey
                            ? "Billed to your OpenRouter key per character read. Prices are for this chapter."
                            : "Add an OpenRouter key in Settings → Intelligence to play these. Prices are for this chapter."}
                          {anyPreviews && " Samples (▶) are free."}
                        </p>
                        {filteredModels.map(({ model, voices: mv, matched }) => {
                          const open = openModel === model.id || matched;
                          const perChapter = chapterChars * model.usdPerChar;
                          const holdsSelected = selectedPaid?.model === model.id;
                          return (
                            <div key={model.id}>
                              <button
                                onClick={() => setOpenModel(open && !matched ? null : model.id)}
                                aria-expanded={open}
                                title={model.description || undefined}
                                className="focus-ring flex h-11 w-full items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-fill-tertiary"
                              >
                                <ChevronRight
                                  className={cn("size-3.5 shrink-0 text-label-tertiary transition-transform duration-200 ease-apple", open && "rotate-90")}
                                  strokeWidth={2}
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center gap-1.5">
                                    <span className="truncate text-xs font-medium text-label">{model.name}</span>
                                    {holdsSelected && <Check className="size-3 shrink-0 text-brand" strokeWidth={2.5} />}
                                  </span>
                                  <span className="block truncate text-2xs text-label-secondary">
                                    {model.provider} · {mv.length} voice{mv.length === 1 ? "" : "s"} · {formatPerMillionChars(model.usdPerChar)}
                                  </span>
                                </span>
                                <span className="shrink-0 text-right">
                                  <span className="block text-xs tabular-nums text-label">{chapterChars > 0 ? `≈${formatUsd(perChapter)}` : "—"}</span>
                                  <span className="block text-2xs text-label-secondary">per chapter</span>
                                </span>
                              </button>
                              {open && (
                                <div className="mb-1 ml-5 border-l border-separator pl-1.5">
                                  {mv.map((v) => {
                                    const id = paidVoiceId(model.id, v.raw);
                                    const selected = id === selectedVoice;
                                    const hasSample = preview.has(model.id, v.raw);
                                    const sampling = preview.playingKey === `${model.id}|${v.raw}`;
                                    return (
                                      <div key={v.raw} className="flex items-center gap-0.5">
                                        <button
                                          onClick={() => pickVoice(id)}
                                          className={cn(
                                            "focus-ring flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-xs transition-colors",
                                            selected ? "bg-brand text-brand-fg" : "text-label hover:bg-fill-tertiary",
                                          )}
                                        >
                                          <Check className={cn("size-3.5 shrink-0", !selected && "invisible")} strokeWidth={2} />
                                          <span className="min-w-0 flex-1 truncate">{v.name}</span>
                                          {v.locale && (
                                            <span className={cn("shrink-0 text-2xs", selected ? "opacity-80" : "text-label-secondary")}>{v.locale}</span>
                                          )}
                                        </button>
                                        {hasSample ? (
                                          <button
                                            onClick={() => preview.toggle(model.id, v.raw)}
                                            aria-label={sampling ? `Stop ${v.name} sample` : `Play free ${v.name} sample`}
                                            title={sampling ? "Stop sample" : "Play free sample"}
                                            className={cn(
                                              "focus-ring pressable grid size-7 shrink-0 place-items-center rounded-full transition-colors hover:bg-fill-tertiary",
                                              sampling ? "text-brand" : "text-label-tertiary hover:text-label",
                                            )}
                                          >
                                            {sampling ? (
                                              <Square className="size-2.5 fill-current" strokeWidth={2} />
                                            ) : (
                                              <Play className="ml-px size-3 fill-current" strokeWidth={1.75} />
                                            )}
                                          </button>
                                        ) : anyPreviews ? (
                                          <span className="size-7 shrink-0" aria-hidden />
                                        ) : null}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {paidModels.length === 0 && (
                          <div className="flex flex-col items-center gap-2 px-2 py-4 text-center">
                            <p className="text-xs text-label-secondary">Couldn&apos;t load premium voices.</p>
                            <button
                              onClick={onRefreshPaidVoices}
                              className="focus-ring pressable flex h-7 items-center gap-1.5 rounded-full bg-fill-tertiary px-3 text-xs text-label transition-colors hover:bg-fill-secondary"
                            >
                              <RefreshCw className="size-3" strokeWidth={2} />
                              Retry
                            </button>
                          </div>
                        )}
                        {paidModels.length > 0 && filteredModels.length === 0 && (
                          <p className="px-2 py-3 text-center text-xs text-label-secondary">No voices match “{voiceSearch}”.</p>
                        )}
                      </div>
                    ) : (
                    <div className="mt-1 max-h-52 overflow-y-auto">
                      {filteredVoices.map((v) => {
                        const selected = v.shortName === selectedVoice;
                        return (
                          <button
                            key={v.shortName}
                            onClick={() => pickVoice(v.shortName)}
                            className={cn(
                              "focus-ring flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors",
                              selected ? "bg-brand text-brand-fg" : "text-label hover:bg-fill-tertiary",
                            )}
                          >
                            <Check className={cn("size-3.5 shrink-0", !selected && "invisible")} strokeWidth={2} />
                            <span className="min-w-0 flex-1 truncate">{voiceName(v)}</span>
                            <span className={cn("shrink-0 text-2xs", selected ? "opacity-80" : "text-label-secondary")}>{v.gender}</span>
                            <span className={cn("w-12 shrink-0 text-right text-2xs", selected ? "opacity-80" : "text-label-secondary")}>{v.locale}</span>
                          </button>
                        );
                      })}
                      {voiceList.length === 0 && (
                        <p className="px-2 py-3 text-center text-xs text-label-secondary">Loading voices…</p>
                      )}
                    </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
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
          </div>
        </div>
      </motion.div>
    </div>
  );
}
