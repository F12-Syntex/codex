"use client";

import { useEffect, type RefObject } from "react";
import { useReaderSession } from "@/lib/shell/reader-session";

/**
 * Closes a small card that hangs from a word: Escape, a click elsewhere, or the book stepping behind
 * the library. Escape is caught first and marked as used, so it closes nothing else.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const session = useReaderSession();
  const parked = !!session && !session.shown;
  useEffect(() => {
    if (parked) onClose();
  }, [parked, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [ref, onClose]);
}
