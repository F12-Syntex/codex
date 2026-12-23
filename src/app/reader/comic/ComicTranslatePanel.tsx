"use client";

/** Translation: the words of the page on screen, in reading order. It follows page turns while
 *  open, and each page is asked for once (answers are cached). */

import { useCallback, useEffect } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Priority } from "@shared/ai/types";
import type { ComicDirection, ComicLineKind, ComicTranslateInput, ComicTranslateOutput } from "@shared/comic/types";
import { JobState } from "@/components/companion/kit";
import { useAIJob } from "@/lib/ai/useAIJob";
import { cn } from "@/lib/utils";
import { dropIn, PANEL_SPRING, PanelHeader, READER_PANEL } from "../components/chrome";

const KIND_LABEL: Partial<Record<ComicLineKind, string>> = { thought: "Thought", narration: "Narration", sound: "Sound", sign: "Sign" };
/** Leafing through quickly shouldn't pay for every page passed. */
const SETTLE_MS = 600;

interface ComicTranslatePanelProps {
  filePath: string;
  bookTitle: string;
  direction: ComicDirection;
  /** Pages on screen, in reading order. */
  pages: { page: number; url: string }[];
  onClose: () => void;
}

export function ComicTranslatePanel({ pages, onClose, ...book }: ComicTranslatePanelProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.aside
      aria-label="Translation"
      {...dropIn}
      initial={reduceMotion ? false : dropIn.initial}
      transition={PANEL_SPRING}
      className={cn(READER_PANEL, "absolute top-15 right-3 bottom-17 origin-top-right")}
    >
      <PanelHeader title="Translation" subtitle="Follows the page you’re on" onClose={onClose} closeLabel="Close translation" />
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-4">
        {pages.map((p) => <PageLines key={p.url} {...p} titled={pages.length > 1} {...book} />)}
      </div>
      <p className="shrink-0 border-t border-separator px-4 py-2.5 text-xs text-label-secondary">
        Pages you view while this is open are sent to OpenRouter. The language is set in Settings, Intelligence.
      </p>
    </motion.aside>
  );
}

function PageLines({ page, url, titled, filePath, bookTitle, direction }: Omit<ComicTranslatePanelProps, "pages" | "onClose"> & { page: number; url: string; titled: boolean }) {
  const job = useAIJob<ComicTranslateInput, ComicTranslateOutput>();
  const { run } = job;
  const start = useCallback(() => {
    void run({ task: "comic.translate", input: { filePath, url, page, direction, bookTitle }, priority: Priority.Interactive, scope: { filePath } });
  }, [run, filePath, url, page, direction, bookTitle]);
  useEffect(() => {
    const t = setTimeout(start, SETTLE_MS);
    return () => clearTimeout(t);
  }, [start]);
  const lines = job.status === "done" ? job.output?.lines : undefined;

  return (
    <section aria-label={`Page ${page + 1}`}>
      {titled && <h3 className="mb-2 text-xs text-label-secondary">Page {page + 1}</h3>}
      <JobState job={job} loading="Reading the page…" onRetry={start} />
      {lines?.length === 0 && <p className="text-sm text-label-secondary">No text on this page.</p>}
      {!!lines?.length && (
        <ol className="space-y-3.5">
          {lines.map((l, i) => (
            <li key={i} className="flex gap-2.5">
              <span aria-hidden className="w-4 shrink-0 pt-0.5 text-right text-xs text-label-tertiary tabular-nums">{i + 1}</span>
              <div className="min-w-0 select-text">
                {(l.speaker || KIND_LABEL[l.kind]) && <p className="text-xs text-label-secondary">{l.speaker ?? KIND_LABEL[l.kind]}</p>}
                <p className={cn("text-base leading-snug text-label", (l.kind === "thought" || l.kind === "narration") && "italic")}>{l.text}</p>
                {l.original && l.original !== l.text && <p className="mt-0.5 text-sm leading-snug text-label-secondary">{l.original}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
