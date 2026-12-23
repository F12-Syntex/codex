"use client";

/**
 * SceneAmbience — a faint wash of colour at the page edges that follows the mood of the text.
 * It sits outside the text column, never takes the pointer, and is purely decorative.
 */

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
          className="pointer-events-none absolute inset-0 z-10"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 1.6, ease: "easeInOut" }}
          style={{ boxShadow: `inset 0 0 200px 0 color-mix(in srgb, ${MOOD_COLOR[mood]} 15%, transparent)` }}
        />
      )}
    </AnimatePresence>
  );
}
