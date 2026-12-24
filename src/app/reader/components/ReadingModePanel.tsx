"use client";

/**
 * Reading mode: how much this book's text is reworded, from the original to about half as long.
 * The choice is the book's (`BookAIPrefs.rewrite`); the original stays one key away.
 */

import { useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, RotateCw } from "@/components/icons";
import type { AIErrorInfo, KindState } from "@shared/ai/types";
import { READING_MODES, readingModeInfo, type ReadingMode } from "@shared/pipeline/reading-modes";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { Switch } from "@/components/ui/switch";
import { NoKey } from "@/components/companion/kit";
import { useClickOutside } from "@/hooks/useClickOutside";
import { cn } from "@/lib/utils";
import { dropIn, PANEL_SPRING, PanelHeader, READER_PANEL, stopNavKeys } from "./chrome";

export interface ReadingModePanelProps {
  mode: ReadingMode;
  onModeChange: (mode: ReadingMode) => void;
  /** This chapter's rewording; null until known. */
  state: KindState | null;
  error?: AIErrorInfo;
  onRetry: () => void;
  /** No API key is set up. */
  noKey: boolean;
  onKeyReady: () => void;
  /** The original is showing although a mode is on. */
  showingOriginal: boolean;
  onShowOriginalChange: (on: boolean) => void;
  onClose: () => void;
}

const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export function ReadingModePanel({
  mode, onModeChange, state, error, onRetry, noKey, onKeyReady, showingOriginal, onShowOriginalChange, onClose,
}: ReadingModePanelProps) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  // The API key sheet opens in a portal: a click in it isn't a click outside.
  useClickOutside(ref, onClose, '[data-reader-header], [role="dialog"]');

  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    // Moves the focus only: choosing a mode starts AI work.
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]"));
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + step + items.length) % items.length]?.focus();
  };

  return (
    <motion.div
      ref={ref}
      {...dropIn}
      initial={reduce ? false : dropIn.initial}
      transition={PANEL_SPRING}
      onKeyDown={stopNavKeys}
      className={cn(READER_PANEL, "absolute top-15 right-3 origin-top-right")}
      style={{ maxHeight: "calc(100vh - 128px)" }}
    >
      <PanelHeader title="Reading mode" subtitle="The book itself never changes" onClose={onClose} closeLabel="Close reading mode" />
      <div className="space-y-3 overflow-y-auto px-3 pb-3">
        <div role="radiogroup" aria-label="Reading mode" onKeyDown={move} className="space-y-0.5">
          {READING_MODES.map((m) => {
            const selected = m.id === mode;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onModeChange(m.id)}
                className={cn(
                  "focus-ring flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left transition-colors duration-150",
                  selected ? "bg-fill-secondary" : "hover:bg-fill-quaternary",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm text-label", selected && "font-medium")}>{m.label}</span>
                  <span className="mt-0.5 block text-xs text-label-secondary">{m.description}</span>
                </span>
                <Check aria-hidden className={cn("size-4 shrink-0 text-brand", !selected && "invisible")} strokeWidth={2} />
              </button>
            );
          })}
        </div>

        {mode !== "off" && (noKey ? <NoKey onReady={onKeyReady} /> : (
          <>
            <ChapterState mode={mode} state={state} error={error} onRetry={onRetry} />
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-lg bg-fill-quaternary px-3 py-2">
              <span className="flex min-w-0 items-center gap-2 text-sm text-label">
                Show the original
                <Kbd>O</Kbd>
              </span>
              <Switch checked={showingOriginal} onCheckedChange={onShowOriginalChange} aria-label="Show the original" />
            </label>
          </>
        ))}
      </div>
    </motion.div>
  );
}

function ChapterState({ mode, state, error, onRetry }: Pick<ReadingModePanelProps, "mode" | "state" | "error" | "onRetry">) {
  if (state === "error") {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-fill-quaternary p-3">
        <p className="min-w-0 text-xs text-label-secondary">{error?.message || "This chapter couldn’t be reworded."}</p>
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RotateCw strokeWidth={1.75} />
          Retry
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="px-3 text-xs text-label-secondary">
      {state === "ready" ? `This chapter is ready in ${readingModeInfo(mode).label}.`
        : state === "skipped" ? "Nothing to reword in this chapter."
        : <ShimmerText>Rewording this chapter. You can keep reading the original.</ShimmerText>}
    </p>
  );
}
