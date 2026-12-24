"use client";

/** Text settings: one-click presets, fine typography and the reading aids (ruler, auto page turn). */

import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SHORTCUT_REGISTRY } from "@/lib/shortcuts";
import { applyPreset, matchingPreset, TEXT_PRESETS } from "@shared/reader-comfort";
import { AUTO_TURN_MAX_WPM, AUTO_TURN_MIN_WPM } from "@shared/reading-pace";
import type { ReaderSettings } from "../lib/types";
import { SettingRow } from "./SettingRow";
import { SliderRow } from "./SliderRow";

export interface ComfortSettingsProps {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
}

/** A chosen tile: an outline in the accent, so its sample keeps its own colours. */
export const CHOSEN = "bg-fill-secondary shadow-[inset_0_0_0_2px_var(--accent-brand)]";

const keysFor = (id: string) => SHORTCUT_REGISTRY.find((s) => s.id === id)?.keys;

export function TextPresets({ settings, onChange }: ComfortSettingsProps) {
  const active = matchingPreset(settings);
  return (
    <div role="group" aria-label="Text style" className="grid grid-cols-3 gap-1.5">
      {TEXT_PRESETS.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={active === p.id}
          title={p.hint}
          onClick={() => onChange(applyPreset(p.id, settings))}
          className={cn("focus-ring flex h-16 flex-col items-center justify-center gap-2 rounded-lg text-label transition-colors duration-150", active === p.id ? CHOSEN : "bg-fill-tertiary hover:bg-fill-secondary")}
        >
          {/* The preset's line gaps in miniature. */}
          <span aria-hidden className="flex h-5 w-9 flex-col justify-center text-label-secondary" style={{ gap: `${(p.style.lineHeight - 1.1) * 6}px` }}>
            {(p.id === "compact" ? [100, 100, 100, 60] : [100, 85, 55]).map((w, i) => (
              <span key={i} className="h-0.5 rounded-full bg-current" style={{ width: `${w}%` }} />
            ))}
          </span>
          <span className="text-2xs font-medium">{p.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Continues the "Layout" section. */
export function TypographyRows({ settings, onChange }: ComfortSettingsProps) {
  return (
    <>
      <SliderRow label="Letter gaps" value={settings.letterSpacing} min={0} max={0.15} step={0.01} display={`${Math.round(settings.letterSpacing * 100)}%`} onChange={(letterSpacing) => onChange({ letterSpacing })} />
      <SliderRow label="Word gaps" value={settings.wordSpacing} min={0} max={0.5} step={0.05} display={`${Math.round(settings.wordSpacing * 100)}%`} onChange={(wordSpacing) => onChange({ wordSpacing })} />
      <SettingRow label="Alignment">
        <SegmentedControl
          size="sm"
          aria-label="Alignment"
          value={settings.textAlign}
          onValueChange={(textAlign) => onChange({ textAlign })}
          options={[{ value: "left", label: "Left" }, { value: "justify", label: "Justified" }]}
        />
      </SettingRow>
      <SettingRow label="New paragraphs">
        <SegmentedControl
          size="sm"
          aria-label="New paragraphs"
          value={settings.paraIndent}
          onValueChange={(paraIndent) => onChange({ paraIndent })}
          options={[{ value: "indent", label: "Indented" }, { value: "none", label: "Flush" }]}
        />
      </SettingRow>
      <SettingRow label="Hyphenation" hint="Break long English words at line ends">
        <Switch checked={settings.hyphenate} onCheckedChange={(hyphenate) => onChange({ hyphenate })} aria-label="Hyphenation" />
      </SettingRow>
    </>
  );
}

export function ReadingAids({ settings, onChange, autoTurnOn, onAutoTurnChange }: ComfortSettingsProps & {
  autoTurnOn: boolean;
  onAutoTurnChange: (on: boolean) => void;
}) {
  return (
    <>
      <SettingRow label="Reading ruler" hint="Keeps your line clear. Move it with the pointer or the up and down arrows" keys={keysFor("reader-ruler")}>
        <Switch checked={settings.rulerOn} onCheckedChange={(rulerOn) => onChange({ rulerOn })} aria-label="Reading ruler" />
      </SettingRow>
      {settings.rulerOn && (
        <>
          <SliderRow label="Height" value={settings.rulerLines} min={1} max={6} step={1} display={settings.rulerLines === 1 ? "1 line" : `${settings.rulerLines} lines`} onChange={(rulerLines) => onChange({ rulerLines })} />
          <SliderRow label="Dim the rest" value={settings.rulerDim} min={20} max={95} step={5} display={`${settings.rulerDim}%`} onChange={(rulerDim) => onChange({ rulerDim })} />
        </>
      )}
      <SettingRow label="Auto page turn" hint="Starts when you close this column" keys={keysFor("reader-auto-turn")}>
        <Switch checked={autoTurnOn} onCheckedChange={onAutoTurnChange} aria-label="Auto page turn" />
      </SettingRow>
      <SliderRow label="Turn speed" value={settings.autoTurnWpm} min={AUTO_TURN_MIN_WPM} max={AUTO_TURN_MAX_WPM} step={10} display={`${settings.autoTurnWpm} wpm`} onChange={(autoTurnWpm) => onChange({ autoTurnWpm })} />
    </>
  );
}
