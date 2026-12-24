"use client";

/**
 * Library toasts: short confirmations above the dock, usually with Undo. The countdown only runs
 * while this window has focus, so a message about something done in the reader is still there when
 * the user comes back to the library.
 */

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X } from "@/components/icons";
import { cn } from "@/lib/utils";

export interface LibraryToast {
  /** Showing another toast with the same id replaces it. */
  id: string;
  message: React.ReactNode;
  action?: { label: string; run: () => void };
  tone?: "default" | "danger";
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
    if (hovered) return;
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
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className="glass-menu pointer-events-auto flex h-11 max-w-lg items-center gap-1 rounded-xl pr-1.5 pl-4"
    >
      <p className={cn("min-w-0 truncate text-sm", toast.tone === "danger" ? "text-danger" : "text-label")}>{toast.message}</p>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.run();
            onDismiss();
          }}
          className="focus-ring pressable ml-2 h-8 shrink-0 rounded-md px-2.5 text-sm font-medium text-brand hover:bg-brand/15"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="focus-ring pressable inline-flex size-8 shrink-0 items-center justify-center rounded-md text-label-tertiary hover:bg-fill-tertiary hover:text-label"
      >
        <X className="size-3.5" strokeWidth={2} />
      </button>
    </motion.div>
  );
}

export function LibraryToasts({ toasts, onDismiss }: { toasts: LibraryToast[]; onDismiss: (id: string) => void }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-22 z-50 flex flex-col items-center gap-2 px-8">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastRow key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
        ))}
      </AnimatePresence>
    </div>
  );
}
