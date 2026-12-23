"use client";

/**
 * SceneCards — the scene in the page's left margin. Shown only when the window leaves real room
 * beside the text, so a card never covers a word. Cards that don't fit the height are dropped.
 */

import { useLayoutEffect, useMemo, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { SceneModel } from "@shared/scene/types";
import { sceneSections, type SceneActions } from "./sections";
import { LAYOUT_SPRING } from "../chrome";

const EDGE = 16;
const TEXT_GAP = 28;
const MIN_WIDTH = 200;
const MAX_WIDTH = 264;

/** Card width for a margin of `gutter` px, or 0 when cards don't fit beside the text. */
export function sceneCardWidth(gutter: number): number {
  const w = Math.min(MAX_WIDTH, Math.floor(gutter - EDGE - TEXT_GAP));
  return w >= MIN_WIDTH ? w : 0;
}

export function SceneCards({ scene, width, actions }: { scene: SceneModel; width: number; actions: SceneActions }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => sceneSections(scene, actions, { compact: true }), [scene, actions]);

  // Cards wrap into a second, clipped column once the first is full: take those out of the tab
  // order and the accessibility tree too.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mark = () => {
      for (const c of Array.from(el.children) as HTMLElement[]) c.inert = c.offsetLeft >= width;
    };
    mark();
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sections, width]);

  return (
    <aside
      aria-label="About this page"
      ref={ref}
      className="absolute z-20 flex flex-col flex-wrap content-start gap-y-2.5 overflow-hidden"
      style={{ left: EDGE, width, top: 24, bottom: 16 }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {sections.map((s) => (
          <motion.section
            key={s.id}
            layout={reduce ? false : "position"}
            initial={{ opacity: 0, ...(reduce ? {} : { x: -8 }) }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={reduce ? { duration: 0 } : LAYOUT_SPRING}
            className="max-h-full overflow-hidden rounded-lg bg-fill-quaternary px-3.5 py-3"
            style={{ width }}
          >
            <h3 className="mb-1 text-xs text-label-secondary">{s.title}</h3>
            {s.node}
          </motion.section>
        ))}
      </AnimatePresence>
    </aside>
  );
}
