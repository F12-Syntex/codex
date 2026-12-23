"use client";

import { useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { STRIP_WIDTH } from "@shared/comic/layout";
import type { ComicView } from "@shared/comic/types";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useClickOutside } from "@/hooks/useClickOutside";
import { cn } from "@/lib/utils";
import { dropIn, PANEL_SPRING, PAPER_SWATCHES, PanelHeader, READER_PANEL, stopNavKeys } from "../components/chrome";
import type { ReadingTheme } from "../lib/types";
import { LAYOUT_OPTIONS } from "./ComicHeader";

interface ComicViewPanelProps {
  view: ComicView;
  paper: ReadingTheme;
  onChange: (patch: Partial<ComicView>) => void;
  onPaperChange: (paper: ReadingTheme) => void;
  onClose: () => void;
}

export function ComicViewPanel({ view, paper, onChange, onPaperChange, onClose }: ComicViewPanelProps) {
  const reduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, onClose, "[data-reader-header]");
  const strip = view.layout === "strip";

  return (
    <motion.div
      ref={ref}
      {...dropIn}
      initial={reduceMotion ? false : dropIn.initial}
      transition={PANEL_SPRING}
      onKeyDown={stopNavKeys}
      className={cn(READER_PANEL, "absolute top-15 right-3 origin-top-right")}
      style={{ maxHeight: "calc(100vh - 128px)" }}
    >
      <PanelHeader title="View" subtitle="Remembered for this series" onClose={onClose} closeLabel="Close view settings" />
      <div className="space-y-4 overflow-y-auto px-4 pb-4">
        <Group title="Layout">
          <SegmentedControl fill size="sm" aria-label="Layout" value={view.layout} onValueChange={(layout) => onChange({ layout })}
            options={LAYOUT_OPTIONS.map(({ value, label }) => ({ value, label }))} />
        </Group>
        {strip ? (
          <Group title="Strip">
            <div className="flex h-8 items-center gap-3">
              <span className="w-12 shrink-0 text-sm text-label">Width</span>
              <Slider className="flex-1" aria-label="Strip width" value={[view.stripWidth]} {...STRIP_WIDTH} onValueChange={([stripWidth]) => onChange({ stripWidth })} />
              <span className="w-10 shrink-0 text-right text-2xs tabular-nums text-label-secondary">{view.stripWidth}%</span>
            </div>
            <Toggle label="Space between pages" checked={view.stripGap} onChange={(stripGap) => onChange({ stripGap })} />
          </Group>
        ) : (
          <>
            <Group title="Reading direction">
              <SegmentedControl fill size="sm" aria-label="Reading direction" value={view.direction} onValueChange={(direction) => onChange({ direction })}
                options={[{ value: "ltr", label: "Left to right" }, { value: "rtl", label: "Right to left" }]} />
            </Group>
            <Group title="Fit">
              <SegmentedControl fill size="sm" aria-label="Fit" value={view.fit} onValueChange={(fit) => onChange({ fit })}
                options={[{ value: "page", label: "Page" }, { value: "width", label: "Width" }, { value: "height", label: "Height" }, { value: "original", label: "Actual" }]} />
            </Group>
            {view.layout === "double" && (
              <Toggle label="Cover on its own" hint="Turn off if facing pages don’t line up" checked={view.coverAlone} onChange={(coverAlone) => onChange({ coverAlone })} />
            )}
          </>
        )}
        <Group title="Page colour">
          <div role="radiogroup" aria-label="Page colour" className="flex items-center gap-3 px-1 py-1">
            {PAPER_SWATCHES.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={paper === s.id} aria-label={s.label} title={s.label} onClick={() => onPaperChange(s.id)}
                className={cn("focus-ring pressable size-7 rounded-full", paper === s.id ? "ring-2 ring-brand" : "hairline")} style={{ backgroundColor: s.paper }} />
            ))}
          </div>
        </Group>
      </div>
    </motion.div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-section">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-sm text-label">{label}</div>
        {hint && <div className="text-xs text-label-secondary">{hint}</div>}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}
