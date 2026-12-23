"use client";

/**
 * usePageAnchor — keeps the reader on the same words when the page layout changes (font size,
 * spacing, window size, a new variant of the chapter) and when a book is reopened.
 *
 * The anchor is the first visible character of the page the reader turned to. A page turn takes a
 * new anchor; a layout change never does, it only looks up which page the anchor is on now. So
 * making the text larger and then smaller again lands on the page you started from.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { scaleOffset } from "@shared/pipeline/source-selection";
import { firstPointFrom, pageOf, paraLength, type TextPoint } from "../lib/page-geometry";

export interface PageAnchor {
  chapterId: string;
  paraId: string;
  offset: number;
  /** Length of the paragraph `offset` was taken in: a reading mode makes it longer or shorter. */
  length?: number;
  /** Page it was last seen on. */
  page: number;
  /** Taken on the first page, so it stands for the start of the chapter. A layout change never sets this. */
  atStart: boolean;
}

/** What the page shows, reported after every page turn and layout change. */
export interface PageInfo {
  chapterId: string;
  page: number;
  /** First visible character; null when the page has no paragraph of the book. */
  start: TextPoint | null;
  /** First character after the page; null at the end of the chapter. */
  end: TextPoint | null;
  /** "reflow": the layout changed, the reader didn't turn the page. */
  cause: "turn" | "reflow";
}

export interface PositionControl {
  anchorRef: RefObject<PageAnchor | null>;
  /** The saved position was looked up; turning true looks its page up in the layout on screen. */
  restored: boolean;
  /** Paragraph index showing `paraId` (merged/dropped paragraphs → their stand-in), or -1. */
  resolve: (paraId: string) => number;
  onReflow: (page: number) => void;
  onPageInfo: (info: PageInfo) => void;
}

interface UsePageAnchorOptions {
  control: PositionControl;
  sliderRef: RefObject<HTMLDivElement | null>;
  chapterId: string | null;
  currentPage: number;
  /** Distance between pages; 0 until the page is measured. */
  stride: number;
  /** Changes whenever the text may have been laid out differently. */
  layoutKey: string;
  /** Same, for content (compared by identity). */
  content: unknown;
}

export function usePageAnchor({ control, sliderRef, chapterId, currentPage, stride, layoutKey, content }: UsePageAnchorOptions): { relocate: () => void } {
  const { anchorRef, restored, resolve, onReflow, onPageInfo } = control;
  /** A page change this hook asked for, until it is on screen. */
  const pending = useRef<{ from: number; to: number } | null>(null);
  const pageRef = useRef(currentPage);
  useLayoutEffect(() => {
    pageRef.current = currentPage;
  }, [currentPage]);

  const relocate = useCallback(() => {
    const slider = sliderRef.current;
    const a = anchorRef.current;
    if (!slider || stride <= 0 || !a || a.chapterId !== chapterId) return;
    let page = 0;
    // The first page is the start of the chapter, whatever its title takes up.
    if (!a.atStart) {
      const index = resolve(a.paraId);
      const el = index >= 0 ? slider.querySelector<HTMLElement>(`[data-para-idx="${index}"]`) : null;
      if (!el) {
        // Unknown paragraph (the file changed): stay on the page number.
        if (index < 0) anchorRef.current = null;
        return;
      }
      page = pageOf(slider, index, el.dataset.paraId === a.paraId ? scaleOffset(a.offset, a.length, paraLength(el)) : 0, stride);
    }
    a.page = page;
    if (page === pageRef.current) return;
    pending.current = { from: pageRef.current, to: page };
    // Not a page turn: don't slide.
    const { transition } = slider.style;
    slider.style.transition = "none";
    requestAnimationFrame(() => requestAnimationFrame(() => { slider.style.transition = transition; }));
    onReflow(page);
  }, [anchorRef, chapterId, onReflow, resolve, sliderRef, stride]);

  useLayoutEffect(() => {
    relocate();
  }, [relocate, layoutKey, content, restored]);

  useEffect(() => {
    const slider = sliderRef.current;
    if (!slider || stride <= 0 || !chapterId) return;
    const p = pending.current;
    if (p && p.to !== currentPage && p.from === currentPage) return; // on its way
    pending.current = null;
    const a = anchorRef.current;
    const kept = !!a && a.chapterId === chapterId && a.page === currentPage;
    const found = firstPointFrom(slider, currentPage, stride);
    const start = found && pageOf(slider, found.index, found.offset, stride) === currentPage ? found : null;
    if (!kept) {
      anchorRef.current = start ? { chapterId, paraId: start.paraId, offset: start.offset, length: start.length, page: currentPage, atStart: currentPage === 0 } : null;
    }
    onPageInfo({
      chapterId,
      page: currentPage,
      start,
      end: firstPointFrom(slider, currentPage + 1, stride),
      cause: kept ? "reflow" : "turn",
    });
  }, [anchorRef, chapterId, content, currentPage, layoutKey, onPageInfo, sliderRef, stride]);

  return { relocate };
}
