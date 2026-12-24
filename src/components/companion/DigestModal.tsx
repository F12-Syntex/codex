"use client";

/** Highlights digest: themes and takeaways from the reader's own quotes, highlights and comments. */

import * as React from "react";
import { Highlighter } from "@/components/icons";
import { DIGEST_MIN_PASSAGES, type DigestInput, type DigestOutput, type DigestSource, type DigestSources } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import { Priority } from "@shared/ai/types";
import { GlassModal } from "@/components/ui/glass-modal";
import { useAIJob } from "@/lib/ai/useAIJob";
import { companion } from "@/lib/assistant/bridge";
import { JobState, Notice, PassageLink, useDialogKeys, useDisplayText } from "./kit";

const KIND = { quote: "Quote", highlight: "Highlight", comment: "Comment" } as const;

export function DigestModal({ open, onClose, filePath, bookTitle, onReveal }: {
  open: boolean;
  onClose: () => void;
  filePath: string;
  bookTitle?: string;
  onReveal: (ref: ParaRef) => void;
}) {
  const t = useDisplayText();
  const job = useAIJob<DigestInput, DigestOutput>();
  const { run } = job;
  const [counts, setCounts] = React.useState<DigestSources | null>(null);
  const start = React.useCallback(() => {
    void run({
      task: "book.digest",
      input: { filePath, ...(bookTitle ? { bookTitle } : {}) },
      priority: Priority.Interactive,
      scope: { filePath },
    });
  }, [run, filePath, bookTitle]);

  React.useEffect(() => {
    let live = true;
    companion.digestSources(filePath).then(
      (c) => {
        if (!live) return;
        setCounts(c);
        if (c.readable >= DIGEST_MIN_PASSAGES) start();
      },
      // The count is only for the empty state; the task reports what is wrong with the book.
      () => { if (live) start(); },
    );
    return () => { live = false; };
  }, [filePath, start]);
  useDialogKeys(open);

  const tooFew = !!counts && counts.readable < DIGEST_MIN_PASSAGES;
  const later = counts ? counts.total - counts.readable : 0;
  const out = job.status === "done" ? job.output : undefined;
  const byN = new Map(out?.sources.map((s) => [s.n, s]));
  const links = (ns: number[]) => (
    <div className="flex flex-wrap gap-1.5">
      {ns.map((n) => byN.get(n)).filter((s): s is DigestSource => !!s).map((s) => (
        <PassageLink key={s.n} onClick={() => onReveal(s.ref)} title={s.note ? `${s.text}\n\n${s.kind === "comment" ? "Your comment" : "Your note"}: ${s.note}` : s.text} className="max-w-60">
          {`${KIND[s.kind]}: ${s.kind === "comment" && s.note ? s.note : s.text}`}
        </PassageLink>
      ))}
    </div>
  );

  return (
    <GlassModal
      open={open}
      onClose={onClose}
      title="Highlights digest"
      subtitle={out ? `${bookTitle ? `${bookTitle} · ` : ""}from ${out.used} passages you saved` : bookTitle}
      width={580}
    >
      <GlassModal.Body className="pt-1">
        {tooFew ? (
          <Notice icon={<Highlighter strokeWidth={1.75} />} title="Not enough passages yet">
            {`A digest needs at least ${DIGEST_MIN_PASSAGES} quotes, highlights or comments from chapters you have read. You have ${counts.readable}.`}
          </Notice>
        ) : (
          <JobState job={job} loading="Looking for what connects your passages…" onRetry={start} />
        )}
        {out && (
          <div className="space-y-6">
            {out.themes.length > 0 && (
              <section className="space-y-4">
                <h3 className="text-headline text-label-secondary">Themes</h3>
                {out.themes.map((x, i) => (
                  <div key={i} className="space-y-1.5">
                    <p className="font-display text-lg font-semibold text-label">{t(x.title)}</p>
                    <p className="text-sm leading-relaxed text-label-secondary">{t(x.summary)}</p>
                    {links(x.sources)}
                  </div>
                ))}
              </section>
            )}
            {out.takeaways.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-headline text-label-secondary">Takeaways</h3>
                <ul className="space-y-3">
                  {out.takeaways.map((x, i) => (
                    <li key={i} className="space-y-1.5">
                      <p className="text-sm leading-relaxed text-label">{t(x.text)}</p>
                      {links(x.sources)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {later > 0 && (
              <p className="text-xs text-label-tertiary">
                {later === 1 ? "1 saved passage is" : `${later} saved passages are`} left out because you haven’t read that far.
              </p>
            )}
          </div>
        )}
      </GlassModal.Body>
    </GlassModal>
  );
}
