import type { BookAIPrefs, ChapterKind, KindState } from "@shared/ai/types";

/** What each AI tool is called and does. One name per tool, everywhere in the reader. */
export const KIND_ORDER: readonly ChapterKind[] = ["knowledge", "format", "rewrite", "title", "comments"];

export const KIND_META: Record<ChapterKind, { label: string; description: string }> = {
  knowledge: { label: "Story wiki", description: "Characters, places and events" },
  format: { label: "Formatting", description: "Styled dialogue, thoughts and messages" },
  rewrite: { label: "Wording", description: "Rewords chapters in the author’s voice" },
  title: { label: "Chapter titles", description: "Names chapters that have none" },
  comments: { label: "Comments", description: "Reactions from a fellow reader" },
};

export const STATE_NOTE: Record<KindState, string> = {
  off: "Off",
  missing: "Not done for this chapter yet",
  queued: "Waiting its turn",
  running: "Working on this chapter",
  ready: "Done for this chapter",
  stale: "Out of date for this chapter",
  error: "Didn’t work for this chapter",
  skipped: "Not needed in this chapter",
};

export function kindOn(prefs: BookAIPrefs, k: ChapterKind): boolean {
  switch (k) {
    case "title": return prefs.titles;
    case "rewrite": return prefs.rewrite !== "off";
    case "format": return prefs.formatting;
    case "comments": return prefs.comments;
    case "knowledge": return prefs.knowledge;
  }
}

export function kindPatch(k: Exclude<ChapterKind, "rewrite">, on: boolean): Partial<BookAIPrefs> {
  switch (k) {
    case "title": return { titles: on };
    case "format": return { formatting: on };
    case "comments": return { comments: on };
    case "knowledge": return { knowledge: on };
  }
}

/** "3 min 20 s", "45 s", "1 h 5 min". */
export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 10 && s % 60) return `${m} min ${s % 60} s`;
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
