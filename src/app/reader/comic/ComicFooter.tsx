"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import type { ComicPageInfo } from "@shared/comic/types";
import { cn } from "@/lib/utils";
import { ChromeButton } from "../components/chrome";

interface ComicFooterProps {
  pages: ComicPageInfo[];
  /** Pages on screen, in reading order. */
  current: number[];
  sectionTitle: string;
  /** Right-to-left: the bar fills from the right and the arrows swap. */
  rtl: boolean;
  onStep: (dir: 1 | -1) => void;
  onSeek: (page: number) => void;
}

export function ComicFooter({ pages, current, sectionTitle, rtl, onStep, onSeek }: ComicFooterProps) {
  const first = current[0] ?? 0;
  const last = current[current.length - 1] ?? 0;
  const atStart = first === 0;
  const atEnd = last >= pages.length - 1;
  return (
    <div className="flex h-15 items-center justify-center px-4">
      <div className="glass-thick flex h-10 min-w-0 max-w-full items-center gap-0.5 rounded-full p-1" data-comic-footer>
        <ChromeButton onClick={() => onStep(rtl ? 1 : -1)} disabled={rtl ? atEnd : atStart} title={rtl ? "Next page (←)" : "Previous page (←)"} aria-label={rtl ? "Next page" : "Previous page"}>
          <ChevronLeft strokeWidth={2} />
        </ChromeButton>
        <div className="flex min-w-0 items-center gap-3 px-2">
          <span className="min-w-0 max-w-48 truncate text-xs text-label-secondary" title={sectionTitle}>{sectionTitle}</span>
          <PageScrubber pages={pages} page={last} rtl={rtl} onSeek={onSeek} />
          <span className="shrink-0 text-xs font-medium tabular-nums text-label-secondary">
            {first + 1}{last > first && `–${last + 1}`}
            <span className="font-normal"> of {pages.length}</span>
          </span>
        </div>
        <ChromeButton onClick={() => onStep(rtl ? -1 : 1)} disabled={rtl ? atStart : atEnd} title={rtl ? "Previous page (→)" : "Next page (→)"} aria-label={rtl ? "Previous page" : "Next page"}>
          <ChevronRight strokeWidth={2} />
        </ChromeButton>
      </div>
    </div>
  );
}

/** Drag or hover to preview a page; the reader only moves on release. */
function PageScrubber({ pages, page, rtl, onSeek }: { pages: ComicPageInfo[]; page: number; rtl: boolean; onSeek: (page: number) => void }) {
  const railRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<{ page: number; x: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const n = pages.length;
  const shown = dragging && preview ? preview.page : page;
  const frac = n > 0 ? (shown + 1) / n : 1;

  const at = (clientX: number) => {
    const r = railRef.current!.getBoundingClientRect();
    const x = Math.min(r.width, Math.max(0, clientX - r.left));
    const along = (rtl ? r.width - x : x) / Math.max(1, r.width);
    return { page: Math.min(n - 1, Math.max(0, Math.ceil(along * n) - 1)), x };
  };

  return (
    <div
      role="slider"
      aria-label="Page"
      aria-valuemin={1}
      aria-valuemax={n}
      aria-valuenow={page + 1}
      tabIndex={0}
      className="focus-ring group/scrub flex h-6 w-40 shrink-0 cursor-pointer items-center rounded-full px-1.5 lg:w-72"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        setPreview(at(e.clientX));
      }}
      onPointerMove={(e) => setPreview(at(e.clientX))}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        onSeek(at(e.clientX).page);
      }}
      onPointerCancel={() => { setDragging(false); setPreview(null); }}
      onPointerLeave={() => { if (!dragging) setPreview(null); }}
    >
      <div ref={railRef} className="relative flex h-full w-full items-center">
        <div className={cn("relative h-1 w-full overflow-hidden rounded-full bg-fill-secondary transition-[height] duration-200 ease-apple group-hover/scrub:h-1.5", dragging && "h-1.5")}>
          <div className={cn("absolute inset-0 rounded-full bg-brand", rtl ? "origin-right" : "origin-left")} style={{ transform: `scaleX(${frac})` }} />
        </div>
        {preview && (
          <div className="pointer-events-none absolute bottom-full mb-3 flex -translate-x-1/2 flex-col items-center gap-1 rounded-lg bg-elevated p-1 shadow-lg hairline" style={{ left: preview.x }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pages[preview.page].url} alt="" className="h-36 w-26 rounded-sm bg-fill-quaternary object-cover object-top" />
            <span className="text-2xs font-medium tabular-nums text-label">Page {preview.page + 1}</span>
          </div>
        )}
      </div>
    </div>
  );
}
