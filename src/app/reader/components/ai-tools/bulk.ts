import type { BulkStatus, ChapterKind } from "@shared/ai/types";
import { bulkKinds, bulkProgress } from "@/lib/ai/chapters";
import { KIND_ORDER } from "./kind-meta";

export const orderedKinds = (s: BulkStatus): ChapterKind[] => KIND_ORDER.filter((k) => bulkKinds(s).includes(k));

export const bulkFailed = (s: BulkStatus) => Object.values(s.perKind).reduce((n, k) => n + k.failed, 0);

/** Chapters behind it and in all. Tools run side by side, so with several this is their average. */
export function bulkChapters(s: BulkStatus): { done: number; total: number } {
  const total = Math.max(0, ...Object.values(s.perKind).map((k) => k.total));
  return { done: Math.floor(bulkProgress(s) * total), total };
}

export function bulkHeadline(s: BulkStatus): string {
  const { done, total } = bulkChapters(s);
  const failed = bulkFailed(s);
  switch (s.state) {
    case "running": return `Working, ${done} of ${total} chapters`;
    case "done": return failed ? `Finished, ${failed} ${failed === 1 ? "step" : "steps"} didn’t work` : `${total} ${total === 1 ? "chapter" : "chapters"} done`;
    case "cancelled": return "Stopped";
    case "error": return "Stopped by a problem";
  }
}
