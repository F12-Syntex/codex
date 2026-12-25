"use client";

/**
 * Two ways to speed-read, with the controls in a row under the text:
 *  - "page" (default): the whole page stays in view. A band paces the eye phrase by phrase (drawn by
 *    TextContent) and pages turn on their own. Context stays, which is what helps retention.
 *  - "focus": one phrase at a time in place of the text, for the highest speed.
 */

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Play, Pause, SkipBack, SkipForward, Minus, Plus } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { modalOpen } from "@/lib/shortcuts";
import { readerParked } from "@/lib/shell/reader-session";
import type { SpeedReaderChunk } from "@/lib/speed-reader-engine";
import { calculateChunkDuration } from "@/lib/speed-reader-engine";
import { spacePresses } from "../lib/space-key";
import { BarButton } from "./frame/bits";

export type SpeedReaderMode = "page" | "focus";
const MODE_KEY = "codex.speedReader.mode";
function readMode(): SpeedReaderMode {
  try {
    return localStorage.getItem(MODE_KEY) === "focus" ? "focus" : "page";
  } catch {
    return "page";
  }
}

interface SpeedReaderViewProps {
  chunks: SpeedReaderChunk[];
  /** A new chapter starts at its first words. */
  chapterKey: number;
  /** Paragraph to start from (the page on screen). */
  startPara: number;
  onExit: () => void;
  onChapterEnd: () => void;
  onReadProgress?: (paraIndex: number) => void;
  /** Reports current chunk for TextContent background highlighting */
  onChunkChange?: (paraIndex: number, chunkText: string, charOffset: number) => void;
}

