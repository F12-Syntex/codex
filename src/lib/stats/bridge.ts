import { rpc } from "@/lib/ai/rpc";
import type { ReadingLogEntry, StatsRange } from "@shared/stats/types";

/** Typed wrappers over the `stats:*` channels. */
export const statsApi = {
  log: (entries: ReadingLogEntry[]) => rpc("stats:log", entries),
  overview: () => rpc("stats:overview"),
  books: (range: StatsRange) => rpc("stats:books", range),
  year: (year: number) => rpc("stats:year", year),
  setGoal: (minutes: number) => rpc("stats:goal:set", minutes),
};
