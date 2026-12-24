"use client";

/** One quiet line for the reader's tool bar: chapters being worked on, or an offered check-in.
 *  Renders nothing when there is nothing to say. */

import { useState } from "react";
import { X } from "@/components/icons";
import { useOffer } from "@/components/companion/offer";
import { ProgressRing } from "@/components/ui/progress-ring";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { bulkProgress, useBulkRun } from "@/lib/ai/chapters";
import { cn } from "@/lib/utils";
import { bulkFailed, bulkHeadline } from "./bulk";

export interface ReaderStatusProps {
  filePath: string;
  chapterLabel: (index: number) => string;
  /** Show the run in the Formatting tab. */
  onOpenFormatting: () => void;
  className?: string;
}

export function ReaderStatus({ filePath, chapterLabel, onOpenFormatting, className }: ReaderStatusProps) {
  const offer = useOffer();
  const { status, running, dismiss } = useBulkRun(filePath);
  // Main remembers the last run: only one that was seen working is news when it ends.
  const [watched, setWatched] = useState<string | null>(null);
  if (running && status && watched !== status.runId) setWatched(status.runId);
  const run = status && (running || watched === status.runId) ? status : null;

  if (offer) return <Line className={className} onOpen={offer.onOpen} onClose={offer.onClose} closeLabel={offer.closeLabel} title={offer.label}><span className="truncate">{offer.label}</span></Line>;
  if (!run) return null;
  const at = run.active[0];
  return (
    <Line
      className={className}
      title={running && at ? `${bulkHeadline(run)}. Now: ${chapterLabel(at.chapterIndex)}` : bulkHeadline(run)}
      onOpen={onOpenFormatting}
      onClose={running ? undefined : dismiss}
      closeLabel="Hide this"
    >
      <ProgressRing size={16} stroke={2.5} value={bulkProgress(run)} color={!running && bulkFailed(run) ? "var(--system-orange)" : undefined} aria-label="Chapters done" className="shrink-0" />
      <span className="truncate">{bulkHeadline(run)}</span>
    </Line>
  );
}

function Line({ children, title, onOpen, onClose, closeLabel, className }: {
  children: React.ReactNode;
  /** The whole line, for when there is no room for it. */
  title: string;
  onOpen: () => void;
  onClose?: () => void;
  closeLabel: string;
  className?: string;
}) {
  const open = (
    <button type="button" onClick={onOpen} className="focus-ring flex h-8 min-w-0 items-center gap-2 rounded-md px-2.5 text-sm font-medium text-label-secondary tabular-nums transition-colors duration-150 hover:bg-fill-tertiary hover:text-label">
      {children}
    </button>
  );
  return (
    <div role="status" className={cn("flex min-w-0 items-center", className)}>
      <Tooltip><TooltipTrigger asChild>{open}</TooltipTrigger><TooltipContent>{title}</TooltipContent></Tooltip>
      {onClose && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={closeLabel} onClick={onClose} className="focus-ring grid size-7 shrink-0 place-items-center rounded-md text-label-secondary transition-colors duration-150 hover:bg-fill-tertiary hover:text-label">
              <X className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{closeLabel}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
