"use client";

/** What came in since Codex was opened, for the Import tab of Organise. Not saved. */

import { useSyncExternalStore } from "react";
import type { ImportResult } from "@shared/library/files";

type ImportStep =
  | { kind: "busy"; done: number; total: number }
  | { kind: "done"; result: ImportResult; text: string; ok: boolean }
  | { kind: "failed"; text: string };

export interface ImportLog {
  busy: { done: number; total: number } | null;
  /** Files added, newest first. */
  added: string[];
  /** What went wrong, newest first. */
  problems: { id: number; text: string }[];
}

const EMPTY: ImportLog = { busy: null, added: [], problems: [] };
const MAX = 50;
let log = EMPTY;
let counter = 0;
const listeners = new Set<() => void>();
const put = (next: ImportLog) => {
  log = next;
  listeners.forEach((l) => l());
};

export function reportImport(step: ImportStep): void {
  if (step.kind === "busy") {
    put({ ...log, busy: { done: step.done, total: step.total } });
    return;
  }
  const paths = step.kind === "done" ? step.result.paths : [];
  const wrong = step.kind === "failed" || step.result.failed + step.result.unsupported + (step.result.comicsSkipped ?? 0) > 0;
  put({
    busy: null,
    added: [...new Set([...paths, ...log.added])].slice(0, MAX),
    problems: wrong ? [{ id: ++counter, text: step.text }, ...log.problems].slice(0, MAX) : log.problems,
  });
}

export const dismissProblem = (id: number) => put({ ...log, problems: log.problems.filter((p) => p.id !== id) });

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useImportLog = (): ImportLog => useSyncExternalStore(subscribe, () => log, () => EMPTY);
