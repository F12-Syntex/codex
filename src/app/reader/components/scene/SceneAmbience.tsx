"use client";

/** The mood of the text as a thin line of colour down the edge of the page. Purely decorative: it sits
 *  outside the text and never takes the pointer. */

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { SceneMood } from "@shared/scene/types";

const MOOD_COLOR: Record<SceneMood, string> = {
  battle: "var(--system-red)",
  dread: "var(--system-indigo)",
  sorrow: "var(--system-blue)",
  warmth: "var(--system-orange)",
  wonder: "var(--system-teal)",
};

export function SceneAmbience({ mood }: { mood: SceneMood | null }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {mood && (
        <motion.div
          key={mood}
          aria-hidden
          data-scene-mood={mood}
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-1"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.24, ease: "easeInOut" }}
          style={{ backgroundColor: MOOD_COLOR[mood] }}
        />
      )}
    </AnimatePresence>
  );
}
