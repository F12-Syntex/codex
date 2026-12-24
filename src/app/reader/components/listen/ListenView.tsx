"use client";

/** The Listen tab: the lines as they are read, and under them who speaks when. */

import { useCallback, useMemo } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward, Square } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { RenderedChapter } from "@shared/pipeline/types";
import type { EdgeVoice, TTSHighlightMode } from "../../lib/types";
import type { TTSActions, TTSItem, TTSPlaybackState } from "../../hooks/useTTS";
import type { VoiceCast } from "../../hooks/useVoiceCast";
import { useTTSMetrics } from "../../hooks/useTTSMetrics";
import { voiceName } from "../VoiceRow";
import { ReadingLines } from "./ReadingLines";
import { VoiceLanes, type LaneInfo } from "./VoiceLanes";
import { buildTimeline, clock, lanesOf } from "./timeline";

export interface ListenViewProps {
  chapterTitle: string;
  /** The text being read (`ttsChapter`). */
  chapter: RenderedChapter | null;
  /** `ttsItems`, the state and the actions of `useTTS`. */
  items: TTSItem[];
  state: TTSPlaybackState;
  actions: TTSActions;
  /** `tts.activeWordIndex` (the word of the paragraph being read, -1 = none). */
  activeWordIndex: number;
  /** Everything `useVoiceCast` returns. */
  cast: VoiceCast;
  fullCast: boolean;
  voices: EdgeVoice[];
  narrator: string;
  rate: number;
  highlightMode: TTSHighlightMode;
  /** Dim what was read. */
  showReadMark: boolean;
  /** Paragraph index of the read mark (-1 = none). */
  readMarkIndex: number;
  /** First paragraph of the page in the Text tab: where playing starts. */
  fromParagraph: number;
  /** Seconds left in the chapter at this speed, while reading. */
  estimatedSeconds: number;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  /** Previous and next chapter; null at the ends. */
  onPrevChapter: (() => void) | null;
  onNextChapter: (() => void) | null;
}

export function ListenView({
  chapterTitle, chapter, items, state, actions, activeWordIndex, cast, fullCast, narrator, rate, highlightMode,
  showReadMark, readMarkIndex, fromParagraph, estimatedSeconds, fontFamily, fontSize, lineHeight, onPrevChapter, onNextChapter,
}: ListenViewProps) {
  const active = state.status !== "idle";
  const { estimate } = useTTSMetrics();
  // `estimate` is new every render but only depends on the speed here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const total = useMemo(() => estimate(rate, items.reduce((n, it) => n + it.tokens.length, 0), items.length), [items, rate]);
  const plan = fullCast ? cast.plan : null;
  const timeline = useMemo(() => buildTimeline(items, total, plan), [items, total, plan]);

  const start = items.find((it) => it.index >= fromParagraph)?.index ?? items[0]?.index ?? 0;
  const current = active ? state.currentParagraph : start;
  const at = items.findIndex((it) => it.index === current);
  const item = items[at];
  const span = timeline.items.get(current);
  const token = item && activeWordIndex >= 0 ? item.tokens.findIndex((t) => t.domWord === activeWordIndex) : -1;
  const position = (span?.start ?? 0) + (item && token > 0 && item.text.length ? (item.tokens[token].start / item.text.length) * span!.length : 0);

  const reached = Math.max(current, readMarkIndex);
  const { heard, ahead } = useMemo(() => lanesOf(timeline.turns, reached), [timeline, reached]);
  const lanes = heard.map((l): LaneInfo => {
    const m = l.speaker === null ? null : cast.members.find((x) => x.key === l.speaker);
    return { ...l, name: l.speaker === null ? "Narrator" : m?.name ?? "Someone", voice: voiceName({ shortName: m?.voice ?? narrator }), speaking: active && state.speaker === l.speaker };
  });

  const { playFrom, play, pause, skipNext, skipPrev, stop } = actions;
  const onPlayFrom = useCallback((index: number) => playFrom(index), [playFrom]);
  const toggle = () => (state.status === "idle" ? playFrom(start) : state.status === "paused" ? play() : pause());
  const step = (dir: -1 | 1) => {
    if (active) return dir > 0 ? skipNext() : skipPrev();
    const next = items[at + dir];
    if (next) playFrom(next.index);
  };
  // Most chapters open with their own heading.
  const headed = chapter?.paras.find((p) => !p.hidden && p.text.trim())?.text.trim().toLowerCase() === chapterTitle.trim().toLowerCase();
  const going = state.status === "playing" || state.status === "synthesizing";

  if (!chapter) return <section aria-label="Listen" aria-busy className="h-full min-w-0 flex-1 bg-canvas" />;
  return (
    <section aria-label="Listen" className="flex h-full min-w-0 flex-1 flex-col bg-canvas">
      <ReadingLines
        key={chapter.chapterId}
        paras={chapter.paras}
        current={items.length ? current : -1}
        word={state.status !== "idle" && (highlightMode === "word" || highlightMode === "both") ? activeWordIndex : -1}
        light={items.length > 0 && (highlightMode === "paragraph" || highlightMode === "both")}
        readUpTo={showReadMark ? (active ? current : readMarkIndex) : -1}
        style={{ fontFamily, fontSize, lineHeight }}
        onPlayFrom={onPlayFrom}
        before={
          <header className={headed && !onPrevChapter ? undefined : "mb-6 font-sans"}>
            {onPrevChapter && <Button size="xs" variant="ghost" className="mb-2 -ml-3" onClick={onPrevChapter}>Previous chapter</Button>}
            {!headed && <h1 className="text-title text-label">{chapterTitle}</h1>}
            {items.length === 0 && <p className="mt-2 text-sm text-label-secondary">There is nothing to read aloud here.</p>}
          </header>
        }
        after={onNextChapter && <Button variant="secondary" className="my-8 font-sans" onClick={onNextChapter}>Next chapter</Button>}
      />
      {items.length > 0 && (
        <VoiceLanes
          timeline={timeline}
          lanes={lanes}
          ahead={ahead}
          position={position}
          onJump={onPlayFrom}
          onStep={step}
          corner={
            <>
              <Tool label="Back one paragraph" disabled={at <= 0} onClick={() => step(-1)}><SkipBack /></Tool>
              <Tool label={going ? "Pause" : active ? "Go on" : "Read from here"} onClick={toggle}>{going ? <Pause /> : <Play />}</Tool>
              <Tool label="On one paragraph" disabled={at >= items.length - 1} onClick={() => step(1)}><SkipForward /></Tool>
              {active ? <Tool label="Stop" onClick={stop}><Square /></Tool> : <Tool label="Read from the start" onClick={() => playFrom(0)}><RotateCcw /></Tool>}
              <span className="ml-auto text-xs text-label-secondary tabular-nums">{active ? `${clock(estimatedSeconds)} left` : clock(total)}</span>
            </>
          }
        />
      )}
    </section>
  );
}

function Tool({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-xs" variant="ghost" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
