"use client";

/** Which books are picked. Ctrl-click toggles one, Shift-click takes everything in between. */

import * as React from "react";
import type { MockItem } from "@/lib/mock-data";
import { shouldIgnoreShortcut } from "@/lib/shortcuts";
import { readerShown } from "@/lib/shell/reader-session";

export interface Selection {
  ids: ReadonlySet<number>;
  /** The picked books that are in view. */
  picked: readonly MockItem[];
  /** Clicks pick books instead of opening them. */
  active: boolean;
  toggle: (id: number, range: boolean) => void;
  selectAll: () => void;
  start: () => void;
  clear: () => void;
}

const NONE: ReadonlySet<number> = new Set();

export function useSelection(items: readonly MockItem[]): Selection {
  const [ids, setIds] = React.useState<ReadonlySet<number>>(NONE);
  const [picking, setPicking] = React.useState(false);
  const last = React.useRef<number | null>(null);

  const clear = React.useCallback(() => {
    setIds(NONE);
    setPicking(false);
    last.current = null;
  }, []);
  const start = React.useCallback(() => setPicking(true), []);
  const selectAll = React.useCallback(() => setIds(new Set(items.map((i) => i.id))), [items]);
  const toggle = React.useCallback((id: number, range: boolean) => {
    const from = range && last.current !== null ? items.findIndex((i) => i.id === last.current) : -1;
    const to = items.findIndex((i) => i.id === id);
    last.current = id;
    if (from !== -1 && to !== -1) {
      const between = items.slice(Math.min(from, to), Math.max(from, to) + 1).map((i) => i.id);
      setIds((prev) => new Set([...prev, ...between]));
      return;
    }
    setIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, [items]);

  const picked = React.useMemo(() => items.filter((i) => ids.has(i.id)), [items, ids]);
  const active = picking || ids.size > 0;
  React.useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || shouldIgnoreShortcut(e) || readerShown()) return;
      e.preventDefault();
      clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, clear]);

  return React.useMemo(() => ({ ids, picked, active, toggle, selectAll, start, clear }), [ids, picked, active, toggle, selectAll, start, clear]);
}
