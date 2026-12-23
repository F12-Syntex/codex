/**
 * `library:text:*` handlers (search inside books). Registered by `electron/ipc/registry.ts` after
 * the knowledge area, whose reading frontier limits every result.
 *
 * No top-level `electron` import.
 */

import { revealInReader } from "../book/windows";
import type { AreaContext } from "../ipc/context";
import { getKnowledgeService } from "../knowledge/ipc";
import { getFrontier, getReadingState } from "../knowledge/frontier";
import type { TextSearchRequest } from "../shared/search/types";
import { SearchService } from "./service";
import { createWorkerEngine, type SearchEngine } from "./worker-client";

/** Let the window appear and settle before the first pass. */
const START_DELAY_MS = 10_000;
const CHECK_EVERY_MS = 60_000;

function dbFile(ctx: AreaContext): string {
  const main = ctx.db.all<{ name: string; file: string }>("PRAGMA database_list").find((d) => d.name === "main");
  return main?.file ?? "";
}

function request(v: unknown): TextSearchRequest & { partial?: boolean } {
  const r = (v ?? {}) as Partial<TextSearchRequest> & { partial?: unknown };
  return { query: typeof r.query === "string" ? r.query : "", includeUnread: r.includeUnread === true, partial: r.partial === true };
}

function filePathArg(v: unknown): string {
  if (typeof v !== "string" || !v) throw new Error("library:text: filePath required");
  return v;
}

/** `opts` is for tests: an in-process engine and no timers. */
export function registerSearch(ctx: AreaContext, opts: { engine?: SearchEngine; background?: boolean } = {}): SearchService {
  const svc = new SearchService({
    db: ctx.db,
    engine: opts.engine ?? createWorkerEngine(dbFile(ctx)),
    frontierOf: (fp) => getKnowledgeService()?.getFrontier(fp) ?? getFrontier(ctx.db, fp),
  });

  ctx.handle("library:text:search", (_m, req) => svc.search(request(req)));
  ctx.handle("library:text:book", (_m, filePath, req) => svc.searchInBook(filePathArg(filePath), request(req)));
  ctx.handle("library:text:status", () => {
    svc.syncIfChanged();
    return svc.status();
  });
  ctx.handle("library:text:open", (_m, filePath, ref) => {
    const fp = filePathArg(filePath);
    if (typeof ref?.chapterId !== "string" || typeof ref?.paraId !== "string") throw new Error("library:text:open: ref.chapterId and ref.paraId required");
    // A book without reading state gets one from the saved page the first time it is asked for. The
    // reader is about to save the result's page there, so settle "nothing read yet" before it does.
    if (!getReadingState(ctx.db, fp)) {
      ctx.db.run("INSERT OR IGNORE INTO reading_state (file_path, chapter_index, frontier_chapter) VALUES (?, 0, -1)", [fp]);
    }
    revealInReader(fp, { filePath: fp, chapterId: ref.chapterId, paraId: ref.paraId });
  });

  if (opts.background !== false) {
    const start = setTimeout(() => {
      void svc.sync().catch((err) => console.warn("[search] indexing failed", err));
    }, START_DELAY_MS);
    const check = setInterval(() => svc.syncIfChanged(), CHECK_EVERY_MS);
    start.unref?.();
    check.unref?.();
  }
  return svc;
}
