"use client";

import { useEffect, useRef } from "react";
import { matchesShortcut, parseKeys, shouldIgnoreShortcut, SHORTCUT_REGISTRY } from "@/lib/shortcuts";

/** Runs the book window's registered shortcuts (`scope: "reader"`) by id. */
export function useReaderShortcuts(actions: Record<string, () => void>) {
  const ref = useRef(actions);
  useEffect(() => { ref.current = actions; });
  useEffect(() => {
    const list = SHORTCUT_REGISTRY.filter((s) => s.scope === "reader").map((s) => ({ id: s.id, keys: parseKeys(s.keys) }));
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.metaKey || shouldIgnoreShortcut(e)) return;
      const hit = list.find((s) => ref.current[s.id] && matchesShortcut(e, s.keys));
      if (!hit) return;
      e.preventDefault();
      ref.current[hit.id]();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}
