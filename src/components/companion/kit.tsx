"use client";

/** Shared pieces of the reading companions: job states, passage links, progress, key handling. */

import * as React from "react";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ProgressBar as Bar } from "@/components/ui/progress-bar";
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
      <div role="alert" className={cn("flex items-center justify-between gap-4", className)}>
        <p className={cn("min-w-0 text-sm", code === "bad_request" ? "text-label-secondary" : "text-danger")}>{job.error?.message || "Something went wrong."}</p>
        {code !== "bad_request" && (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    );
  }
  if (job.status === "cancelled") {
    return (
      <div className={cn("flex items-center justify-between gap-4", className)}>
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
        <Button size="sm" variant="ghost" onClick={job.cancel}>Stop</Button>
      </div>
      {p && p.total > 1 ? (
        <ProgressBar value={p.done / p.total} />
      ) : (
        <div className="space-y-2">
          <div className="h-3 w-full animate-pulse rounded-xs bg-fill-tertiary motion-reduce:animate-none" />
          <div className="h-3 w-5/6 animate-pulse rounded-xs bg-fill-tertiary motion-reduce:animate-none" />
          <div className="h-3 w-2/3 animate-pulse rounded-xs bg-fill-tertiary motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}

export function NoKey({ invalid = false, onReady, className }: { invalid?: boolean; onReady: () => void; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const { hasKey } = useAIHealth();
  return (
    <div role="alert" className={cn("space-y-2.5 rounded-lg bg-elevated p-4", className)}>
      <p className="text-sm text-label-secondary">
        {invalid ? "OpenRouter didn’t accept your key. Check it and try again." : "This needs an OpenRouter key. You add it once, and it stays on this computer."}
      </p>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{invalid ? "Check the key" : "Add a key"}</Button>
      <GlassModal
        open={open}
        onClose={() => {
          setOpen(false);
          if (hasKey) onReady();
        }}
        title="AI settings"
        width={560} height={680}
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
    <div className="flex items-center gap-3 text-xs text-label-secondary tabular-nums">
      <Bar value={value * 100} className="flex-1" />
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
      className={cn("focus-ring inline-flex h-6 max-w-full items-center rounded-full bg-fill-secondary px-2.5 text-xs font-medium text-label-secondary transition-colors duration-150 hover:bg-fill hover:text-label", className)}
    >
      <span className="truncate">{children}</span>
    </button>
  );
}

/** A short message in place of content, with an optional action. */
export function Notice({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="py-2">
      <p className="text-title text-label">{title}</p>
      {children && <p className="mt-1.5 max-w-md text-sm text-label-secondary">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
