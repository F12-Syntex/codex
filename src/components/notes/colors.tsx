"use client";

/** Highlight colour swatches, shared by the selection pill, the highlight popover and filters. */

import { useCallback, useSyncExternalStore } from "react";
import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";
import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_COLORS, HIGHLIGHT_COLOR_LABELS, isHighlightColor, type HighlightColor } from "@shared/notes/types";

/** From the app's system colours, so it follows the appearance. The system pink is close to red;
 *  a touch of purple makes the swatch match its name. */
export const highlightVar = (c: HighlightColor) =>
  c === "pink" ? "color-mix(in srgb, var(--system-pink) 68%, var(--system-purple))" : `var(--system-${c})`;

const LAST_COLOR_KEY = "codex:highlight-color";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const readLast = (): HighlightColor => {
  try {
    const v = localStorage.getItem(LAST_COLOR_KEY);
    return isHighlightColor(v) ? v : DEFAULT_HIGHLIGHT_COLOR;
  } catch {
    return DEFAULT_HIGHLIGHT_COLOR;
  }
};

/** The last colour used, remembered across windows and restarts. */
export function useLastHighlightColor(): [HighlightColor, (c: HighlightColor) => void] {
  const color = useSyncExternalStore(subscribe, readLast, () => DEFAULT_HIGHLIGHT_COLOR);
  const set = useCallback((c: HighlightColor) => {
    try { localStorage.setItem(LAST_COLOR_KEY, c); } catch { /* private mode: this session only */ }
    listeners.forEach((l) => l());
  }, []);
  return [color, set];
}

export function ColorDot({ color, className }: { color: HighlightColor; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-full", className)} style={{ background: highlightVar(color) }} />;
}

export function ColorSwatches({ selected, onPick, label, hint, className }: {
  selected: HighlightColor | null;
  onPick: (c: HighlightColor) => void;
  /** Accessible name and tooltip of one swatch. */
  label: (name: string) => string;
  /** Extra tooltip text for the selected swatch (e.g. its shortcut). */
  hint?: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Highlight colour" className={cn("flex items-center", className)}>
      {HIGHLIGHT_COLORS.map((c) => {
        const on = c === selected;
        const text = label(HIGHLIGHT_COLOR_LABELS[c]);
        return (
          <button
            key={c}
            type="button"
            aria-label={text}
            aria-pressed={on}
            title={on && hint ? `${text} (${hint})` : text}
            data-highlight-color={c}
            onClick={() => onPick(c)}
            className="focus-ring pressable inline-flex size-7 shrink-0 items-center justify-center rounded-full transition-colors duration-150 hover:bg-fill-tertiary"
          >
            <span
              className={cn(
                "inline-flex size-4 items-center justify-center rounded-full transition-shadow duration-150",
                on && "ring-2 ring-label-tertiary ring-offset-2 ring-offset-elevated",
              )}
              style={{ background: highlightVar(c) }}
            >
              {/* Not by colour alone: the selected swatch also carries a tick. */}
              {on && <Check aria-hidden className="size-3" strokeWidth={3} style={{ color: "rgb(0 0 0 / 0.7)" }} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
