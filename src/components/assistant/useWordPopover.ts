"use client";

import * as React from "react";

const WIDTH = 320;
/** Between the card and its word. */
const GAP = 8;
/** Between the card and the edges of the window, its title bar and the player. */
const EDGE = 12;
/** A card is rarely taller than this: with as much room under the word, that is where it opens. */
const ROOMY = 440;
const MAX_HEIGHT = 512;
/** With less room than this on both sides, the card may cover its word. */
const CRAMPED = 240;

interface Anchor { top: number; left: number; bottom: number; right: number }

/**
 * Where a card that hangs from a word goes: under it, or above it when there is more room there,
 * always between the title bar and the player. The side depends on the room and not on what the card
 * holds, so it stays put while its text loads.
 */
function placeAt(anchor: Anchor): React.CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const edgeOf = (selector: string, side: "top" | "bottom") => {
    const r = document.querySelector(selector)?.getBoundingClientRect();
    return r && r.height > 0 ? r[side] : null;
  };
  const top = (edgeOf("[data-window-bar]", "bottom") ?? 0) + EDGE;
  const bottom = (edgeOf("[data-player-bar]", "top") ?? vh) - EDGE;
  const width = Math.min(WIDTH, vw - 2 * EDGE);
  const left = Math.min(Math.max(EDGE, (anchor.left + anchor.right - width) / 2), vw - width - EDGE);

  const under = Math.max(anchor.bottom + GAP, top);
  const over = Math.min(anchor.top - GAP, bottom);
  const roomUnder = bottom - under;
  const roomOver = over - top;
  if (Math.max(roomUnder, roomOver) < CRAMPED) return { left, width, bottom: vh - bottom, maxHeight: bottom - top };
  return roomUnder >= ROOMY || roomUnder >= roomOver
    ? { left, width, top: under, maxHeight: Math.min(MAX_HEIGHT, roomUnder) }
    : { left, width, bottom: vh - over, maxHeight: Math.min(MAX_HEIGHT, roomOver) };
}

/** The style of a `fixed` card beside a word, kept inside the window as that changes size. */
export function useWordPopover({ top, left, bottom, right }: Anchor): React.CSSProperties {
  const [style, setStyle] = React.useState<React.CSSProperties>({ width: WIDTH, visibility: "hidden" });
  React.useLayoutEffect(() => {
    const place = () => setStyle(placeAt({ top, left, bottom, right }));
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [top, left, bottom, right]);
  return style;
}
