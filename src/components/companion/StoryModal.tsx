"use client";

/** "Story so far" of one character: a short timeline up to the reader's position. */

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Milestone } from "@/components/icons";
import type { TimelineInput, TimelineOutput } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import { Priority } from "@shared/ai/types";
import { GlassModal } from "@/components/ui/glass-modal";
import { useAIJob } from "@/lib/ai/useAIJob";
import { JobState, Notice, PassageLink, useDialogKeys, useDisplayText } from "./kit";

export function StoryModal({ open, onClose, filePath, bookTitle, entity, chapterLabel, onReveal }: {
  open: boolean;
  onClose: () => void;
  filePath: string;
  bookTitle?: string;
  entity: { id: string; name: string };
  chapterLabel: (index: number) => string;
  onReveal: (ref: ParaRef, chapterIndex: number) => void;
}) {
  const t = useDisplayText();
  const reduce = useReducedMotion();
  const job = useAIJob<TimelineInput, TimelineOutput>();
  const { run } = job;
  const start = React.useCallback(() => {
    void run({
      task: "entity.timeline",
      input: { filePath, entityId: entity.id, ...(bookTitle ? { bookTitle } : {}) },
      priority: Priority.Interactive,
      scope: { filePath },
    });
  }, [run, filePath, entity.id, bookTitle]);
  React.useEffect(() => start(), [start]);
  useDialogKeys(open);
  const lines = job.status === "done" ? job.output?.lines ?? [] : [];

  return (
    <GlassModal open={open} onClose={onClose} title={t(entity.name)} subtitle="Story so far, up to where you are" width={500}>
      <GlassModal.Body className="pt-1">
        <JobState job={job} loading="Going back through what you’ve read…" onRetry={start} />
        {job.status === "done" && lines.length === 0 && (
          <Notice icon={<Milestone strokeWidth={1.75} />} title="Nothing to tell yet">
            {`${t(entity.name)} hasn’t done anything in the chapters you have read.`}
          </Notice>
        )}
        {lines.length > 0 && (
          <ol>
            {lines.map((l, i) => (
              <motion.li
                key={i}
                className="relative flex gap-3 pb-4 last:pb-0"
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 8) * 0.04, duration: 0.2 }}
              >
                <span aria-hidden className="relative mt-2 flex w-2 shrink-0 justify-center">
                  <span className="size-2 rounded-full bg-brand" />
                  {i < lines.length - 1 && <span className="absolute top-3 -bottom-6 w-px bg-separator-strong" />}
                </span>
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm leading-relaxed text-label">{t(l.text)}</p>
                  <PassageLink onClick={() => onReveal(l.ref, l.chapterIndex)}>{chapterLabel(l.chapterIndex)}</PassageLink>
                </div>
              </motion.li>
            ))}
          </ol>
        )}
      </GlassModal.Body>
    </GlassModal>
  );
}
