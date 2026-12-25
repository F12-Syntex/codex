/** Chapter heat RPC handlers (`book:heat:*`). No top-level `electron` import. */

import { SqlPrefsStore } from "../ai/artifacts";
import { peekAIRuntime } from "../ai/runtime";
import { readFrontier } from "../assistant/reading-scope";
import { getBookContentReader } from "../book/content-cache";
import { runMigrations } from "../db/migrate";
import type { AreaContext } from "../ipc/context";
import { getFrontier } from "../knowledge/frontier";
import { getKnowledgeService, setPositionListener } from "../knowledge/ipc";
import { heatMigrations } from "./schema";
import { HeatService } from "./service";
import { HeatStore } from "./store";
import { createHeatTask } from "./task";

export function registerHeat(ctx: AreaContext): void {
  const report = runMigrations(ctx.db, [{ area: "heat", migrations: heatMigrations }]);
  if (report.errors.length) console.error("[heat] migrations failed", report.errors);
  const ai = peekAIRuntime();
  if (!ai) return;

  const store = new HeatStore(ctx.db);
  const bookTitle = (filePath: string): string => {
    try {
      return ctx.db.get<{ title: string }>("SELECT title FROM items WHERE filePath = ?", [filePath])?.title ?? "";
    } catch {
      return ""; // no items table (tests)
    }
  };
  // Not the service's frontier: under "position" that one follows someone reading again.
  const readTo = (filePath: string) => getFrontier(ctx.db, filePath).chapterIndex;
  if (!ai.registry.has("chapter.heat")) ai.registry.register(createHeatTask({ store, bookTitle, readTo }));
  const prefs = new SqlPrefsStore(ctx.db, () => ai.settings.get().defaults);
  const heat = new HeatService({
    store,
    scheduler: ai.scheduler,
    getBook: (filePath) => getBookContentReader().getBook(filePath),
    readTo,
    shownTo: (filePath) => readFrontier(getKnowledgeService(), filePath).chapterIndex,
    prefs: (filePath) => prefs.get(filePath),
    ready: () => { const { state } = ai.health(); return state !== "no_key" && state !== "auth_failed"; },
    async pricing() {
      if (ai.provider !== "fake") await ai.models.list();
      return ai.models.pricing(ai.settings.get().models.analysis);
    },
    changed: (filePath) => ai.events.emit({ type: "heat", filePath }),
  });

  setPositionListener((filePath, chapterIndex, finished) => {
    heat.moved(filePath);
    if (!finished) return;
    heat.finished(filePath, chapterIndex).catch((err) => console.warn("[heat] scoring failed", err));
  });

  const file = (v: unknown): string => {
    if (typeof v !== "string" || !v) throw new Error("heat: filePath required");
    return v;
  };
  const index = (v: unknown): number => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new Error("heat: bad chapter");
    return v;
  };
  ctx.handle("book:heat:get", (_m, fp) => heat.get(file(fp)));
  ctx.handle("book:heat:set", (_m, fp, i, score) => heat.set(file(fp), index(i), score));
  ctx.handle("book:heat:score", (_m, fp, i) => heat.score(file(fp), index(i)));
  ctx.handle("book:heat:plan", (_m, fp) => heat.plan(file(fp)));
  ctx.handle("book:heat:catchUp", (_m, fp, count) => heat.catchUp(file(fp), index(count)));
  ctx.handle("book:heat:stop", (_m, fp) => heat.stop(file(fp)));
}
