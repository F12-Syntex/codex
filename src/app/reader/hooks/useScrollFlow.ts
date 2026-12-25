"use client";

/**
 * useScrollFlow — the chapter as one scrolling column ("Scroll" in Text & Page).
 *
 * It keeps the contract of `usePageAnchor` (same anchor, same `PageInfo`), so saving, time left,
 * the spoiler frontier and the panels don't know the difference. The scroll position leads: pages
 * are derived from it (`scrollPageAt`), and a page number set from outside (footer, page keys, auto
 * turn) scrolls there.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import { OverscrollGate, scrollPageAt, type ScrollMetrics } from "@shared/reader-comfort";
import { scaleOffset } from "@shared/pipeline/source-selection";
import { readerParked } from "@/lib/shell/reader-session";
import { shouldIgnoreShortcut } from "@/lib/shortcuts";
import { firstPointBelow, paraLength, parasBetween, topOf } from "../lib/page-geometry";
import type { PositionControl } from "./usePageAnchor";

/** A scroll that stands still this long has come to rest (less than `OverscrollGate`'s pause). */
const REST_MS = 140;
/** Following the voice waits this long after the reader scrolled. */
const HANDS_OFF_MS = 3000;

interface UseScrollFlowOptions {
  enabled: boolean;
  control: PositionControl;
  /** The element that scrolls; the text starts `padding` below its top. */
  scrollerRef: RefObject<HTMLDivElement | null>;
  sliderRef: RefObject<HTMLDivElement | null>;
  chapterId: string | null;
  currentPage: number;
  /** Height of the reading area, without the margins. */
  viewHeight: number;
  stride: number;
  layoutKey: string;
  content: unknown;
  animated: boolean;
  /** `byHand`: the reader scrolled, rather than a jump or a page key. */
  onScrolled?: (page: number, byHand: boolean) => void;
  onVisibleRange?: (first: number, last: number) => void;
  /** Scrolled on past the end (or back past the start) of the chapter. */
  onPastEdge?: (dir: "next" | "prev") => void;
  /** Something stands over the text: its keys aren't for scrolling. */
  covered: boolean;
  /** ↑/↓ belong to the reading ruler while it is on. */
  arrowKeys: boolean;
}

