"use client";

/**
 * Short confirmations above the player bar, usually with Undo. The countdown only runs while the
 * window has focus, so a message is still there when you come back to it.
 */

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Loader2, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface LibraryToast {
  /** Showing another toast with the same id replaces it. */
  id: string;
  message: React.ReactNode;
  action?: { label: string; run: () => void };
  tone?: "default" | "danger";
  /** Still going: it stays until a toast with the same id replaces it. */
  busy?: boolean;
}

const VISIBLE_MS = 7000;
const MAX_TOASTS = 3;

export function useToasts() {
  const [toasts, setToasts] = React.useState<LibraryToast[]>([]);
  const show = React.useCallback((t: LibraryToast) => {
    setToasts((prev) => [...prev.filter((x) => x.id !== t.id), t].slice(-MAX_TOASTS));
  }, []);
  const dismiss = React.useCallback((id: string) => setToasts((prev) => prev.filter((x) => x.id !== id)), []);
  return { toasts, show, dismiss };
}

function ToastRow({ toast, onDismiss }: { toast: LibraryToast; onDismiss: () => void }) {
  const reduce = useReducedMotion();
  const [hovered, setHovered] = React.useState(false);
  const left = React.useRef(VISIBLE_MS);
  const dismiss = React.useRef(onDismiss);
  React.useLayoutEffect(() => {
    dismiss.current = onDismiss;
  });

  React.useEffect(() => {
    left.current = VISIBLE_MS;
  }, [toast]);
  React.useEffect(() => {
    if (hovered || toast.busy) return;
    const t = setInterval(() => {
      if (!document.hasFocus()) return;
      left.current -= 250;
      if (left.current <= 0) dismiss.current();
    }, 250);
    return () => clearInterval(t);
  }, [hovered, toast]);

  return (
    <motion.div
      layout={reduce ? false : "position"}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.18, ease: [0.32, 0.72, 0, 1] }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className="pointer-events-auto flex min-h-11 max-w-xl items-center gap-1 rounded-xl bg-popover py-1 pr-1.5 pl-4 shadow-[0_0_0_1px_var(--separator),var(--elev-lg)]"
    >
      {toast.busy && <Loader2 className="mr-1.5 size-4 shrink-0 animate-spin text-label-secondary" />}
      <p className={cn("min-w-0 flex-1 text-sm tabular-nums", toast.tone === "danger" ? "text-danger" : "text-label")}>{toast.message}</p>
      {toast.action && (
        <Button
          variant="ghost"
          size="sm"
          className="ml-2 font-semibold text-brand hover:text-brand"
          onClick={() => {
            toast.action?.run();
            onDismiss();
          }}
        >
          {toast.action.label}
        </Button>
      )}
      {!toast.busy && <Button variant="ghost" size="icon-sm" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}><X /></Button>}
    </motion.div>
  );
}

export function LibraryToasts({ toasts, onDismiss }: { toasts: LibraryToast[]; onDismiss: (id: string) => void }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-8">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastRow key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
        ))}
      </AnimatePresence>
    </div>
  );
}
