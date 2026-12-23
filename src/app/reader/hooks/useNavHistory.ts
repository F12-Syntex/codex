"use client";

/** Back/forward through the places jumped from (contents, bookmarks, search, links, Go to). */

import { useCallback, useMemo, useRef, useState } from "react";
import { EMPTY_HISTORY, goBack, goForward, recordJump, type NavHistory, type Place } from "@shared/find/navigation";

export function useNavHistory() {
  const [history, setHistory] = useState<NavHistory>(EMPTY_HISTORY);
  /** Set by the reader on every render: where the page is now (null while a chapter loads). */
  const hereRef = useRef<Place | null>(null);
  /** The last jump's group; jumps of one group (stepping through search results) are one entry. */
  const groupRef = useRef<string | null>(null);

  const record = useCallback((group?: string) => {
    const here = hereRef.current;
    if (!here || (group && groupRef.current === group)) return;
    groupRef.current = group ?? null;
    setHistory((h) => recordJump(h, here));
  }, []);

  const move = useCallback((dir: "back" | "forward"): Place | null => {
    const here = hereRef.current;
    const step = here && (dir === "back" ? goBack : goForward)(history, here);
    if (!step) return null;
    groupRef.current = null;
    setHistory(step.history);
    return step.to;
  }, [history]);

  /** The next jump of any group starts a new entry. */
  const endGroup = useCallback(() => { groupRef.current = null; }, []);

  const canGoBack = history.back.length > 0;
  return useMemo(() => ({ record, move, endGroup, hereRef, canGoBack }), [record, move, endGroup, canGoBack]);
}

export type NavHistoryApi = ReturnType<typeof useNavHistory>;
