"use client";

/** Data hooks for the Stats page. They re-read after a visit to the reader, on focus and
 *  once a minute while the page is visible. */

import * as React from "react";
import type { BookTotal, StatsOverview, StatsRange, YearReview } from "@shared/stats/types";
import { onReturn } from "@/lib/shell/reader-session";
import { statsApi } from "./bridge";

const REFRESH_MS = 60_000;

export interface StatsQuery<T> {
  data: T | null;
  error: boolean;
}

/** `load` must be stable. While a new query loads, the previous data stays on screen. */
function useStatsQuery<T>(load: () => Promise<T>) {
  const [state, setState] = React.useState<StatsQuery<T>>({ data: null, error: false });
  React.useEffect(() => {
    let live = true;
    const run = () => {
      load().then(
        (data) => { if (live) setState({ data, error: false }); },
        () => { if (live) setState((s) => ({ ...s, error: true })); },
      );
    };
    run();
    const id = setInterval(() => { if (document.visibilityState === "visible") run(); }, REFRESH_MS);
    const off = onReturn(run);
    return () => {
      live = false;
      clearInterval(id);
      off();
    };
  }, [load]);
  return [state, setState] as const;
}

export function useStatsOverview(): StatsQuery<StatsOverview> & { setGoal: (minutes: number) => void } {
  const [state, setState] = useStatsQuery(statsApi.overview);
  const setGoal = React.useCallback((goalMinutes: number) => {
    setState((s) => (s.data ? { ...s, data: { ...s.data, goalMinutes } } : s));
    statsApi.setGoal(goalMinutes).catch(() => {});
  }, [setState]);
  return { ...state, setGoal };
}

export function useBookTotals(range: StatsRange): StatsQuery<BookTotal[]> {
  return useStatsQuery(React.useCallback(() => statsApi.books(range), [range]))[0];
}

export function useYearReview(year: number): StatsQuery<YearReview> {
  return useStatsQuery(React.useCallback(() => statsApi.year(year), [year]))[0];
}
