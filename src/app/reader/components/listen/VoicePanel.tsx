"use client";

/** The Listen tab's panel: who is speaking, whose voice is whose, and how the reading goes. */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/menu-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { Slider } from "@/components/ui/slider";
import { setSleep, usePlayer } from "@/lib/shell/player";
import { PanelLine, PanelRows, PanelSection, SwitchLine } from "../ai-tools/rows";
import { voiceLocale, voiceName } from "@shared/tts/voices";
import { VoiceRow } from "../VoiceRow";
import type { EdgeVoice, TTSHighlightMode } from "../../lib/types";
import type { TTSPlaybackState } from "../../hooks/useTTS";
import type { CastStatus, HeardMember } from "../../hooks/useVoiceCast";
import { RightColumn } from "../frame/bits";

export interface VoicePanelProps {
  state: TTSPlaybackState;
  voices: EdgeVoice[];
  /** The narrator's voice. */
  selectedVoice: string;
  onVoiceChange: (voice: string) => void;
  rate: number;
  onRateChange: (rate: number) => void;
  volume: number;
  onVolumeChange: (volume: number) => void;
  highlightMode: TTSHighlightMode;
  onHighlightModeChange: (mode: TTSHighlightMode) => void;
  autoAdvance: boolean;
  onAutoAdvanceChange: (on: boolean) => void;
  showReadMark: boolean;
  onShowReadMarkChange: (on: boolean) => void;
  /** Characters read aloud in this chapter: what premium voices are priced by. */
  chapterChars: number;
  /** Text on the page, for trying out narrators. */
  sample: string;
  fullCast: boolean;
  onFullCastChange: (on: boolean) => void;
  castStatus: CastStatus;
  /** Characters heard so far in this chapter. */
  cast: HeardMember[];
  onCastVoiceChange: (key: string, voice: string) => void;
  onCastVoiceReset: (key: string) => void;
  /** Omit when nothing was read yet. */
  onListenToRecap?: () => void;
  onClose: () => void;
}

const NARRATOR = "\u0000narrator";
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const LIGHT: { value: TTSHighlightMode; label: string }[] = [
  { value: "both", label: "Line and word" },
  { value: "paragraph", label: "The line" },
  { value: "word", label: "The word" },
  { value: "none", label: "Nothing" },
];
const SLEEP: { value: string; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "45", label: "45 minutes" },
  { value: "60", label: "1 hour" },
  { value: "chapter", label: "End of chapter" },
];

