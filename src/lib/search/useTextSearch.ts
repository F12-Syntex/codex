"use client";

import { useEffect, useState } from "react";
import type { TextIndexStatus, TextSearchResult } from "@shared/search/types";
import { hasRpc } from "@/lib/ai/rpc";
import { textSearch } from "./bridge";

const DEBOUNCE_MS = 140;
const POLL_MS = 1500;

/** What a set of results answers; `key` identifies it while newer ones load. */
export interface TextSearchState {
  key: string;
  query: string;
  includeUnread: boolean;
  result: TextSearchResult | null;
  error: string | null;
}

const IDLE: TextSearchState = { key: "", query: "", includeUnread: false, result: null, error: null };

/**
 * Search as you type. The previous results stay (with `stale`) until the new ones arrive, so the
 * list doesn't flash. `revision` re-runs the search, e.g. when more books have been indexed.
 */
export function useTextSearch(query: string, includeUnread: boolean, revision: number): TextSearchState & { stale: boolean } {
  const [state, setState] = useState<TextSearchState>(IDLE);
  const active = query.trim().length >= 2;
  const key = active ? `${includeUnread ? 1 : 0}:${query}` : "";

  useEffect(() => {
    if (!active || !hasRpc()) return;
    let live = true;
    const t = setTimeout(() => {
      textSearch.search({ query, includeUnread }).then(
        (result) => {
          if (live && result) setState({ key, query, includeUnread, result, error: null });
        },
        (err: unknown) => {
          if (live) setState({ key, query, includeUnread, result: null, error: err instanceof Error ? err.message : String(err) });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [active, key, query, includeUnread, revision]);

  if (!active) return { ...IDLE, stale: false };
  return { ...state, stale: state.key !== key };
}

/** Index progress; polls while books are being indexed. */
export function useTextIndexStatus(): TextIndexStatus | null {
  const [status, setStatus] = useState<TextIndexStatus | null>(null);
  useEffect(() => {
    if (!hasRpc()) return;
    let live = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const poll = () => {
      textSearch.status().then(
        (s) => {
          if (!live) return;
          setStatus(s);
          t = setTimeout(poll, s.running || s.indexed + s.skipped < s.total ? POLL_MS : POLL_MS * 10);
        },
        () => { /* unavailable: no progress line */ },
      );
    };
    poll();
    return () => {
      live = false;
      if (t) clearTimeout(t);
    };
  }, []);
  return status;
}
