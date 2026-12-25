"use client";

/** The word being read aloud, marked over the page: filled in, or underlined. On its own, so a new
 *  word never renders the chapter again. */

import { useEffect, useRef, type RefObject } from "react";
import { useRects } from "../hooks/useRects";
import type { Playhead } from "../lib/playhead";
import { wordRange } from "./listen/word-range";

export function SpokenWord({ playhead, sliderRef, paragraph, underline, origin, layoutKey, content, onLine }: {
  playhead: Playhead;
  sliderRef: RefObject<HTMLDivElement | null>;
  /** `data-para-idx` of the paragraph being read. */
  paragraph: number;
  underline: boolean;
  /** Screen position of the layer this is drawn in. */
  origin: (slider: HTMLElement) => { x: number; y: number };
  /** Both change when the text may have moved. */
  layoutKey: string;
  content: unknown;
  /** The voice reached another line, `y` down the layer. */
  onLine?: (y: number) => void;
}) {
  const [rects, setRects] = useRects();
  const lineY = useRef<number | undefined>(undefined);
  const follow = useRef(onLine);
  useEffect(() => { follow.current = onLine; });

  useEffect(() => {
    const place = () => {
      const slider = sliderRef.current;
      const para = playhead.word < 0 ? null : slider?.querySelector(`[data-para-idx="${paragraph}"]`);
      const range = para && wordRange(para.querySelector("[data-para-content]") ?? para, playhead.word);
      if (!slider || !para || !range) { setRects([]); return; }
      const o = origin(slider);
      const line = parseFloat(getComputedStyle(para).lineHeight);
      const next = Array.from(range.getClientRects(), (r) => {
        const height = line || r.height;
        return new DOMRect(r.x - o.x, r.y - o.y - (height - r.height) / 2, r.width, height);
      });
      setRects(next);
      if (next[0] && next[0].y !== lineY.current) {
        lineY.current = next[0].y;
        follow.current?.(next[0].y);
      }
    };
    place();
    return playhead.onWord(place);
  }, [playhead, sliderRef, paragraph, origin, layoutKey, content, setRects]);

  return rects.map((r, i) => (
    <div
      key={i}
      aria-hidden
      className={underline
        ? "pointer-events-none absolute z-1 h-0.5 rounded-full bg-brand"
        : "pointer-events-none absolute z-1 rounded-xs bg-brand/32"}
      style={{ left: r.x - 2, top: underline ? r.bottom - 2 : r.y, width: r.width + 4, height: underline ? undefined : r.height }}
    />
  ));
}
