"use client";

/**
 * One popover for a whole chapter list: why a chapter got its heat score, and a slider to give your
 * own. Its size never changes: messages take the place of the reason.
 */

import * as React from "react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useAIHealth } from "@/lib/ai/useAISettings";
import { heatApi } from "@/lib/heat/bridge";
import { useChapterHeat, type HeatList } from "@/lib/heat/useChapterHeat";
import { cn } from "@/lib/utils";
import { heatOf, heatWord, type ChapterHeat, type HeatRun } from "@shared/heat/types";

interface Target { chapterIndex: number; title: string; anchor: HTMLElement }

/** The scores of a book for its chapter list, and the popover to render once beside it. */
export function useHeatEditor(filePath: string): { heat: HeatList; run: HeatRun | null; editor: React.ReactNode } {
  const { byIndex, readTo, run } = useChapterHeat(filePath);
  const [target, setTarget] = React.useState<Target | null>(null);
  const heat = React.useMemo<HeatList>(() => ({
    count: byIndex.size,
    readTo,
    scoreOf: (i) => { const h = byIndex.get(i); return h ? heatOf(h) : null; },
    open: (chapterIndex, title, anchor) => setTarget({ chapterIndex, title, anchor }),
  }), [byIndex, readTo]);
  const editor = target && (
    <HeatEditor key={`${filePath}:${target.chapterIndex}`} filePath={filePath} target={target} heat={byIndex.get(target.chapterIndex) ?? null} onClose={() => setTarget(null)} />
  );
  return { heat, run, editor };
}

function HeatEditor({ filePath, target, heat, onClose }: { filePath: string; target: Target; heat: ChapterHeat | null; onClose: () => void }) {
  const { chapterIndex, title, anchor } = target;
  const { hasKey } = useAIHealth();
  /** Under the thumb, until it is stored. */
  const [drag, setDrag] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const anchorRef = React.useMemo(() => ({ current: anchor }), [anchor]);

  const score = drag ?? (heat ? heatOf(heat) : null);
  const own = heat?.reader ?? null;
  const save = (value: number | null) => {
    setError(null);
    setDrag(value);
    heatApi.set(filePath, chapterIndex, value)
      .catch(() => setError("Your score couldn’t be saved. Try again."))
      // The list has the new score by now, or the old one still holds.
      .finally(() => setTimeout(() => setDrag(null), 80));
  };
  const ask = () => {
    setBusy(true);
    setError(null);
    heatApi.score(filePath, chapterIndex)
      .then((r) => { if (!r.ok) setError(r.error ?? "This chapter couldn’t be scored."); }, () => setError("This chapter couldn’t be scored."))
      .finally(() => setBusy(false));
  };

  const message = error ?? (busy ? "Codex is reading the chapter." : heat?.reason || (heat?.ai == null ? "Not scored by Codex. Move the slider to say how big this chapter was for you." : ""));
  return (
    <Popover.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Popover.Anchor virtualRef={anchorRef} />
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={4}
          collisionPadding={12}
          aria-label={`Heat of ${title}`}
          onCloseAutoFocus={(e) => { e.preventDefault(); anchor.focus({ preventScroll: true }); }}
          className="glass-menu z-50 w-80 rounded-xl p-4 text-sm text-label outline-none"
        >
          <p title={title} className="truncate text-label-secondary">{title}</p>
          <p className="mt-0.5 flex h-8 items-baseline gap-2">
            <span className="text-title tabular-nums">{score ?? "No score"}</span>
            {score !== null && <span className="font-medium">{heatWord(score)}</span>}
          </p>
          <Slider
            aria-label="How big this chapter was for you"
            className="mt-2"
            min={0}
            max={100}
            value={[score ?? 50]}
            onValueChange={([v]) => setDrag(v)}
            onValueCommit={([v]) => save(v)}
          />
          <p role="status" className={cn("mt-3 line-clamp-4 h-20 text-pretty", error ? "text-danger" : "text-label-secondary")}>{message}</p>
          <div className="mt-3 flex h-8 items-center justify-between gap-3">
            <span className="min-w-0 truncate text-xs text-label-secondary">
              {own === null ? (heat?.ai == null ? "" : "Scored by Codex") : heat?.ai == null ? "Your score" : `Yours. Codex said ${heat.ai}`}
            </span>
            {own !== null
              ? <Button variant="secondary" size="sm" onClick={() => save(null)}>Take mine back</Button>
              : hasKey && <Button variant="secondary" size="sm" disabled={busy} onClick={ask}>{heat?.ai == null ? "Score it" : "Score again"}</Button>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
