"use client";

/** After following a link, a note, a search result or Go to: one click returns to the old page. */

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CornerUpLeft, X } from "@/components/icons";
import { ChromeButton } from "../chrome";

export function BackPill({ visible, onBack, onDismiss }: { visible: boolean; onBack: () => void; onDismiss: () => void }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {visible && (
        <div className="pointer-events-none absolute inset-x-0 bottom-17 z-40 flex justify-center">
          <motion.div
            className="glass-thick pointer-events-auto flex h-9 items-center gap-0.5 rounded-full p-1"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
          >
            <button
              type="button"
              onClick={onBack}
              title="Back (Alt+←)"
              className="focus-ring pressable flex h-7 items-center gap-2 rounded-full px-3 text-xs font-medium text-label transition-colors duration-150 hover:bg-fill-tertiary"
            >
              <CornerUpLeft className="size-3.5 text-brand" strokeWidth={2} aria-hidden />
              Back to where you were
            </button>
            <ChromeButton compact onClick={onDismiss} aria-label="Stay here" title="Stay here"><X strokeWidth={2} className="size-3.5!" /></ChromeButton>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
