"use client";

/**
 * Lets a bar give things up one at a time, in order, until the rest fits. The names of what went are
 * written to `data-tight` on the bar, and CSS hides or shortens by name. Measured rather than set by
 * width, because what the bar holds changes with the mode, the panels and the work going on.
 */

import { useCallback, useEffect, useLayoutEffect, type RefObject } from "react";

export function useTightBar(ref: RefObject<HTMLElement | null>, order: readonly string[]): void {
  const fit = useCallback(() => {
    const row = ref.current;
    if (!row) return;
    let gone = 0;
    row.dataset.tight = "";
    while (row.scrollWidth > row.clientWidth && gone < order.length) row.dataset.tight = order.slice(0, ++gone).join(" ");
  }, [ref, order]);

  useLayoutEffect(fit);
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    row.querySelectorAll("[data-tight-part]").forEach((el) => ro.observe(el));
    // A status line comes and goes without the bar rendering again.
    const mo = new MutationObserver(fit);
    row.querySelectorAll("[data-tight-part]").forEach((el) => mo.observe(el, { childList: true, subtree: true, characterData: true }));
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [ref, fit]);
}
