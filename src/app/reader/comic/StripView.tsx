"use client";

/**
 * Webtoon strip: every page in one column. Positions are computed from the page sizes, so only
 * the pages near the window exist in the document, however long the chapter is.
 */

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComicPageInfo, ComicPageSize, ComicView } from "@shared/comic/types";
import { ComicImage } from "./ComicImage";
import type { ComicJump, ComicViewHandle } from "./types";
import { useElementSize } from "./use-element-size";

const GAP = 16;
/** The page under this line (a third down the window) is the one being read. */
const LINE = 1 / 3;

interface StripViewProps {
  ref: React.Ref<ComicViewHandle>;
  pages: ComicPageInfo[];
  view: ComicView;
  jump: ComicJump;
  onPosition: (page: number, offset: number) => void;
  onZoom: (dir: 1 | -1) => void;
  onToggleChrome: () => void;
  onSize: (index: number, size: ComicPageSize) => void;
}

/** Last index whose top is at or above `y`. */
function indexAt(tops: readonly number[], y: number): number {
  let lo = 0;
  let hi = tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function StripView({ ref, pages, view, jump, onPosition, onZoom, onToggleChrome, onSize }: StripViewProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const box = useElementSize(boxRef);
  const width = Math.round((box.width * view.stripWidth) / 100);

  const { tops, heights, total } = useMemo(() => {
    const known = pages.find((p) => p.width > 0);
    const guess = known ? known.height / known.width : 1.4;
    const tops: number[] = [];
    const heights: number[] = [];
    let y = 0;
    for (const p of pages) {
      const h = Math.round(width * (p.width > 0 ? p.height / p.width : guess));
      tops.push(y);
      heights.push(h);
      y += h + (view.stripGap ? GAP : 0);
    }
    return { tops, heights, total: y };
  }, [pages, width, view.stripGap]);

  const [range, setRange] = useState<[number, number]>([0, 0]);
  /** What the reading line is on; survives resizes and late page sizes. */
  const anchor = useRef<{ page: number; offset: number } | null>(null);

  const update = useCallback((report: boolean) => {
    const el = boxRef.current;
    if (!el || el.clientHeight === 0) return;
    const vh = el.clientHeight;
    const first = indexAt(tops, el.scrollTop - vh);
    const last = indexAt(tops, el.scrollTop + vh * 2.5);
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
    if (!report) return;
    const y = el.scrollTop + vh * LINE;
    const page = indexAt(tops, y);
    anchor.current = { page, offset: Math.min(1, (y - tops[page]) / Math.max(1, heights[page])) };
    // At the very end the last page counts as read even if it is too short to reach the line.
    const atEnd = el.scrollTop + vh >= el.scrollHeight - 2;
    onPosition(atEnd ? tops.length - 1 : page, atEnd ? 1 : anchor.current.offset);
  }, [tops, heights, onPosition]);

  // Requested jumps, and holding the place when sizes change.
  const done = useRef<ComicJump | null>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || width === 0) return;
    const isJump = done.current !== jump;
    done.current = jump;
    if (isJump) anchor.current = jump.offset === undefined ? null : { page: jump.page, offset: jump.offset };
    const a = anchor.current;
    el.scrollTop = a ? tops[a.page] + a.offset * heights[a.page] - el.clientHeight * LINE : tops[isJump ? jump.page : 0];
    update(isJump);
  }, [jump, tops, heights, width, update]);

  useImperativeHandle(ref, () => ({
    advance: (dir) => boxRef.current?.scrollBy({ top: dir * boxRef.current.clientHeight * 0.85, behavior: "smooth" }),
    nudge: (dir) => boxRef.current?.scrollBy({ top: dir * 160, behavior: "smooth" }),
  }), []);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let sum = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      sum += e.deltaY;
      if (Math.abs(sum) < 40) return;
      onZoom(sum < 0 ? 1 : -1);
      sum = 0;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [onZoom]);

  const shown: number[] = [];
  for (let i = range[0]; i <= Math.min(range[1], pages.length - 1); i++) shown.push(i);

  return (
    <div
      ref={boxRef}
      data-comic-strip
      className="size-full overflow-x-hidden overflow-y-auto [overflow-anchor:none] [scrollbar-width:none]"
      onScroll={() => update(true)}
      onClick={onToggleChrome}
    >
      <div className="relative mx-auto" style={{ width, height: total }}>
        {width > 0 && shown.map((i) => (
          <ComicImage key={pages[i].url} url={pages[i].url} index={i} onSize={onSize} className="absolute left-0 w-full" style={{ top: tops[i], height: heights[i] }} />
        ))}
      </div>
    </div>
  );
}
