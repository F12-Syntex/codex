"use client";

/**
 * The row under the text. In pages mode it turns them and says which one this is; scrolling, it is
 * there only while it has something to say: the way back after a jump, pages turning by themselves,
 * a "what if" being read. It has its own height and never covers a line.
 */

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, CornerUpLeft, GitBranch, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { BarButton } from "./bits";

export interface PageFootProps {
  /** Null while scrolling. */
  pages: { page: number; count: number; onPrev: (() => void) | null; onNext: (() => void) | null } | null;
  /** After a link, a search result or Go to. */
  back: { go: () => void; dismiss: () => void } | null;
  /** The "what if" on screen. */
  branch: { name: string; onExit: () => void } | null;
  autoTurn: ReactNode;
}

export function PageFoot({ pages, back, branch, autoTurn }: PageFootProps) {
  if (!pages && !back && !branch && !autoTurn) return null;
  return (
    <div data-reader-foot className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-4">
      <div className="flex min-w-0 items-center">
        {back && (
          <>
            <Button variant="ghost" size="sm" onClick={back.go} title="Back (Alt+Left)" className="min-w-0 rounded-md px-2.5 text-label">
              <CornerUpLeft /><span className="truncate">Back to where you were</span>
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={back.dismiss} aria-label="Stay here" title="Stay here"><X /></Button>
          </>
        )}
      </div>
      <div className="flex items-center">
        {pages && !branch && (
          <>
            <BarButton label="Previous page" disabled={!pages.onPrev} onClick={() => pages.onPrev?.()}><ChevronLeft /></BarButton>
            <span className="min-w-20 text-center text-sm font-medium text-label-secondary tabular-nums">{pages.page + 1} of {pages.count}</span>
            <BarButton label="Next page" disabled={!pages.onNext} onClick={() => pages.onNext?.()}><ChevronRight /></BarButton>
          </>
        )}
        {branch && (
          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-label">
            <GitBranch className="size-4.5 shrink-0 text-brand" />
            <span className="max-w-60 truncate">What if: {branch.name}</span>
            <Button variant="secondary" size="xs" onClick={branch.onExit}>Back to the book</Button>
          </span>
        )}
      </div>
      <div className="flex min-w-0 justify-end">{autoTurn}</div>
    </div>
  );
}
