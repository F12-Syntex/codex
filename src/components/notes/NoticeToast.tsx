"use client";

/** One-line toast with an optional Undo, for the reader and the Quotes window. */

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

export interface Notice {
  text: string;
  /** Shown as an Undo button for as long as the toast is up. */
  undo?: () => void;
}

export function useNotice() {
  const [notice, setNotice] = useState<(Notice & { id: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setNotice(null);
  }, []);
  const show = useCallback((n: Notice) => {
    if (timer.current) clearTimeout(timer.current);
    setNotice({ ...n, id: Date.now() });
    timer.current = setTimeout(() => setNotice(null), n.undo ? 7000 : 2600);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { notice, show, hide };
}

export function NoticeToast({ notice, onHide, className = "bottom-20" }: { notice: (Notice & { id: number }) | null; onHide: () => void; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={`pointer-events-none fixed inset-x-0 z-[90] flex justify-center ${className}`}>
      <AnimatePresence mode="wait">
        {notice && (
          <motion.div
            key={notice.id}
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className={`glass-thick pointer-events-auto flex h-9 items-center gap-3 rounded-full text-xs font-medium text-label ${notice.undo ? "pr-1 pl-4" : "px-4"}`}
          >
            {notice.text}
            {notice.undo && (
              <button
                type="button"
                onClick={() => { notice.undo?.(); onHide(); }}
                className="focus-ring pressable inline-flex h-7 items-center rounded-full bg-fill-secondary px-3 font-medium text-label transition-colors duration-150 hover:bg-fill"
              >
                Undo
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
