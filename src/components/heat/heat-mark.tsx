"use client";

/** A chapter's heat in a list: a flame and its number, bold for the big ones. Without a score it
 *  shows on hover and focus, to give one. Inside a `group/row`. */

import { Flame } from "@/components/icons";
import { cn } from "@/lib/utils";
import { HOT, heatWord } from "@shared/heat/types";

export function HeatMark({ score, chapter, onOpen, className }: {
  score: number | null;
  chapter: string;
  onOpen: (anchor: HTMLElement) => void;
  className?: string;
}) {
  const hot = score !== null && score >= HOT;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={score === null ? `Give ${chapter} a heat score` : `Heat ${score}, ${heatWord(score).toLowerCase()}: ${chapter}`}
      title={score === null ? "Give it a heat score" : `Heat ${score}: ${heatWord(score)}`}
      onClick={(e) => onOpen(e.currentTarget)}
      className={cn(
        "focus-ring flex h-7 min-w-14 items-center justify-end gap-1 rounded-md px-1.5 text-sm tabular-nums transition-colors duration-150 hover:bg-fill-secondary",
        hot ? "font-bold text-heat-4" : "font-medium text-label-secondary hover:text-label",
        score === null && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
        className,
      )}
    >
      <Flame aria-hidden className={cn("size-4 shrink-0", !hot && "opacity-45")} />
      {score}
    </button>
  );
}
