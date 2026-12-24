"use client";

/**
 * The book's own keys, while it is on screen: arrows and Page keys move, Space reads aloud (or moves
 * on, where the text scrolls), Escape closes the topmost thing and never the book, Ctrl+W leaves it.
 * Things that open over the page consume their keys first, so only unclaimed ones arrive here.
 */

import { useEffect, useRef } from "react";
import { readerParked } from "@/lib/shell/reader-session";
import { modalOpen } from "@/lib/shortcuts";
import { spacePresses } from "../lib/space-key";

interface ReaderKeys {
  next: () => void;
  prev: () => void;
  /** `back`: with Shift. */
  space: (back: boolean) => void;
  escape: () => void;
  leave: () => void;
  bookmark: () => void;
  fullscreen: () => void;
  /** Null where there is nothing to help with or focus on (pictures). */
  help: (() => void) | null;
  focusMode: () => void;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

export function useReaderKeys(actions: ReaderKeys): void {
  const ref = useRef(actions);
  useEffect(() => { ref.current = actions; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readerParked() || e.defaultPrevented) return;
      const a = ref.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (mod && !e.shiftKey && !e.altKey && key === "w") {
        e.preventDefault();
        a.leave();
        return;
      }
      if (key === "Escape") {
        if (typing(e.target)) (e.target as HTMLElement).blur();
        else a.escape();
        return;
      }
      if (typing(e.target) || modalOpen() || e.altKey) return;
      const act = mod
        ? (key === "b" && !e.shiftKey && !e.repeat ? a.bookmark : null)
        : key === "ArrowRight" || key === "PageDown" ? a.next
        : key === "ArrowLeft" || key === "PageUp" ? a.prev
        : key === " " && !spacePresses(e.target) ? () => a.space(e.shiftKey)
        : e.repeat || e.shiftKey ? null
        : key === "s" ? a.help
        : key === "f" ? a.focusMode
        : key === "F11" ? a.fullscreen
        : null;
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
