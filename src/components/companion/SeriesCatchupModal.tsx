"use client";

/**
 * "Before book 3": what happened in the earlier volumes the reader finished here. Shows what was
 * read and how many AI requests it takes before anything is sent.
 */

import * as React from "react";
import { BookOpenCheck, Library } from "@/components/icons";
import type { SeriesCatchupInput, SeriesCatchupOutput, SeriesPlan, SeriesPlanVolume } from "@shared/assistant/types";
import { Priority } from "@shared/ai/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { useAIJob } from "@/lib/ai/useAIJob";
import { companion } from "@/lib/assistant/bridge";
import { JobState, Notice, useDialogKeys, useDisplayText } from "./kit";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function volumeState(v: SeriesPlanVolume): string {
  switch (v.state) {
    case "read": return "Read";
    case "partial": return `${v.chaptersRead} of ${v.chaptersTotal} chapters read`;
    case "unread": return "Not read here";
    case "unreadable": return "No text to use";
  }
}

export function SeriesCatchupModal({ open, onClose, filePath, bookTitle }: {
  open: boolean;
  onClose: () => void;
  filePath: string;
  bookTitle?: string;
}) {
  const t = useDisplayText();
  const job = useAIJob<SeriesCatchupInput, SeriesCatchupOutput>();
  const [plan, setPlan] = React.useState<SeriesPlan | null | undefined>(undefined);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [depth, setDepth] = React.useState<SeriesCatchupInput["depth"]>("full");
  useDialogKeys(open);

  const load = React.useCallback(() => {
    companion.planSeries(filePath).then(
      (p) => { setPlan(p); setFailed(null); },
      (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)),
    );
  }, [filePath]);
  React.useEffect(() => load(), [load]);

  const start = (d: SeriesCatchupInput["depth"]) => {
    setDepth(d);
    void job.run({
      task: "series.catchup",
      input: { filePath, depth: d, ...(bookTitle ? { bookTitle } : {}) },
      priority: Priority.Interactive,
      scope: { filePath },
    });
  };

  const out = job.status === "done" ? job.output : undefined;
  const missing = plan?.volumes.reduce((n, v) => n + v.missingSummaries, 0) ?? 0;
  const planning = plan && plan.enough && (job.status === "idle" || job.status === "cancelled");

  return (
    <GlassModal
      open={open}
      onClose={onClose}
      title={plan ? `Before book ${plan.number}` : "Before this book"}
      subtitle={plan ? `${plan.name}: what happened earlier` : bookTitle}
      width={560}
    >
      <GlassModal.Body className="space-y-4 pt-1">
        {failed && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-fill-quaternary p-3">
            <p className="text-sm text-label-secondary">{failed}</p>
            <Button size="sm" variant="secondary" onClick={load}>Retry</Button>
          </div>
        )}
        {plan === undefined && !failed && <p role="status" className="py-6 text-sm"><ShimmerText>Checking your earlier volumes…</ShimmerText></p>}
        {plan === null && (
          <Notice icon={<Library strokeWidth={1.75} />} title="No earlier volumes">
            There are no earlier books of this series in your library.
          </Notice>
        )}
        {plan && !plan.enough && (
          <Notice icon={<BookOpenCheck strokeWidth={1.75} />} title="Not enough to go on">
            You haven’t finished a chapter of the earlier books in Codex, so there is nothing to look back on. It only uses what you have read here.
          </Notice>
        )}
        {plan && !out && !job.busy && job.status !== "error" && <VolumeList volumes={plan.volumes} />}
        {planning && (
          <p className="text-sm leading-relaxed text-label-secondary">
            {job.status === "cancelled" && "Stopped. Chapters summarised so far are kept. "}
            {missing === 0
              ? "Every chapter you read already has a summary."
              : `${plural(missing, "chapter")} you read ${missing === 1 ? "has" : "have"} no summary yet. The full version writes ${missing === 1 ? "it" : "them"} first, one request each. The quick version works from short excerpts.`}
          </p>
        )}
        {(job.busy || job.status === "error") && (
          <JobState
            job={job}
            loading={job.progress && job.progress.total > 1 && job.progress.done < job.progress.total - 1
              ? `Summarising chapter ${job.progress.done + 1} of ${job.progress.total - 1}…`
              : "Putting the story together…"}
            onRetry={() => start(depth)}
          />
        )}
        {out && (
          <div className="space-y-5">
            {out.volumes.map((v) => (
              <section key={v.number} className="space-y-2">
                <h3 className="flex items-baseline gap-2 text-headline text-label">
                  <span className="min-w-0 truncate">{v.title}</span>
                  {v.chaptersRead < v.chaptersTotal && (
                    <span className="shrink-0 text-xs font-normal text-label-tertiary tabular-nums">first {plural(v.chaptersRead, "chapter")}</span>
                  )}
                </h3>
                <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-label marker:text-label-tertiary">
                  {v.bullets.map((b, i) => <li key={i}>{t(b)}</li>)}
                </ul>
              </section>
            ))}
            {out.openThreads.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-headline text-label">Still open</h3>
                <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-label-secondary marker:text-label-tertiary">
                  {out.openThreads.map((b, i) => <li key={i}>{t(b)}</li>)}
                </ul>
              </section>
            )}
          </div>
        )}
      </GlassModal.Body>
      {planning && (
        <GlassModal.Footer>
          {missing > 0 && <Button variant="secondary" onClick={() => start("quick")}>Quick · {plural(plan.requests.quick, "request")}</Button>}
          <Button onClick={() => start("full")}>{missing > 0 ? "Full" : "Catch me up"} · {plural(plan.requests.full, "request")}</Button>
        </GlassModal.Footer>
      )}
    </GlassModal>
  );
}

function VolumeList({ volumes }: { volumes: SeriesPlanVolume[] }) {
  return (
    <ul className="divide-y divide-separator overflow-hidden rounded-lg bg-fill-quaternary hairline">
      {volumes.map((v) => (
        <li key={v.filePath} className="flex min-h-11 items-center gap-3 px-3 py-2">
          <span className="w-5 shrink-0 text-right text-sm tabular-nums text-label-tertiary">{v.number}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-label">{v.title}</span>
          <Badge variant={v.state === "read" ? "success" : "default"}>{volumeState(v)}</Badge>
        </li>
      ))}
    </ul>
  );
}
