"use client";

/** Turning pages with the wheel or trackpad, where nothing under the pointer scrolls by itself. */

import { useEffect, useRef, type RefObject } from "react";

const THRESHOLD = 80;
const REST_MS = 200;

export function useWheelPages(area: RefObject<HTMLElement | null>, onNext: () => void, onPrev: () => void): void {
  const turn = useRef({ onNext, onPrev });
  useEffect(() => { turn.current = { onNext, onPrev }; });
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    let sum = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      for (let n = e.target as HTMLElement | null; n && n !== el; n = n.parentElement) {
        const { overflowY } = getComputedStyle(n);
        if ((overflowY === "auto" || overflowY === "scroll") && n.scrollHeight > n.clientHeight) return;
      }
      e.preventDefault();
      sum += e.deltaY;
      if (Math.abs(sum) > THRESHOLD) {
        if (sum > 0) turn.current.onNext();
        else turn.current.onPrev();
        sum = 0;
      }
      clearTimeout(rest);
      rest = setTimeout(() => { sum = 0; }, REST_MS);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(rest);
      el.removeEventListener("wheel", onWheel);
    };
  }, [area]);
}
