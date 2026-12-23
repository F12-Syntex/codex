"use client";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { TimeLeft } from "../hooks/useReadingPace";

/** "12 min left in chapter" in the footer; hover or focus for the book and the pace behind it. */
export function TimeLeftLabel({ time }: { time: TimeLeft }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-time-left
            className="focus-ring h-6 shrink-0 cursor-default rounded-full px-1.5 text-xs tabular-nums text-label-secondary transition-colors duration-150 hover:text-label"
          >
            {time.chapter}<span className="max-xl:sr-only"> in chapter</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={14} className="h-auto flex-col items-start gap-0.5 rounded-lg px-3 py-2">
          <span className="tabular-nums">{time.chapter} in chapter</span>
          {time.book && <span className="tabular-nums">{time.book}</span>}
          <span className="font-normal text-label-secondary">{time.pace}</span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
