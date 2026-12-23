/** Reading stats RPC handlers (`stats:*`). No top-level `electron` import. */

import { runMigrations } from "../db/migrate";
import type { AreaContext } from "../ipc/context";
import type { StatsRange } from "../shared/stats/types";
import { statsMigrations } from "./schema";
import { StatsStore } from "./store";

const RANGES: readonly StatsRange[] = ["week", "month", "year", "all"];

export function registerStats(ctx: AreaContext): StatsStore {
  const report = runMigrations(ctx.db, [{ area: "stats", migrations: statsMigrations }]);
  if (report.errors.length) console.error("[stats] migrations failed", report.errors);

  const store = new StatsStore(ctx.db);
  ctx.handle("stats:log", (_m, entries) => store.log(Array.isArray(entries) ? entries : []));
  ctx.handle("stats:overview", () => store.overview());
  ctx.handle("stats:books", (_m, range) => {
    if (!RANGES.includes(range)) throw new Error("stats: unknown range");
    return store.books(range);
  });
  ctx.handle("stats:year", (_m, year) => {
    if (!Number.isInteger(year) || year < 1970 || year > 9999) throw new Error("stats: bad year");
    return store.year(year);
  });
  ctx.handle("stats:goal:set", (_m, minutes) => store.setGoal(minutes));
  return store;
}
