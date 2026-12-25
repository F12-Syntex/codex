"use client";

/** "9 min left in chapter": opens to the page scrubber, the time left in the book and Go to. */

import { useState } from "react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import type { TimeLeft } from "../../hooks/useReadingPace";
import { stopNavKeys } from "../chrome";

export interface PlaceMenuProps {
  timeLeft: TimeLeft | null;
  page: number;
  pages: number;
  /** "Chapter 3 of 14", or null on a page outside the story. */
  chapter: string | null;
  /** Percent of the book. */
  progress: number;
  onSeekPage?: (page: number) => void;
  onGoTo: () => void;
}

export function PlaceMenu({ timeLeft, page, pages, chapter, progress, onSeekPage, onGoTo }: PlaceMenuProps) {
  const [open, setOpen] = useState(false);
  /** Page under the thumb while it is dragged. */
  const [drag, setDrag] = useState<number | null>(null);
  const at = drag ?? page;
  const short = timeLeft?.chapter ?? (pages > 1 ? `Page ${page + 1} of ${pages}` : chapter ?? `${Math.round(progress)}% of the book`);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" className="min-w-0 rounded-md px-2.5 tabular-nums" title="Where you are">
          <span data-time-left className="truncate">{short}{timeLeft && <span className="group-data-[tight~=words]/row:hidden"> in chapter</span>}</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} collisionPadding={12} onKeyDown={stopNavKeys} aria-label="Where you are" className="glass-menu z-50 w-80 animate-pop-in rounded-xl p-4 text-sm text-label outline-none">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-headline">Page {at + 1} of {pages}</span>
            <span className="text-label-secondary tabular-nums">{Math.round(progress)}% of the book</span>
          </div>
          <Slider
            aria-label="Page in this chapter"
            className="mt-2.5"
            min={0}
            max={Math.max(1, pages - 1)}
            value={[at]}
            disabled={!onSeekPage || pages < 2}
            onValueChange={([v]) => setDrag(v)}
            onValueCommit={([v]) => { setDrag(null); onSeekPage?.(v); }}
          />
          <div className="mt-3 space-y-1 text-label-secondary">
            {chapter && <p>{chapter}</p>}
            {timeLeft && <p>{timeLeft.chapter} in this chapter</p>}
            {timeLeft?.book && <p>{timeLeft.book}</p>}
            {timeLeft && <p className="text-xs">{timeLeft.pace}</p>}
          </div>
          <Button variant="secondary" size="sm" className="mt-3.5 w-full" onClick={() => { setOpen(false); onGoTo(); }}>
            Go to a chapter or percentage
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