export function VoicePanel({
  state, voices, selectedVoice, onVoiceChange, rate, onRateChange, volume, onVolumeChange, highlightMode, onHighlightModeChange,
  autoAdvance, onAutoAdvanceChange, showReadMark, onShowReadMarkChange, chapterChars, sample, fullCast, onFullCastChange, castStatus, cast,
  onCastVoiceChange, onCastVoiceReset, onListenToRecap, onClose,
}: VoicePanelProps) {
  const [picker, setPicker] = useState<string | null>(null);
  const { sleep } = usePlayer();
  const list = Array.isArray(voices) ? voices : [];
  // A character can only be read well by a voice that speaks the book's language.
  const lang = voiceLocale(selectedVoice).split("-")[0];
  const castVoices = list.filter((v) => v.locale.split("-")[0] === lang);
  const active = state.status !== "idle";
  const speaker = active && fullCast ? cast.find((m) => m.key === state.speaker) : undefined;
  const rates = [...new Set([...RATES, rate])].sort((a, b) => a - b).map((r) => ({ value: String(r), label: `${r}×` }));
  const sleepValue = sleep ? String(sleep.choice) : "off";
  const sleeps = SLEEP.some((o) => o.value === sleepValue) ? SLEEP : [...SLEEP, { value: sleepValue, label: `${sleepValue} minutes` }];
  const when = { idle: "Read by", synthesizing: "Getting the voice ready", playing: "Speaking now", paused: "Paused on" }[state.status];

  return (
    <RightColumn title="Listening" onClose={onClose} closeLabel="Close voices and playback">
      <ScrollArea className="min-h-0 flex-1">
        <div role="status" className="px-5 pt-5">
          <p className="text-sm text-label-secondary">{when}</p>
          <p className="mt-0.5 truncate font-display text-title text-label">{speaker?.name ?? "The narrator"}</p>
          <p className="mt-0.5 truncate text-sm text-label-secondary">{selectedVoice || speaker ? `Voice of ${voiceName(speaker?.voice ?? selectedVoice)}` : "Choose a voice below"}</p>
          {state.error && <p role="alert" className="mt-3 text-sm text-danger">{state.error}</p>}
        </div>

        <PanelSection title="Voices">
          <PanelRows>
            <SwitchLine label="A voice for each person" note={fullCast ? undefined : "Off: the narrator reads every line"} checked={fullCast} onCheckedChange={onFullCastChange} />
            <VoiceRow
              label="Narrator"
              speaking={active && !speaker}
              voices={list}
              selected={selectedVoice}
              sample={sample}
              priced={{ chars: chapterChars, of: "this chapter" }}
              open={picker === NARRATOR}
              onOpenChange={(o) => setPicker(o ? NARRATOR : null)}
              onSelect={onVoiceChange}
            />
            {fullCast && cast.map((m) => (
              <VoiceRow
                key={m.key}
                label={m.name}
                speaking={active && state.speaker === m.key}
                voices={castVoices}
                selected={m.voice}
                pitch={m.pitch}
                sample={m.sample}
                priced={{ chars: m.chars, of: "what they have said so far" }}
                open={picker === m.key}
                onOpenChange={(o) => setPicker(o ? m.key : null)}
                onSelect={(v) => onCastVoiceChange(m.key, v)}
                onAutomatic={m.pinned ? () => onCastVoiceReset(m.key) : undefined}
              />
            ))}
          </PanelRows>
          {fullCast && (castStatus === "working" ? <p className="py-2 text-xs"><ShimmerText>Working out who says what</ShimmerText></p>
            : castStatus === "basic" ? <p className="py-2 text-xs text-label-secondary">The AI isn’t available, so only lines that name their speaker get their own voice.</p>
            : cast.length === 0 ? <p className="py-2 text-xs text-label-secondary">People appear here once they speak.</p>
            : null)}
        </PanelSection>

        <PanelSection title="Playing">
          <PanelRows>
            <PanelLine label="Speed">
              <MenuSelect label="Speed" value={String(rate)} onValueChange={(v) => onRateChange(Number(v))} options={rates} className="w-36" />
            </PanelLine>
            <PanelLine label="Volume">
              <Slider className="w-36" aria-label="Volume" value={[volume]} min={0} max={100} step={5} onValueChange={([v]) => onVolumeChange(v)} />
            </PanelLine>
            <PanelLine label="Light up">
              <MenuSelect label="Light up as it is read" value={highlightMode} onValueChange={onHighlightModeChange} options={LIGHT} className="w-36" />
            </PanelLine>
            <PanelLine label="Sleep timer">
              <MenuSelect label="Sleep timer" value={sleepValue} onValueChange={(v) => setSleep(v === "off" ? null : v === "chapter" ? "chapter" : Number(v))} options={sleeps} className="w-36" />
            </PanelLine>
            <SwitchLine label="Go on to the next chapter" checked={autoAdvance} onCheckedChange={onAutoAdvanceChange} />
            <SwitchLine label="Dim what was read" checked={showReadMark} onCheckedChange={onShowReadMarkChange} />
            {onListenToRecap && (
              <PanelLine label="The story so far">
                <Button size="sm" variant="secondary" onClick={onListenToRecap}>Hear a recap</Button>
              </PanelLine>
            )}
          </PanelRows>
        </PanelSection>
        <div className="h-6" />
      </ScrollArea>
    </RightColumn>
  );
}
