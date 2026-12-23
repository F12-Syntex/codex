/**
 * `node:sqlite` adapter for `SqlDb` — TESTS ONLY. Unlike sql.js it has FTS5, so the production
 * search path can run under plain `node --test`. Null on Node versions without the module.
 */

import { makeManualTransaction, type SqlDb, type SqlParams, type SqlValue } from "./sql";

interface Statement {
  run(...p: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...p: SqlValue[]): unknown;
  all(...p: SqlValue[]): unknown[];
}
interface DatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

export function openNodeSqliteDb(file = ":memory:"): SqlDb | null {
  let Ctor: new (file: string) => DatabaseSync;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Ctor = (require("node:sqlite") as { DatabaseSync: typeof Ctor }).DatabaseSync;
  } catch {
    return null;
  }
  const raw = new Ctor(file);
  const args = (p?: SqlParams) => {
    if (p !== undefined && !Array.isArray(p)) throw new Error("nodesqlite: positional parameters only");
    return [...((p as readonly SqlValue[] | undefined) ?? [])];
  };
  const exec = (sql: string) => raw.exec(sql);
  exec("PRAGMA foreign_keys = ON");
  return {
    driver: "better-sqlite3",
    exec,
    run(sql, params) {
      const r = raw.prepare(sql).run(...args(params));
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
    },
    get: <T>(sql: string, params?: SqlParams) => raw.prepare(sql).get(...args(params)) as T | undefined,
    all: <T>(sql: string, params?: SqlParams) => raw.prepare(sql).all(...args(params)) as T[],
    transaction: makeManualTransaction(exec),
    close: () => raw.close(),
  };
}
