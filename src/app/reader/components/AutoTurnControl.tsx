"use client";

/**
 * Auto page turn's control in the footer: pause/resume inside a ring that fills as the page's
 * time runs, the speed, and a way out. In focus mode, where the footer hides, only the round
 * button stays on the page.
 */

import { Minus, Pause, Play, Plus, X } from "@/components/icons";
import { cn } from "@/lib/utils";
import { AUTO_TURN_MAX_WPM, AUTO_TURN_MIN_WPM } from "@shared/reading-pace";
import type { AutoPageTurn } from "../hooks/useAutoPageTurn";
import { ChromeButton } from "./chrome";

interface AutoTurnControlProps {
  auto: AutoPageTurn;
  wpm: number;
  onWpmChange: (wpm: number) => void;
  /** Only the pause/resume button. */
  compact?: boolean;
}

const STATUS_TEXT = { off: "", running: "Turning pages for you", paused: "Paused", waiting: "Waiting for you" } as const;

export function AutoTurnControl({ auto, wpm, onWpmChange, compact = false }: AutoTurnControlProps) {
  const { status, togglePause, stop, attachRing } = auto;
  if (status === "off") return null;
  const paused = status === "paused";
  const step = (d: number) => onWpmChange(Math.min(AUTO_TURN_MAX_WPM, Math.max(AUTO_TURN_MIN_WPM, wpm + d)));

  const pauseButton = (
    <button
      type="button"
      data-auto-turn={status}
      onClick={togglePause}
      aria-label={paused ? "Resume auto page turn" : "Pause auto page turn"}
      title={`${STATUS_TEXT[status]} (Space)`}
      className={cn(
        "focus-ring pressable relative grid size-8 shrink-0 place-items-center rounded-full transition-colors duration-150",
        status === "running" ? "text-brand hover:bg-brand/10" : "text-label-secondary hover:bg-fill-tertiary hover:text-label",
      )}
    >
      <svg aria-hidden viewBox="0 0 32 32" className="absolute inset-0 size-full -rotate-90">
        <circle cx="16" cy="16" r="14" fill="none" strokeWidth="2" className="stroke-fill" />
        <circle
          ref={attachRing}
          cx="16" cy="16" r="14" fill="none" strokeWidth="2" strokeLinecap="round"
          pathLength={1} strokeDasharray="1 2" style={{ strokeDashoffset: 1 }}
          className="stroke-brand"
        />
      </svg>
      {paused ? <Play className="size-3.5 fill-current" strokeWidth={2} /> : <Pause className="size-3.5 fill-current" strokeWidth={2} />}
    </button>
  );
  if (compact) return <div className="glass-thin flex size-10 items-center justify-center rounded-full">{pauseButton}</div>;

  return (
    <div role="group" aria-label="Auto page turn" className="flex shrink-0 items-center gap-0.5">
      {pauseButton}
      <ChromeButton compact onClick={() => step(-20)} disabled={wpm <= AUTO_TURN_MIN_WPM} aria-label="Slower page turns" title="Slower">
        <Minus className="size-3.5" strokeWidth={2} />
      </ChromeButton>
      <span className="w-16 text-center text-xs font-medium tabular-nums text-label-secondary" title="Words a minute">
        {wpm} <span className="font-normal">wpm</span>
      </span>
      <ChromeButton compact onClick={() => step(20)} disabled={wpm >= AUTO_TURN_MAX_WPM} aria-label="Faster page turns" title="Faster">
        <Plus className="size-3.5" strokeWidth={2} />
      </ChromeButton>
      <ChromeButton compact onClick={stop} aria-label="Stop auto page turn" title="Stop (Esc)">
        <X className="size-3.5" strokeWidth={2} />
      </ChromeButton>
    </div>
  );
}
