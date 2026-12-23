"use client";

/** Text settings: one-click presets, fine typography and the reading aids (ruler, auto page turn). */

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { Keys } from "@/components/ui/kbd";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SHORTCUT_REGISTRY } from "@/lib/shortcuts";
import { applyPreset, matchingPreset, TEXT_PRESETS } from "@shared/reader-comfort";
import { AUTO_TURN_MAX_WPM, AUTO_TURN_MIN_WPM } from "@shared/reading-pace";
import type { ReaderSettings } from "../lib/types";
import { LAYOUT_SPRING } from "./chrome";
import { SliderRow } from "./SliderRow";

export interface ComfortSettingsProps {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
}

const keysFor = (id: string) => SHORTCUT_REGISTRY.find((s) => s.id === id)?.keys;

export function TextPresets({ settings, onChange }: ComfortSettingsProps) {
  const reduce = useReducedMotion();
  const active = matchingPreset(settings);
  return (
    <section className="mb-5">
      <h3 className="mb-2.5 text-section">Style</h3>
      <div role="group" aria-label="Text style" className="grid grid-cols-3 gap-1.5">
        {TEXT_PRESETS.map((p) => {
          const on = active === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              title={p.hint}
              onClick={() => onChange(applyPreset(p.id, settings))}
              className={cn(
                "focus-ring pressable relative flex h-16 flex-col items-center justify-center gap-2 rounded-lg px-1 transition-colors duration-150",
                on ? "text-brand" : "bg-fill-quaternary text-label hover:bg-fill-tertiary",
              )}
            >
              {on && (
                <motion.span
                  layoutId="reader-preset-tile"
                  transition={reduce ? { duration: 0 } : LAYOUT_SPRING}
                  className="absolute inset-0 rounded-lg bg-brand/12 ring-1 ring-inset ring-brand/50"
                />
              )}
              {/* The preset's line gaps in miniature. */}
              <span aria-hidden className="relative flex h-5 w-9 flex-col justify-center" style={{ gap: `${(p.style.lineHeight - 1.1) * 6}px` }}>
                {(p.id === "compact" ? [100, 100, 100, 60] : [100, 85, 55]).map((w, i) => (
                  <span key={i} className="h-0.5 rounded-full bg-current opacity-60" style={{ width: `${w}%` }} />
                ))}
              </span>
              <span className={cn("relative text-2xs", on ? "font-medium text-brand" : "text-label-secondary")}>{p.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Continues the panel's "Layout" section. */
export function TypographyRows({ settings, onChange }: ComfortSettingsProps) {
  return (
    <>
      <SliderRow label="Letter gaps" value={settings.letterSpacing} min={0} max={0.15} step={0.01} display={`${Math.round(settings.letterSpacing * 100)}%`} onChange={(letterSpacing) => onChange({ letterSpacing })} />
      <SliderRow label="Word gaps" value={settings.wordSpacing} min={0} max={0.5} step={0.05} display={`${Math.round(settings.wordSpacing * 100)}%`} onChange={(wordSpacing) => onChange({ wordSpacing })} />
      <Row label="Alignment">
        <SegmentedControl
          size="sm"
          aria-label="Alignment"
          value={settings.textAlign}
          onValueChange={(textAlign) => onChange({ textAlign })}
          options={[{ value: "left", label: "Left" }, { value: "justify", label: "Justified" }]}
        />
      </Row>
      <Row label="New paragraphs">
        <SegmentedControl
          size="sm"
          aria-label="New paragraphs"
          value={settings.paraIndent}
          onValueChange={(paraIndent) => onChange({ paraIndent })}
          options={[{ value: "indent", label: "Indented" }, { value: "none", label: "Flush" }]}
        />
      </Row>
      <Row label="Hyphenation" hint="Break long English words at line ends">
        <Switch checked={settings.hyphenate} onCheckedChange={(hyphenate) => onChange({ hyphenate })} aria-label="Hyphenation" />
      </Row>
      <Row label="Game elements" hint="Show stat screens, quests and level-ups as cards">
        <Switch checked={settings.gameElements} onCheckedChange={(gameElements) => onChange({ gameElements })} aria-label="Game elements" />
      </Row>
    </>
  );
}

export function ReadingAids({ settings, onChange, autoTurnOn, onAutoTurnChange }: ComfortSettingsProps & {
  autoTurnOn: boolean;
  onAutoTurnChange: (on: boolean) => void;
}) {
  return (
    <section className="space-y-1">
      <h3 className="mb-2 text-section">Reading aids</h3>
      <Row label="Reading ruler" hint="Keeps your line clear. Move it with the pointer or ↑ ↓" keys={keysFor("reader-ruler")}>
        <Switch checked={settings.rulerOn} onCheckedChange={(rulerOn) => onChange({ rulerOn })} aria-label="Reading ruler" />
      </Row>
      {settings.rulerOn && (
        <>
          <SliderRow label="Height" value={settings.rulerLines} min={1} max={6} step={1} display={settings.rulerLines === 1 ? "1 line" : `${settings.rulerLines} lines`} onChange={(rulerLines) => onChange({ rulerLines })} />
          <SliderRow label="Dim the rest" value={settings.rulerDim} min={20} max={95} step={5} display={`${settings.rulerDim}%`} onChange={(rulerDim) => onChange({ rulerDim })} />
        </>
      )}
      <Row label="Auto page turn" hint="Starts when you close this panel" keys={keysFor("reader-auto-turn")}>
        <Switch checked={autoTurnOn} onCheckedChange={onAutoTurnChange} aria-label="Auto page turn" />
      </Row>
      <SliderRow label="Turn speed" value={settings.autoTurnWpm} min={AUTO_TURN_MIN_WPM} max={AUTO_TURN_MAX_WPM} step={10} display={`${settings.autoTurnWpm} wpm`} onChange={(autoTurnWpm) => onChange({ autoTurnWpm })} />
    </section>
  );
}

function Row({ label, hint, keys, children }: { label: string; hint?: string; keys?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm text-label">
          {label}
          {keys && <Keys keys={keys} />}
        </div>
        {hint && <div className="text-2xs text-label-secondary">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