export function SpeedReaderView({
  chunks,
  chapterKey,
  startPara,
  onExit,
  onChapterEnd,
  onReadProgress,
  onChunkChange,
}: SpeedReaderViewProps) {
  const [playing, setPlaying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(() => Math.max(0, chunks.findIndex((c) => c.paraIndex >= startPara)));
  const [chapter, setChapter] = useState(chapterKey);
  if (chapter !== chapterKey) {
    setChapter(chapterKey);
    setCurrentIndex(0);
  }
  const [mode, setModeState] = useState<SpeedReaderMode>(readMode);
  const setMode = useCallback((m: SpeedReaderMode) => {
    setModeState(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* private window: keep it in memory */ }
  }, []);
  // Page mode keeps context on screen, so it starts at a comfortable reading pace.
  const [targetWpm, setTargetWpm] = useState(() => (readMode() === "page" ? 300 : 400));
  const [effectiveWpm, setEffectiveWpm] = useState(targetWpm);
  const [sessionStart] = useState(() => Date.now());

  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chunksPlayedRef = useRef(0);
  const readHighWaterRef = useRef(-1);

  const chunk = chunks[currentIndex] ?? null;
  const currentParaIndex = chunk?.paraIndex ?? 0;

  const progressPercent = chunks.length > 0
    ? Math.round((currentIndex / chunks.length) * 100)
    : 0;

  // Compute character offset of current chunk within its paragraph
  const chunkCharOffset = useMemo(() => {
    if (!chunk) return 0;
    let offset = 0;
    for (let i = 0; i < currentIndex; i++) {
      if (chunks[i].paraIndex === chunk.paraIndex) {
        offset += chunks[i].text.length + 1;
      }
    }
    return offset;
  }, [chunk, chunks, currentIndex]);

  // Report current chunk to parent for background highlighting
  useEffect(() => {
    if (chunk) {
      onChunkChange?.(chunk.paraIndex, chunk.text, chunkCharOffset);
    }
  }, [chunk, chunkCharOffset, onChunkChange]);

  // Report read progress
  useEffect(() => { readHighWaterRef.current = -1; }, [chapterKey]);
  useEffect(() => {
    if (currentParaIndex > readHighWaterRef.current) {
      readHighWaterRef.current = currentParaIndex;
      onReadProgress?.(currentParaIndex);
    }
  }, [currentParaIndex, onReadProgress]);

  // Main playback loop
  useEffect(() => {
    if (!playing || currentIndex >= chunks.length) return;

    const currentChunk = chunks[currentIndex];
    const sessionMinutes = (Date.now() - sessionStart) / 60000;

    const duration = calculateChunkDuration(currentChunk, {
      targetWpm,
      chunksPlayed: chunksPlayedRef.current,
      sessionMinutes,
    });

    const actualWpm =
      currentChunk.wordCount > 0
        ? Math.round((currentChunk.wordCount / duration) * 60000)
        : targetWpm;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the pace depends on refs that only advance with the timer below
    setEffectiveWpm(actualWpm);

    timerRef.current = setTimeout(() => {
      chunksPlayedRef.current++;
      const nextIndex = currentIndex + 1;

      if (nextIndex >= chunks.length) {
        setPlaying(false);
        onChapterEnd();
      } else {
        setCurrentIndex(nextIndex);
      }
    }, duration);

    return () => clearTimeout(timerRef.current);
  }, [playing, currentIndex, chunks, targetWpm, sessionStart, onChapterEnd]);

  const handlePlayPause = useCallback(() => setPlaying((p) => !p), []);

  // Space should start it at once; the menu it was opened from hands focus back first.
  const playRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = setTimeout(() => playRef.current?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, []);

  const handleRewind = useCallback(() => {
    const currentPara = chunks[currentIndex]?.paraIndex ?? 0;
    const paraStart = chunks.findIndex((c) => c.paraIndex === currentPara);
    if (paraStart >= 0 && paraStart < currentIndex) {
      setCurrentIndex(paraStart);
    } else if (currentIndex > 0) {
      const prevPara = chunks[currentIndex - 1]?.paraIndex ?? 0;
      const prevStart = chunks.findIndex((c) => c.paraIndex === prevPara);
      setCurrentIndex(Math.max(0, prevStart));
    }
  }, [chunks, currentIndex]);

  const handleSkipForward = useCallback(() => {
    const currentPara = chunks[currentIndex]?.paraIndex ?? 0;
    const nextParaChunk = chunks.findIndex(
      (c, i) => i > currentIndex && c.paraIndex !== currentPara
    );
    if (nextParaChunk >= 0) setCurrentIndex(nextParaChunk);
  }, [chunks, currentIndex]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (readerParked() || modalOpen() || e.ctrlKey || e.metaKey || e.altKey || el?.closest("input, textarea, [contenteditable], [role=menu], [role=slider], [role=radiogroup]")) return;
      if (e.key === " ") {
        // Either way the page underneath must not move.
        e.stopPropagation();
        if (el !== playRef.current && spacePresses(el)) return;
        e.preventDefault();
        handlePlayPause();
      }
      if (e.key === "ArrowLeft") { e.preventDefault(); handleRewind(); }
      if (e.key === "ArrowRight") { e.preventDefault(); handleSkipForward(); }
      if (e.key === "ArrowUp") { e.preventDefault(); setTargetWpm((w) => Math.min(800, w + 25)); }
      if (e.key === "ArrowDown") { e.preventDefault(); setTargetWpm((w) => Math.max(150, w - 25)); }
      if (e.key === "m" || e.key === "M") { e.preventDefault(); setMode(mode === "page" ? "focus" : "page"); }
      // Consumed here: preventDefault in the capture phase so the Reader's window handler (which
      // bails on defaultPrevented) never sees it.
      if (e.key === "Escape") { e.preventDefault(); onExit(); }
    };
    window.addEventListener("keydown", handler, { capture: true });
    return () => window.removeEventListener("keydown", handler, { capture: true });
  }, [handlePlayPause, handleRewind, handleSkipForward, onExit, mode, setMode]);

  const displayText = useMemo(() => {
    if (!chunk) return "";
    if (chunk.contentType === "scene-break") return "\u00B7 \u00B7 \u00B7";
    return chunk.text;
  }, [chunk]);

  const chunkStyle = useMemo((): React.CSSProperties => {
    if (!chunk) return {};
    switch (chunk.contentType) {
      case "thought": return { fontStyle: "italic" };
      case "sfx": return { fontWeight: 700 };
      case "system": return { fontFamily: "var(--font-mono)", fontSize: "0.8em" };
      default: return {};
    }
  }, [chunk]);

  const chunkColorClass = useMemo(() => {
    if (!chunk) return "text-label";
    switch (chunk.contentType) {
      case "sfx": return "text-danger";
      case "system": return "text-brand";
      case "scene-break": return "text-label-secondary";
      default: return "text-label";
    }
  }, [chunk]);

  // Optimal Recognition Point — the letter the eye should land on.
  const orp = useMemo(() => {
    const text = displayText;
    if (!chunk || chunk.contentType === "scene-break" || !/\p{L}/u.test(text)) {
      return null;
    }
    const len = text.length;
    let idx = len <= 1 ? 0 : len <= 5 ? 1 : len <= 9 ? 2 : len <= 13 ? 3 : Math.floor(len * 0.3);
    while (idx < len - 1 && !/[\p{L}\p{N}]/u.test(text[idx])) idx++;
    return { pre: text.slice(0, idx), pivot: text[idx], post: text.slice(idx + 1) };
  }, [chunk, displayText]);

  // Paragraph-level progress
  const paraChunks = useMemo(() => {
    return chunks.filter((c) => c.paraIndex === currentParaIndex);
  }, [chunks, currentParaIndex]);

  const paraProgress = useMemo(() => {
    if (paraChunks.length === 0) return 0;
    const idx = paraChunks.findIndex((c) => chunks.indexOf(c) === currentIndex);
    return idx >= 0 ? (idx + 1) / paraChunks.length : 0;
  }, [paraChunks, chunks, currentIndex]);

  const readout = "min-w-20 text-center text-sm font-medium text-label tabular-nums";
  return (
    <>
      {mode === "focus" && (
        // Stands in for the text: from under the tool bar down to the controls.
        <div data-speed-focus className="absolute inset-x-0 top-14 bottom-16 z-20 flex animate-fade-in flex-col items-center overflow-hidden bg-canvas px-8 select-none">
          <div className="flex-2" />
          <div className="mb-3 h-5 text-sm font-semibold text-brand" style={chunk?.speakerColor ? { color: chunk.speakerColor } : undefined}>{chunk?.speakerName ?? ""}</div>
          <div className="w-full max-w-3xl">
            <span aria-hidden className="mx-auto mb-2 block h-3 w-0.5 bg-brand" />
            <div className={cn("flex w-full items-baseline font-display leading-tight", chunkColorClass)} style={{ fontSize: "44px", ...chunkStyle }}>
              {orp ? (
                <>
                  <span className="min-w-0 flex-1 overflow-hidden text-right whitespace-pre">{orp.pre}</span>
                  <span className="text-brand">{orp.pivot}</span>
                  <span className="min-w-0 flex-1 overflow-hidden text-left whitespace-pre">{orp.post}</span>
                </>
              ) : <span className="w-full text-center">{displayText}</span>}
            </div>
            <span aria-hidden className="mx-auto mt-2 block h-3 w-0.5 bg-brand" />
          </div>
          <div className="mt-8 h-1 w-40 overflow-hidden rounded-full bg-fill">
            <div className="h-full origin-left rounded-full bg-label transition-transform duration-200 ease-apple" style={{ transform: `scaleX(${paraProgress})` }} />
          </div>
          <div className="flex-3" />
        </div>
      )}

      <div role="group" aria-label="Speed reader" className="grid h-16 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-t border-separator px-5">
        <SegmentedControl<SpeedReaderMode>
          size="sm"
          value={mode}
          onValueChange={setMode}
          options={[{ value: "page", label: "On the page" }, { value: "focus", label: "One phrase" }]}
          aria-label="How the words are shown (M)"
          className="justify-self-start"
        />
        <div className="flex items-center gap-1.5">
          <BarButton label="Previous paragraph" keys="Left" onClick={handleRewind}><SkipBack /></BarButton>
          <Button ref={playRef} size="icon" onClick={handlePlayPause} aria-label={playing ? "Pause" : "Start"} title={playing ? "Pause (Space)" : "Start (Space)"} className="rounded-full">
            {playing ? <Pause /> : <Play />}
          </Button>
          <BarButton label="Next paragraph" keys="Right" onClick={handleSkipForward}><SkipForward /></BarButton>
          <span className="w-3" />
          <BarButton label="Slower" keys="Down" onClick={() => setTargetWpm((w) => Math.max(150, w - 25))}><Minus /></BarButton>
          <span className={readout} title={playing ? `${effectiveWpm} right now` : "Words a minute"}>{targetWpm} wpm</span>
          <BarButton label="Faster" keys="Up" onClick={() => setTargetWpm((w) => Math.min(800, w + 25))}><Plus /></BarButton>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-3">
          <span className="truncate text-sm text-label-secondary tabular-nums">{progressPercent}% of the chapter</span>
          <Button variant="secondary" size="sm" onClick={onExit} title="Leave the speed reader (Esc)">Done</Button>
        </div>
      </div>
    </>
  );
}
