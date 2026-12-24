"use client";

/** Shared pieces of the reading companions: job states, passage links, progress, key handling. */

import * as React from "react";
import { motion } from "motion/react";
import { ArrowUpRight, KeyRound, RotateCw, Settings } from "@/components/icons";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { IntelligencePane } from "@/components/settings/intelligence-pane";
import type { UseAIJob } from "@/lib/ai/useAIJob";
import { useAIHealth } from "@/lib/ai/useAISettings";
import { useLexicon } from "@/lib/book/lexicon";
import { cn } from "@/lib/utils";

/** AI text goes through the reader's word replacements, like every other AI text. */
export function useDisplayText(): (s: string) => string {
  const lex = useLexicon();
  return React.useCallback((s: string) => applyLexiconText(s, lex, "display"), [lex]);
}

const PAGE_KEYS = new Set([" ", "ArrowLeft", "ArrowRight", "PageUp", "PageDown"]);

/**
 * Keys while a companion is open. The reader turns pages and starts read-aloud from `window`
 * listeners; stopping at `document` keeps those quiet without touching the dialog's own controls.
 */
export function useDialogKeys(open: boolean, onKey?: (e: KeyboardEvent) => void) {
  const cb = React.useRef(onKey);
  React.useEffect(() => { cb.current = onKey; });
  React.useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey) cb.current?.(e);
      if (PAGE_KEYS.has(e.key)) e.stopPropagation();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);
}

/** Enter/Space on a focused control belongs to that control. */
export const onControl = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.("button, a, input, textarea, select");

type JobView = Pick<UseAIJob<unknown, unknown>, "status" | "error" | "progress" | "cancel">;

/**
 * Loading (with Cancel), cancelled, missing key and error states of a job. Renders nothing once the
 * job is done. "idle" counts as loading: companions start their job as soon as they open.
 */
export function JobState({ job, loading, onRetry, className }: {
  job: JobView;
  loading: React.ReactNode;
  onRetry: () => void;
  className?: string;
}) {
  if (job.status === "done") return null;
  if (job.status === "error") {
    const code = job.error?.code;
    if (code === "no_api_key" || code === "auth") return <NoKey invalid={code === "auth"} onReady={onRetry} className={className} />;
    return (
      <div role="alert" className={cn("flex items-center justify-between gap-3 rounded-lg bg-fill-quaternary p-3", className)}>
        <p className="min-w-0 text-sm text-label-secondary">{job.error?.message || "Something went wrong."}</p>
        {job.error?.code !== "bad_request" && (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RotateCw strokeWidth={1.75} />
            Retry
          </Button>
        )}
      </div>
    );
  }
  if (job.status === "cancelled") {
    return (
      <div className={cn("flex items-center justify-between gap-3 rounded-lg bg-fill-quaternary p-3", className)}>
        <p className="text-sm text-label-secondary">Stopped.</p>
        <Button size="sm" variant="secondary" onClick={onRetry}>Start again</Button>
      </div>
    );
  }
  const p = job.progress;
  return (
    <div aria-busy className={cn("space-y-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <div role="status" className="min-w-0 text-sm">
          <ShimmerText>{loading}</ShimmerText>
        </div>
        <Button size="sm" variant="ghost" onClick={job.cancel}>Cancel</Button>
      </div>
      {p && p.total > 1 ? (
        <ProgressBar value={p.done / p.total} />
      ) : (
        <div className="space-y-2">
          <div className="h-3 w-full animate-pulse rounded-xs bg-fill-tertiary" />
          <div className="h-3 w-5/6 animate-pulse rounded-xs bg-fill-quaternary" />
          <div className="h-3 w-2/3 animate-pulse rounded-xs bg-fill-quaternary" />
        </div>
      )}
    </div>
  );
}

export function NoKey({ invalid = false, onReady, className }: { invalid?: boolean; onReady: () => void; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const { hasKey } = useAIHealth();
  return (
    <div role="alert" className={cn("flex items-start gap-2.5 rounded-lg bg-warning/10 px-3 py-2.5", className)}>
      <KeyRound className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm leading-relaxed text-label-secondary">
          {invalid ? "Your API key was not accepted. Check it in Settings." : "Add an API key in Settings to use this."}
        </p>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <Settings strokeWidth={1.75} />
          Open Settings
        </Button>
      </div>
      <GlassModal
        open={open}
        onClose={() => {
          setOpen(false);
          if (hasKey) onReady();
        }}
        title="Intelligence"
        width={560}
      >
        <GlassModal.Body className="space-y-6">
          <IntelligencePane />
        </GlassModal.Body>
      </GlassModal>
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-2xs tabular-nums text-label-tertiary">
      <div className="h-1 flex-1 overflow-hidden rounded-xs bg-fill-tertiary">
        <motion.div
          className="h-full rounded-xs bg-brand"
          initial={false}
          animate={{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }}
          transition={{ type: "spring", bounce: 0.2, duration: 0.45 }}
        />
      </div>
      {label && <span>{label}</span>}
    </div>
  );
}

/** Jumps to a place in the book. */
export function PassageLink({ children, onClick, className, title = "Go to this passage" }: {
  children: React.ReactNode;
  onClick: () => void;
  className?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn("focus-ring pressable inline-flex h-6 max-w-full items-center gap-1 rounded-full bg-fill-tertiary px-2.5 text-2xs font-medium text-label-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-label", className)}
    >
      <span className="truncate">{children}</span>
      <ArrowUpRight className="size-3 shrink-0" strokeWidth={2} />
    </button>
  );
}

/** A short centred message with an optional action. */
export function Notice({ icon, title, children, action, tone = "neutral" }: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  tone?: "neutral" | "success";
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <div className={cn("flex size-12 items-center justify-center rounded-full [&_svg]:size-5", tone === "success" ? "bg-success/15 text-success" : "bg-fill-tertiary text-label-tertiary")}>
        {icon}
      </div>
      <div className="space-y-1">
        <p className="font-display text-title text-label">{title}</p>
        {children && <p className="mx-auto max-w-sm text-sm text-label-secondary text-balance">{children}</p>}
      </div>
      {action && <div className="flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
