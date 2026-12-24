"use client";

/**
 * Reading ruler: keeps a few lines clear and steps the rest of the page back. The band snaps to
 * the real lines of the page and follows the pointer, or ↑/↓ line by line (past the last line it
 * turns the page). It is paint only: clicks and text selection go straight through.
 *
 * One element does it all: the band's own (huge) shadow in the paper colour is the dimming, so
 * moving it is a transform.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import { lineAt, linesOf, rulerBand, type TextLine } from "@shared/reader-comfort";
import { readerParked } from "@/lib/shell/reader-session";
import { shouldIgnoreShortcut } from "@/lib/shortcuts";
import { pageBoxes } from "../lib/page-geometry";

export interface RulerSettings {
  /** Lines kept clear (1–6). */
  lines: number;
  /** How far the rest steps back, in percent (20–95). */
  dim: number;
}

interface ReadingRulerProps extends RulerSettings {
  sliderRef: RefObject<HTMLDivElement | null>;
  /** The page's clipping box; the ruler is drawn inside it. */
  pageRef: RefObject<HTMLDivElement | null>;
  currentPage: number;
  stride: number;
  pageWidth: number;
  columnPitch: number;
  columnGap: number;
  /** Line height in px. */
  linePx: number;
  fontSize: number;
  /** Changes with the text layout. */
  layoutKey: string;
  content: unknown;
  /** ↓ on the last line / ↑ on the first. */
  onTurn: (dir: "next" | "prev") => void;
  /** The arrow keys moved the band to this height (scrolling pages bring it into view). */
  onBand?: (top: number) => void;
}

export function ReadingRuler({
  lines: count, dim, sliderRef, pageRef, currentPage, stride, pageWidth, columnPitch, columnGap, linePx, fontSize, layoutKey, content, onTurn, onBand,
}: ReadingRulerProps) {
  const reduce = useReducedMotion();
  const [textLines, setTextLines] = useState<TextLine[]>([]);
  const [index, setIndex] = useState(0);
  /** Last place the pointer was over the page (null = the arrow keys lead). */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  /** Where to land after ↑/↓ turned the page. */
  const landOn = useRef<"first" | "last">("first");

  const indexAt = useCallback((lines: TextLine[], p: { x: number; y: number }) => {
    const box = pageRef.current?.getBoundingClientRect();
    if (!box) return -1;
    return lineAt(lines, Math.max(0, Math.floor((p.x - box.left + columnGap / 2) / columnPitch)), p.y - box.top);
  }, [columnGap, columnPitch, pageRef]);

  useEffect(() => {
    const slider = sliderRef.current;
    if (!slider || stride <= 0 || pageWidth <= 0) return;
    const read = () => {
      const boxes = pageBoxes(slider, currentPage, stride, pageWidth);
      const next = linesOf(boxes, columnPitch, columnGap, 1.6 * Math.max(linePx, fontSize * 1.4));
      setTextLines(next);
      const at = pointer.current ? indexAt(next, pointer.current) : landOn.current === "last" ? next.length - 1 : 0;
      landOn.current = "first";
      setIndex(Math.max(0, at));
    };
    read();
    let alive = true;
    void document.fonts?.ready.then(() => { if (alive) read(); });
    return () => { alive = false; };
  }, [sliderRef, currentPage, stride, pageWidth, columnPitch, columnGap, linePx, fontSize, layoutKey, content, indexAt]);

  useEffect(() => {
    let frame = 0;
    const onMove = (e: MouseEvent) => {
      const page = pageRef.current;
      if (!page || !(e.target instanceof Node) || !page.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[role="toolbar"]')) return;
      const last = pointer.current;
      // After the arrow keys, a nudge of the desk shouldn't take the band back.
      if (!last && Math.abs(e.movementX) + Math.abs(e.movementY) < 3) return;
      pointer.current = { x: e.clientX, y: e.clientY };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!pointer.current) return;
        const i = indexAt(textLines, pointer.current);
        if (i >= 0) setIndex(i);
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (readerParked() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || shouldIgnoreShortcut(e)) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      pointer.current = null;
      const next = index + (e.key === "ArrowDown" ? 1 : -1);
      if (next >= 0 && next < textLines.length) {
        landOn.current = "first";
        setIndex(next);
        onBand?.(textLines[next].top);
        return;
      }
      landOn.current = next < 0 ? "last" : "first";
      onTurn(next < 0 ? "prev" : "next");
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("keydown", onKey);
    };
  }, [index, indexAt, onTurn, onBand, pageRef, textLines]);

  const band = useMemo(() => rulerBand(textLines, Math.min(index, textLines.length - 1), count, linePx), [textLines, index, count, linePx]);
  if (!band) return null;

  const columnWidth = Math.min(pageWidth, columnPitch - columnGap);
  return (
    <div aria-hidden data-reading-ruler className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="absolute left-0 top-0 rounded-sm"
        style={{
          width: columnWidth + 16,
          height: band.bottom - band.top,
          transform: `translate(${band.column * columnPitch - 8}px, ${band.top}px)`,
          transition: reduce ? "none" : "transform 0.16s cubic-bezier(0.32, 0.72, 0, 1), height 0.16s cubic-bezier(0.32, 0.72, 0, 1)",
          boxShadow: `0 0 0 200vmax color-mix(in srgb, var(--canvas) ${dim}%, transparent)`,
        }}
      />
    </div>
  );
}
