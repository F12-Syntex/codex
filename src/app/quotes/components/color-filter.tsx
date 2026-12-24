"use client";

import { HIGHLIGHT_COLORS, HIGHLIGHT_COLOR_LABELS, type HighlightColor } from "@shared/notes/types";
import { highlightVar } from "@/components/notes/colors";
import { cn } from "@/lib/utils";

/** Show highlights of one colour. Picking the chosen one again shows them all. */
export function ColorFilter({ value, onChange }: { value: HighlightColor | null; onChange: (c: HighlightColor | null) => void }) {
  return (
    <div role="group" aria-label="Show one colour" className="flex items-center gap-1">
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
        className={cn("focus-ring mr-1.5 rounded-sm text-sm font-semibold", value === null ? "text-label" : "text-label-secondary hover:text-label")}
      >
        All colours
      </button>
      {HIGHLIGHT_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          title={HIGHLIGHT_COLOR_LABELS[c]}
          aria-label={`Only ${HIGHLIGHT_COLOR_LABELS[c].toLowerCase()}`}
          aria-pressed={value === c}
          onClick={() => onChange(value === c ? null : c)}
          className="focus-ring grid size-7 place-items-center rounded-full"
        >
          <span
            className={cn("size-4.5 rounded-full", value === c && "ring-2 ring-label ring-offset-2 ring-offset-canvas")}
            style={{ background: highlightVar(c) }}
          />
        </button>
      ))}
    </div>
  );
}
