"use client";

/**
 * SceneStrip — the scene at a glance on the footer's line, for windows with no margin to spare:
 * who is on the page and where. Opens the Scene panel. Steps aside for a bulk run's progress pill,
 * which uses the same spot.
 */

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { MapPin } from "@/components/icons";
import type { SceneModel } from "@shared/scene/types";
import { useBulkRun } from "@/lib/ai/chapters";
import { cn } from "@/lib/utils";
import { PANEL_SPRING } from "../chrome";
import { Initial } from "./sections";

const FACES = 4;

/** The one line that says most about the page. */
function headline(s: SceneModel): string | null {
  if (s.place?.onPage) return s.place.name;
  if (s.cast.length === 1) return s.cast[0].name;
  if (s.cast.length > 1) return s.cast.length === 2 ? `${s.cast[0].name} and ${s.cast[1].name}` : `${s.cast[0].name} and ${s.cast.length - 1} others`;
  if (s.things.length > 0) return s.things[0].name;
  if (s.time) return s.time.text;
  if (s.stats) return "Stats";
  if (s.place) return s.place.name;
  if (s.unknownNames.length > 0) return s.unknownNames[0];
  return s.previously ? "Previously" : null;
}

export function SceneStrip({ scene, filePath, onOpen, className }: { scene: SceneModel | null; filePath: string; onOpen: () => void; className?: string }) {
  const reduce = useReducedMotion();
  const { status } = useBulkRun(filePath);
  const text = scene && !status ? headline(scene) : null;

  return (
    <AnimatePresence>
      {scene && text && (
        <motion.button
          type="button"
          onClick={onOpen}
          title="Open scene (S)"
          aria-label={`Scene: ${text}. Open details`}
          initial={{ opacity: 0, ...(reduce ? {} : { y: 8 }) }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, ...(reduce ? {} : { y: 8 }) }}
          transition={reduce ? { duration: 0 } : PANEL_SPRING}
          className={cn("glass-thin focus-ring hidden h-10 min-[860px]:flex items-center gap-2 overflow-hidden rounded-full py-1 pr-4 pl-2 text-label", className)}
        >
          {scene.cast.length > 0 ? (
            <span className="flex shrink-0 -space-x-1.5">
              {scene.cast.slice(0, FACES).map((c) => (
                <Initial key={c.id} name={c.name} color={c.color} active={c.active} />
              ))}
            </span>
          ) : (
            scene.place && <MapPin className="ml-1 size-4 shrink-0 text-label-secondary" strokeWidth={1.75} />
          )}
          <span className={cn("min-w-0 truncate text-xs font-medium first-letter:uppercase", scene.cast.length === 0 && !scene.place && "pl-2")}>{text}</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
