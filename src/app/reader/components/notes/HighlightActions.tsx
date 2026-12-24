"use client";

/** The five highlight colours in the selection bar: one click highlights, H uses the last colour. */

import { useEffect } from "react";
import { readerParked } from "@/lib/shell/reader-session";
import type { HighlightColor } from "@shared/notes/types";
import { ColorSwatches, useLastHighlightColor } from "@/components/notes/colors";

export function HighlightActions({ onHighlight }: { onHighlight: (c: HighlightColor) => void }) {
  const [last, setLast] = useLastHighlightColor();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readerParked() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== "h") return;
      const el = e.target as HTMLElement | null;
      if (el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable) return;
      e.preventDefault();
      onHighlight(last);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, onHighlight]);

  return (
    <>
      <ColorSwatches selected={last} label={(name) => `Highlight in ${name.toLowerCase()}`} hint="H" onPick={(c) => { setLast(c); onHighlight(c); }} className="pl-0.5" />
      <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-separator-strong" />
    </>
  );
}
