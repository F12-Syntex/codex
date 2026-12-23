"use client";

/**
 * LazyCell mounts a library item only while it is near the viewport, so a shelf of thousands of
 * books costs about as much as a shelf of a hundred. Far-away cells hold only a
 * `placeholder` of the same height, so the scrollbar and the grid don't move.
 */

import { useEffect, useRef, useState } from "react";

/** These always stay mounted: the first screen appears at once and can animate in. */
const EAGER = 48;
/** How far outside the scroll area items are mounted. */
const MARGIN = "1200px 0px";

/** One observer for every cell; it lives as long as the window. */
let observer: IntersectionObserver | null = null;
const listeners = new WeakMap<Element, (near: boolean) => void>();

function observe(el: Element, onChange: (near: boolean) => void): () => void {
  // `scrollMargin` applies to nested scrollers (`rootMargin` only to the window); TS lacks it.
  const io = (observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) listeners.get(e.target)?.(e.isIntersecting);
    },
    { scrollMargin: MARGIN } as IntersectionObserverInit,
  ));
  listeners.set(el, onChange);
  io.observe(el);
  return () => {
    io.unobserve(el);
    listeners.delete(el);
  };
}

interface LazyCellProps {
  index: number;
  /** Stand-in with exactly the height of a mounted item. */
  placeholder: React.ReactNode;
  /** Called only while mounted. */
  children: () => React.ReactNode;
}

export function LazyCell({ index, placeholder, children }: LazyCellProps) {
  const eager = index < EAGER;
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (eager || !el) return;
    return observe(el, setNear);
  }, [eager]);

  if (eager) return children();
  return <div ref={ref}>{near ? children() : placeholder}</div>;
}
