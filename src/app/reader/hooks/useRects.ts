"use client";

import { useCallback, useState } from "react";

/**
 * Overlay rects that keep their identity while the geometry is unchanged. The highlight effects run
 * on every spoken word, and a fresh array each time would re-render the page for nothing.
 */
export function useRects(): [DOMRect[], (next: DOMRect[]) => void] {
  const [rects, setRects] = useState<DOMRect[]>([]);
  const set = useCallback((next: DOMRect[]) => {
    setRects((prev) => (sameRects(prev, next) ? prev : next));
  }, []);
  return [rects, set];
}

function sameRects(a: DOMRect[], b: DOMRect[]): boolean {
  return a.length === b.length
    && a.every((r, i) => r.x === b[i].x && r.y === b[i].y && r.width === b[i].width && r.height === b[i].height);
}
