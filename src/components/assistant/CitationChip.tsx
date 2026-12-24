"use client";

/**
 * A link from an answer to the paragraph it rests on. In prose it is the source's number; under an
 * answer it names the place. Hovering shows the passage.
 */

import * as React from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { Citation } from "@shared/assistant/types";
import { cn } from "@/lib/utils";
import { useAssistantUI } from "./context";

/** "Ch 12 ¶4" → "Chapter 12, paragraph 4". */
export function placeName(label: string): string {
  const m = /^Ch (.+) ¶(\d+)$/.exec(label);
  return m ? `${/^\d/.test(m[1]) ? "Chapter " : ""}${m[1]}, paragraph ${m[2]}` : label;
}

export interface CitationChipProps {
  citation: Citation;
  /** 1-based number shown when `compact`. */
  n?: number;
  compact?: boolean;
  className?: string;
}

export function CitationChip({ citation, n, compact = false, className }: CitationChipProps) {
  const { reveal } = useAssistantUI();
  const place = placeName(citation.label);
  return (
    <TooltipPrimitive.Provider delayDuration={180} skipDelayDuration={300}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>
          <button
            type="button"
            onClick={() => reveal(citation.ref)}
            aria-label={`Go to ${place}`}
            className={cn(
              "focus-ring inline-flex items-center justify-center rounded-full bg-fill-secondary font-medium whitespace-nowrap text-label tabular-nums transition-colors duration-150 hover:bg-fill",
              compact ? "ml-0.5 h-4.5 min-w-4.5 -translate-y-px px-1.5 align-middle text-2xs text-label-secondary" : "h-8 px-3 text-xs",
              className,
            )}
          >
            {compact && n !== undefined ? n : place}
          </button>
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side="top"
            sideOffset={6}
            collisionPadding={12}
            className="glass-menu z-[120] w-72 animate-fade-in rounded-xl p-3 text-label"
          >
            <p className="text-xs text-label-secondary">{place}</p>
            <p className="mt-1 line-clamp-5 font-book text-sm font-normal text-label">
              {citation.snippet ? `“${citation.snippet}”` : "Go to this paragraph."}
            </p>
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
