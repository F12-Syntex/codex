"use client";

/** Simplify: the selected passage beside a plain-language version, at two levels. */

import * as React from "react";
import type { SimplifyInput, SimplifyLevel, SimplifyOutput } from "@shared/assistant/types";
import { Priority } from "@shared/ai/types";
import { GlassModal } from "@/components/ui/glass-modal";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAIJob } from "@/lib/ai/useAIJob";
import type { SelectionPayload } from "@/lib/assistant/selection";
import { JobState, useDialogKeys, useDisplayText } from "./kit";

const LEVELS: { value: SimplifyLevel; label: string }[] = [
  { value: "plain", label: "Plain" },
  { value: "simple", label: "Simplest" },
];
const HINT: Record<SimplifyLevel, string> = { plain: "Everyday words, every detail kept", simple: "Short sentences and common words" };

export function SimplifyModal({ open, onClose, selection, bookTitle, onReadCleanedUp }: {
  open: boolean;
  onClose: () => void;
  selection: SelectionPayload;
  bookTitle?: string;
  onReadCleanedUp?: () => void;
}) {
  const t = useDisplayText();
  const [level, setLevel] = React.useState<SimplifyLevel>("plain");
  const job = useAIJob<SimplifyInput, SimplifyOutput>();
  const { run } = job;
  const { ref, text } = selection;
  const start = React.useCallback((l: SimplifyLevel) => {
    void run({
      task: "selection.simplify",
      input: { text, level: l, ref, ...(bookTitle ? { bookTitle } : {}) },
      priority: Priority.Interactive,
      scope: { filePath: ref.filePath },
    });
  }, [run, text, ref, bookTitle]);
  React.useEffect(() => start(level), [start, level]);
  useDialogKeys(open);

  return (
    <GlassModal open={open} onClose={onClose} title="Simplify" subtitle={HINT[level]} width={820}>
      <GlassModal.Body className="space-y-4 pt-1">
        <SegmentedControl size="sm" value={level} onValueChange={setLevel} options={LEVELS} aria-label="How simple" />
        <div className="grid grid-cols-2 gap-5">
          <section aria-label="Original" className="space-y-1.5">
            <h3 className="text-headline text-label-secondary">Original</h3>
            <p className="font-display text-base leading-relaxed whitespace-pre-line text-label-secondary">{text}</p>
          </section>
          <section aria-label="Simplified" className="space-y-1.5">
            <h3 className="text-headline text-label-secondary">In plain words</h3>
            <JobState job={job} loading="Rewriting…" onRetry={() => start(level)} />
            {job.status === "done" && job.output && (
              <p className="font-display text-base leading-relaxed whitespace-pre-line text-label">{t(job.output.text)}</p>
            )}
          </section>
        </div>
        {onReadCleanedUp && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-fill-quaternary px-3 py-2">
            <p className="text-xs text-label-secondary">Is the whole book hard going? Cleaned up smooths every chapter and keeps the author’s voice.</p>
            <Button size="sm" variant="secondary" onClick={() => { onReadCleanedUp(); onClose(); }}>Read it cleaned up</Button>
          </div>
        )}
      </GlassModal.Body>
    </GlassModal>
  );
}