export function useScrollFlow({
  enabled, control, scrollerRef, sliderRef, chapterId, currentPage, viewHeight, stride, layoutKey, content, animated,
  onScrolled, onVisibleRange, onPastEdge, covered, arrowKeys,
}: UseScrollFlowOptions): { relocate: () => void; scrollToY: (y: number, smooth?: boolean) => void; handsOff: () => boolean } {
  const { anchorRef, restored, resolve, onReflow, onPageInfo } = control;
  const reduce = useReducedMotion();
  const on = enabled && stride > 0 && viewHeight > 0 && !!chapterId;

  /** Where a scroll we started is heading. `keep`: a layout change, the anchor stays as it is. */
  const heading = useRef<{ y: number; keep: boolean } | null>(null);
  /** Page of the current scroll position, and the last `currentPage` acted on. */
  const shownPage = useRef(0);
  const seenPage = useRef(0);
  const fresh = useRef(true);
  /** Where an instant jump landed: its scroll event is ours, not the reader's. */
  const landed = useRef(-1);
  const cb = useRef({ onScrolled, onVisibleRange, onPastEdge });
  const askedPage = useRef(currentPage);
  /** When the reader last scrolled by hand: the voice doesn't pull the text back right after. */
  const byHandAt = useRef(-Infinity);
  useLayoutEffect(() => {
    cb.current = { onScrolled, onVisibleRange, onPastEdge };
    askedPage.current = currentPage;
  });

  const metrics = useCallback((): ScrollMetrics => {
    const el = scrollerRef.current;
    return { max: el ? el.scrollHeight - el.clientHeight : 0, stride };
  }, [scrollerRef, stride]);

  const reportRange = useCallback(() => {
    const el = scrollerRef.current;
    const slider = sliderRef.current;
    if (el && slider) cb.current.onVisibleRange?.(...parasBetween(slider, el.scrollTop, el.scrollTop + viewHeight));
  }, [scrollerRef, sliderRef, viewHeight]);

  /** `always`: say so even when the page is the same, as the reader has taken over by hand. */
  const report = useCallback((byHand: boolean, always = false) => {
    const el = scrollerRef.current;
    if (!el) return;
    const page = scrollPageAt(el.scrollTop, metrics());
    if (!always && page === shownPage.current && page === seenPage.current) return;
    shownPage.current = page;
    seenPage.current = page;
    cb.current.onScrolled?.(page, byHand);
  }, [scrollerRef, metrics]);

  /** The text has come to rest: take the anchor and say what is on screen. */
  const settle = useCallback((keep: boolean) => {
    const el = scrollerRef.current;
    const slider = sliderRef.current;
    if (!on || !el || !slider || !chapterId) return;
    const y = el.scrollTop;
    const page = scrollPageAt(y, metrics());
    const start = firstPointBelow(slider, y);
    const a = anchorRef.current;
    const kept = keep && a?.chapterId === chapterId;
    if (!kept) anchorRef.current = start ? { chapterId, paraId: start.paraId, offset: start.offset, length: start.length, page, atStart: y <= 1 } : null;
    shownPage.current = page;
    onPageInfo({ chapterId, page, start, end: firstPointBelow(slider, y + viewHeight), cause: kept ? "reflow" : "turn" });
    reportRange();
  }, [on, scrollerRef, sliderRef, chapterId, metrics, anchorRef, onPageInfo, viewHeight, reportRange]);

  const go = useCallback((y: number, opts: { smooth: boolean; keep?: boolean }) => {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(Math.round(y), metrics().max));
    const keep = !!opts.keep;
    const far = Math.abs(el.scrollTop - target);
    // Further than about a screen it cuts: a long slide past the text makes people queasy.
    if (opts.smooth && !reduce && far >= 1 && far <= viewHeight * 1.5) {
      heading.current = { y: target, keep };
      el.scrollTo({ top: target, behavior: "smooth" });
      return;
    }
    heading.current = null;
    el.scrollTo({ top: target, behavior: "instant" });
    landed.current = el.scrollTop;
    if (!keep) report(false);
    settle(keep);
  }, [scrollerRef, metrics, report, settle, reduce, viewHeight]);

  const relocate = useCallback(() => {
    const slider = sliderRef.current;
    const a = anchorRef.current;
    if (!on || !slider || !a || a.chapterId !== chapterId) return;
    let y = 0;
    if (!a.atStart) {
      const index = resolve(a.paraId);
      if (index < 0) {
        anchorRef.current = null; // the file changed
        return;
      }
      const el = slider.querySelector<HTMLElement>(`[data-para-idx="${index}"]`);
      y = topOf(slider, index, el?.dataset.paraId === a.paraId ? scaleOffset(a.offset, a.length, paraLength(el)) : 0);
      if (y < 0) return;
    }
    // Already there to the pixel (a row under the text came or went): the text must not twitch.
    const view = scrollerRef.current;
    const top = view && !a.atStart ? firstPointBelow(slider, view.scrollTop) : null;
    const settled = !!top && top.paraId === a.paraId && top.offset === a.offset && top.length === a.length;
    if (!settled) go(y, { smooth: false, keep: true });
    else y = view!.scrollTop;
    const m = metrics();
    const page = scrollPageAt(Math.min(y, m.max), m);
    a.page = page;
    shownPage.current = page;
    // The words win over a page number counted at another size (reopening a book).
    seenPage.current = askedPage.current;
    if (page !== askedPage.current) onReflow(page);
  }, [on, sliderRef, scrollerRef, anchorRef, chapterId, resolve, go, metrics, onReflow]);

  // A new chapter starts at its top, whatever the last one was scrolled to.
  useLayoutEffect(() => {
    if (!enabled) return;
    heading.current = null;
    shownPage.current = 0;
    seenPage.current = 0;
    fresh.current = true;
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    landed.current = 0;
  }, [enabled, chapterId, scrollerRef]);

  useLayoutEffect(() => {
    relocate();
  }, [relocate, layoutKey, content, restored]);

  // A page number that didn't come from scrolling: go there.
  useEffect(() => {
    if (!on || currentPage === seenPage.current) return;
    const step = currentPage - seenPage.current;
    seenPage.current = currentPage;
    if (currentPage === shownPage.current) return;
    // A page key moves one screen on from the line at the top, wherever between pages that is.
    const from = heading.current?.y ?? scrollerRef.current?.scrollTop ?? 0;
    const y = Math.abs(step) === 1 && !fresh.current ? from + step * stride : currentPage * stride;
    go(y, { smooth: animated && !fresh.current });
  }, [on, currentPage, stride, animated, go, scrollerRef]);

  useEffect(() => {
    if (!on) return;
    if (!heading.current) settle(true);
    const t = setTimeout(() => { fresh.current = false; }, 300);
    return () => clearTimeout(t);
  }, [on, settle, layoutKey, content]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!on || !el) return;
    let frame = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const arrive = () => {
      const h = heading.current;
      if (!h) return;
      heading.current = null;
      if (!h.keep) report(false);
      settle(h.keep);
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (heading.current) {
          if (Math.abs(el.scrollTop - heading.current.y) < 2) arrive();
          return;
        }
        if (el.scrollTop === landed.current) return;
        landed.current = -1;
        byHandAt.current = performance.now();
        // Pages and paragraphs are counted once the text rests: saying so on the way would render
        // the whole reader on every frame, and the scroll would stutter.
        clearTimeout(rest);
        rest = setTimeout(() => {
          report(true, true);
          settle(false);
        }, REST_MS);
      });
    };
    const gate = new OverscrollGate();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      heading.current = null; // the reader takes over
      const { max } = metrics();
      const atEdge = e.deltaY > 0 ? max - el.scrollTop <= 2 : e.deltaY < 0 && el.scrollTop <= 0;
      if (gate.push(e.deltaY, atEdge, performance.now())) cb.current.onPastEdge?.(e.deltaY > 0 ? "next" : "prev");
    };
    const onPointer = () => { heading.current = null; };
    const onKey = (e: KeyboardEvent) => {
      if (covered || readerParked() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || shouldIgnoreShortcut(e)) return;
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step && arrowKeys) {
        e.preventDefault();
        heading.current = null;
        el.scrollBy({ top: step * 72, behavior: "instant" });
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        go(e.key === "Home" ? 0 : metrics().max, { smooth: animated });
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", arrive);
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", arrive);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [on, scrollerRef, metrics, report, settle, reportRange, go, animated, covered, arrowKeys]);

  const scrollToY = useCallback((y: number, smooth = true) => go(y, { smooth: smooth && animated }), [go, animated]);
  const handsOff = useCallback(() => performance.now() - byHandAt.current > HANDS_OFF_MS, []);
  return { relocate, scrollToY, handsOff };
}
