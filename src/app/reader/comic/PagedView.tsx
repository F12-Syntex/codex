"use client";

/**
 * One page or one spread filling the window. Sizes are computed (not left to CSS) so facing pages
 * share a height and meet exactly at the fold.
 */

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import type { ComicPageInfo, ComicPageSize, ComicView } from "@shared/comic/types";
import { cn } from "@/lib/utils";
import { ComicImage } from "./ComicImage";
import type { ComicJump, ComicViewHandle } from "./types";
import { useElementSize } from "./use-element-size";

const WHEEL_THRESHOLD = 80;
/** A trackpad flick keeps sending events: one turn per flick. */
const WHEEL_COOLDOWN = 280;
const DRAG_SLOP = 5;

interface PagedViewProps {
  ref: React.Ref<ComicViewHandle>;
  pages: ComicPageInfo[];
  spreads: number[][];
  spreadIndex: number;
  view: ComicView;
  zoom: number;
  jump: ComicJump;
  onStep: (dir: 1 | -1) => void;
  onZoom: (dir: 1 | -1) => void;
  onToggleChrome: () => void;
  onSize: (index: number, size: ComicPageSize) => void;
}

export function PagedView({ ref, pages, spreads, spreadIndex, view, zoom, jump, onStep, onZoom, onToggleChrome, onSize }: PagedViewProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const box = useElementSize(boxRef);
  const rtl = view.direction === "rtl";
  const spread = useMemo(() => spreads[spreadIndex] ?? [], [spreads, spreadIndex]);

  const tiles = useMemo(() => {
    const known = pages.find((p) => p.width > 0);
    const guess = known ? known.width / known.height : 0.7;
    const aspects = spread.map((i) => (pages[i].width > 0 ? pages[i].width / pages[i].height : guess));
    const total = aspects.reduce((a, b) => a + b, 0) || 1;
    const tallest = Math.max(1, ...spread.map((i) => pages[i].height));
    const heights = {
      page: Math.min(box.height, box.width / total),
      width: box.width / total,
      height: box.height,
      original: tallest > 1 ? tallest / (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) : box.height,
    };
    const height = Math.floor(heights[view.fit] * zoom);
    const list = spread.map((i, k) => ({ i, width: Math.floor(height * aspects[k]), height }));
    return rtl ? list.reverse() : list;
  }, [pages, spread, box, view.fit, zoom, rtl]);

  // A new page starts at its top, on the side reading starts from; going back lands on the end.
  // Repeated once the window is measured, and when real page sizes replace guessed ones unless the
  // page was moved meanwhile.
  const measured = box.width > 0;
  const sized = spread.every((i) => pages[i].width > 0);
  const aligned = useRef<{ key: unknown[]; left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || !measured) return;
    const key = [jump, spreadIndex, rtl, view.fit];
    const last = aligned.current;
    const samePage = !!last && last.key.every((k, i) => k === key[i]);
    if (samePage && (Math.abs(el.scrollLeft - last.left) > 1 || Math.abs(el.scrollTop - last.top) > 1)) return;
    const end = jump.edge === "end";
    el.scrollTop = end ? el.scrollHeight : 0;
    el.scrollLeft = end !== rtl ? el.scrollWidth : 0;
    aligned.current = { key, left: el.scrollLeft, top: el.scrollTop };
  }, [jump, spreadIndex, rtl, view.fit, measured, sized]);

  // Zooming keeps the middle of the window where it was.
  const centre = useRef({ x: 0.5, y: 0.5 });
  const remember = useCallback(() => {
    const el = boxRef.current;
    if (el) centre.current = { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight };
  }, []);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.scrollLeft = centre.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = centre.current.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);

  // Keep the neighbours decoded, and only those.
  const kept = useRef(new Map<string, HTMLImageElement>());
  useEffect(() => {
    const near = [1, 2, -1].flatMap((d) => spreads[spreadIndex + d] ?? []).map((i) => pages[i].url);
    for (const url of kept.current.keys()) if (!near.includes(url)) kept.current.delete(url);
    for (const url of near) {
      if (kept.current.has(url)) continue;
      const img = new Image();
      img.src = url;
      img.decode().catch(() => undefined);
      kept.current.set(url, img);
    }
  }, [spreads, spreadIndex, pages]);

  /** Moves within a page that is taller than the window; false when there is nothing left to show. */
  const scrollBy = useCallback((dir: 1 | -1, amount: number, smooth: boolean) => {
    const el = boxRef.current;
    if (!el) return false;
    const room = dir > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
    if (room <= 2) return false;
    el.scrollBy({ top: dir * Math.min(room, amount), behavior: smooth ? "smooth" : "auto" });
    return true;
  }, []);

  useImperativeHandle(ref, () => ({
    advance: (dir) => { if (!scrollBy(dir, (boxRef.current?.clientHeight ?? 0) * 0.85, true)) onStep(dir); },
    nudge: (dir) => { if (!scrollBy(dir, 120, true)) onStep(dir); },
  }), [scrollBy, onStep]);

  const wheel = useRef({ sum: 0, at: 0, turned: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const w = wheel.current;
      if (e.timeStamp - w.at > 200) w.sum = 0;
      w.at = e.timeStamp;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        w.sum += e.deltaY;
        if (Math.abs(w.sum) < 40) return;
        remember();
        onZoom(w.sum < 0 ? 1 : -1);
        w.sum = 0;
        return;
      }
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // sideways panning stays native
      const dir = e.deltaY > 0 ? 1 : -1;
      const room = dir > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
      if (room > 2) { w.sum = 0; w.turned = e.timeStamp; return; } // native scroll; no turn on the same flick
      e.preventDefault();
      if (e.timeStamp - w.turned < WHEEL_COOLDOWN) return;
      w.sum += e.deltaY;
      if (Math.abs(w.sum) >= WHEEL_THRESHOLD) {
        w.sum = 0;
        w.turned = e.timeStamp;
        onStep(dir);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [onStep, onZoom, remember]);

  // Drag to pan; a press that doesn't move is a click on the left, middle or right of the window.
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const pannable = tiles.length > 0 && (tiles[0].height > box.height + 1 || tiles.reduce((a, t) => a + t.width, 0) > box.width + 1);

  return (
    <div
      ref={boxRef}
      data-comic-paged
      className={cn("size-full overflow-auto [scrollbar-width:none]", pannable && "cursor-grab active:cursor-grabbing")}
      onScroll={remember}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
        d.moved = true;
        e.currentTarget.scrollLeft = d.left - dx;
        e.currentTarget.scrollTop = d.top - dy;
      }}
      onPointerCancel={() => { drag.current = null; }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.moved) return;
        const box = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - box.left) / box.width;
        if (x > 0.3 && x < 0.7) onToggleChrome();
        else onStep((x >= 0.7) === rtl ? -1 : 1);
      }}
    >
      <div className="flex min-h-full w-max min-w-full items-center justify-center">
        {box.width > 0 && tiles.map((t) => (
          <ComicImage key={pages[t.i].url} url={pages[t.i].url} index={t.i} onSize={onSize} className="shrink-0" style={{ width: t.width, height: t.height }} />
        ))}
      </div>
    </div>
  );
}
