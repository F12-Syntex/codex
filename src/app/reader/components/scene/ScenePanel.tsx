"use client";

/** ScenePanel — everything about the visible page, in the reader's left panel slot. It follows
 *  page turns while open. Pinned, it stays beside the text and the reader gives it its own space. */

import { useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Pin, PinOff } from "@/components/icons";
import type { SceneModel } from "@shared/scene/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { LAYOUT_SPRING, PANEL_SPRING, PanelHeader, READER_PANEL, dropIn, stopNavKeys } from "../chrome";
import { sceneSections, type SceneActions } from "./sections";

export function ScenePanel({
  scene, actions, wikiEnabled, onEnableWiki, onOpenAITools, pinned, onPinnedChange, onClose,
}: {
  scene: SceneModel | null;
  actions: SceneActions;
  wikiEnabled: boolean;
  /** Turn the wiki on for this book. Omit without a working key. */
  onEnableWiki?: () => void;
  onOpenAITools: () => void;
  pinned: boolean;
  /** Omit where the window is too narrow to pin. */
  onPinnedChange?: (pinned: boolean) => void;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const sections = useMemo(() => (scene ? sceneSections(scene, actions, { compact: false }) : []), [scene, actions]);
  const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };

  return (
    <motion.aside
      aria-label="Scene"
      {...(reduce ? fade : dropIn)}
      transition={reduce ? { duration: 0 } : PANEL_SPRING}
      className={cn(READER_PANEL, "absolute top-15 bottom-17 left-3")}
    >
      <PanelHeader title="Scene" subtitle="Follows the page you’re on" onClose={onClose} closeLabel="Close scene">
        {onPinnedChange && (
          <button
            type="button"
            aria-pressed={pinned}
            title={pinned ? "Unpin" : "Keep beside the page"}
            aria-label={pinned ? "Unpin scene" : "Keep scene beside the page"}
            onClick={() => onPinnedChange(!pinned)}
            className={cn(
              "focus-ring pressable inline-flex size-7 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
              pinned ? "bg-brand/15 text-brand hover:bg-brand/20" : "bg-fill-tertiary text-label-secondary hover:bg-fill-secondary hover:text-label",
            )}
          >
            {pinned ? <PinOff className="size-3.5" strokeWidth={2} /> : <Pin className="size-3.5" strokeWidth={2} />}
          </button>
        )}
      </PanelHeader>
      {/* Arrow keys keep turning pages, except from the scroll area's own controls. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4" onKeyDown={(e) => { if (e.key === "Home" || e.key === "End") stopNavKeys(e); }}>
        {sections.length === 0 ? (
          <p className="pt-2 text-sm leading-relaxed text-label-secondary">
            Nothing to add on this page. People, places and story threads show up here as the text mentions them.
          </p>
        ) : (
          <AnimatePresence mode="popLayout" initial={false}>
            {sections.map((s) => (
              <motion.section
                key={s.id}
                layout={reduce ? false : "position"}
                {...fade}
                transition={reduce ? { duration: 0 } : LAYOUT_SPRING}
                className="border-t border-separator py-3.5 first:border-t-0 first:pt-1"
              >
                <h3 className="mb-1.5 text-xs text-label-secondary">{s.title}</h3>
                {s.node}
              </motion.section>
            ))}
          </AnimatePresence>
        )}
      </div>
      {!wikiEnabled && (
        <div className="shrink-0 border-t border-separator px-4 py-3">
          <p className="text-xs leading-relaxed text-label-secondary">
            With the wiki on, Codex also remembers who everyone is, how they’re connected and what happened last time.
          </p>
          <Button size="sm" variant="secondary" className="mt-2.5" onClick={onEnableWiki ?? onOpenAITools}>
            {onEnableWiki ? "Build a wiki as I read" : "Open AI tools"}
          </Button>
        </div>
      )}
    </motion.aside>
  );
}
