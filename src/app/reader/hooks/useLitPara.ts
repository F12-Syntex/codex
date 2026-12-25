"use client";

/**
 * Which paragraph is lit ("Light up where you are"): the one being read aloud; scrolling, the one on
 * the reading line, a third of the way down; turning pages, the first of the page. A click or the up
 * and down arrows choose another. The mark is an attribute set straight on the DOM, so following the
 * eye never renders the chapter again.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { readerParked } from "@/lib/shell/reader-session";
import { shouldIgnoreShortcut } from "@/lib/shortcuts";

interface Options {
  enabled: boolean;
  /** Something stands over the text: the arrow keys aren't for it. */
  covered: boolean;
  scrolling: boolean;
  scrollerRef: RefObject<HTMLDivElement | null>;
  sliderRef: RefObject<HTMLDivElement | null>;
  /** Paragraph being read aloud (-1 = none). */
  spoken: number;
  /** Paragraphs on the page. */
  range: [number, number];
  /** Changes with the text and its layout. */
  layoutKey: string;
  content: unknown;
  /** Its index (-1 = none): reading aloud starts from here. */
  onLit: (index: number) => void;
}

const ATTR = "data-lit";

export function useLitPara({ enabled, covered, scrolling, scrollerRef, sliderRef, spoken, range, layoutKey, content, onLit }: Options): void {
  const chosen = useRef(-1);

  /** Moves the mark; returns the paragraph's index. */
  const mark = useCallback((el: HTMLElement | null): number => {
    const slider = sliderRef.current;
    if (!slider) return -1;
    const old = slider.querySelector(`[${ATTR}]`);
    if (old !== el) {
      old?.removeAttribute(ATTR);
      el?.setAttribute(ATTR, "");
    }
    return el ? Number(el.dataset.paraIdx) : -1;
  }, [sliderRef]);

  const light = useCallback((el: HTMLElement | null) => onLit(mark(el)), [mark, onLit]);

  const at = useCallback((index: number) => sliderRef.current?.querySelector<HTMLElement>(`[data-para-idx="${index}"]`) ?? null, [sliderRef]);

  /** The paragraph on the reading line. The line moves up at the start of the chapter and down at its
   *  end, so the first and the last paragraph get their turn. */
  const onLine = useCallback((): HTMLElement | null => {
    const view = scrollerRef.current;
    const slider = sliderRef.current;
    if (!view || !slider) return null;
    const h = view.clientHeight;
    const top = view.scrollTop;
    const left = view.scrollHeight - h - top;
    const y = top + Math.min(h * 0.32, top + 40) + Math.max(0, 1 - left / (h * 0.5)) * h * 0.4;
    // Runs on every frame of a scroll, so it looks at a handful of paragraphs, never the chapter.
    const list = slider.querySelectorAll<HTMLElement>("[data-para-idx]");
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].offsetTop > y) hi = mid;
      else lo = mid + 1;
    }
    for (let i = lo - 1; i >= 0; i--) if (list[i].textContent?.trim()) return list[i];
    for (let i = lo; i < list.length; i++) if (list[i].textContent?.trim()) return list[i];
    return null;
  }, [scrollerRef, sliderRef]);

  const [first] = range;
  const refresh = useCallback(() => {
    if (!enabled) { light(null); return; }
    if (spoken >= 0) { light(at(spoken)); return; }
    if (chosen.current >= 0) {
      const el = at(chosen.current);
      if (el) { light(el); return; }
    }
    light(scrolling ? onLine() : firstWithText(sliderRef.current, first));
  }, [enabled, spoken, scrolling, at, light, onLine, sliderRef, first]);

  // A new page or a new layout: the choice made on the old one is over.
  useLayoutEffect(() => { chosen.current = -1; }, [first, content]);
  useEffect(() => { refresh(); }, [refresh, layoutKey, content]);

  useEffect(() => {
    const view = scrollerRef.current;
    const slider = sliderRef.current;
    if (!enabled || !view || !slider) return;
    let frame = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    // The light follows every frame; the reader hears of it once the text rests, as that renders it.
    const onScroll = () => {
      chosen.current = -1;
      if (spoken >= 0) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { mark(onLine()); });
      clearTimeout(rest);
      rest = setTimeout(refresh, 140);
    };
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element).closest<HTMLElement>("[data-para-idx]");
      if (!el || spoken >= 0 || !(window.getSelection()?.isCollapsed ?? true)) return;
      chosen.current = Number(el.dataset.paraIdx);
      light(el);
    };
    const onKey = (e: KeyboardEvent) => {
      if (scrolling || covered || spoken >= 0 || readerParked() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || shouldIgnoreShortcut(e)) return;
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      const from = slider.querySelector<HTMLElement>(`[${ATTR}]`);
      let el = (step > 0 ? from?.nextElementSibling : from?.previousElementSibling) as HTMLElement | null | undefined;
      while (el && !el.textContent?.trim()) el = (step > 0 ? el.nextElementSibling : el.previousElementSibling) as HTMLElement | null;
      const index = Number(el?.dataset.paraIdx ?? -1);
      if (!el || index < range[0] || index > range[1]) return;
      e.preventDefault();
      chosen.current = index;
      light(el);
    };
    if (scrolling) view.addEventListener("scroll", onScroll, { passive: true });
    slider.addEventListener("click", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      view.removeEventListener("scroll", onScroll);
      slider.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled, covered, scrolling, spoken, range, refresh, light, mark, onLine, scrollerRef, sliderRef]);
}

function firstWithText(slider: HTMLElement | null, first: number): HTMLElement | null {
  let el = slider?.querySelector<HTMLElement>(`[data-para-idx="${first}"]`) ?? null;
  while (el && !el.textContent?.trim()) el = el.nextElementSibling as HTMLElement | null;
  return el;
}
