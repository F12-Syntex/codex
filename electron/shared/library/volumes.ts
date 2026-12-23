/**
 * Volume numbers for a bulk series edit.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { guessSeries } from "./series";

/** `order`: count up from `start`; `titles`: read "Vol. 3" etc. from the title; `keep`: leave as is. */
export type NumberingMode = "order" | "titles" | "keep";

export function planVolumes(
  items: readonly { id: number; title: string; filePath: string }[],
  mode: NumberingMode,
  start: number,
  current: (filePath: string) => number | null,
): Record<number, number | null> {
  const out: Record<number, number | null> = {};
  items.forEach((it, i) => {
    out[it.id] = mode === "order" ? start + i : mode === "titles" ? guessSeries(it)?.number ?? current(it.filePath) : current(it.filePath);
  });
  return out;
}
