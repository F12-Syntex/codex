"use client";

/** Text and page: paper, typeface, layout, reading aids and how the page moves. A column of its own. */

import { Switch } from "@/components/ui/switch";
import { NumberStepper } from "@/components/ui/number-stepper";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";
import { ALL_FONTS } from "../lib/constants";
import { PAPERS } from "../lib/papers";
import type { ReaderSettings, ReadingTheme } from "../lib/types";
import { CHOSEN, ReadingAids, TextPresets, TypographyRows } from "./ComfortSettings";
import { MAX_TEXT, MIN_TEXT } from "./frame/ToolBar";
import { RightColumn } from "./frame/bits";
import { SettingRow } from "./SettingRow";
import { SliderRow } from "./SliderRow";

interface TextSettingsPanelProps {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  /** The paper on screen (while following the app, its light or dark). */
  paper: ReadingTheme;
  autoTurnOn: boolean;
  onAutoTurnChange: (on: boolean) => void;
  onClose: () => void;
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="border-t border-separator py-4 first:border-t-0 first:pt-4">
    <h3 className="mb-2 text-section">{title}</h3>
    {children}
  </section>
);

export function TextSettingsPanel({ settings: s, onChange, paper, autoTurnOn, onAutoTurnChange, onClose }: TextSettingsPanelProps) {
  return (
    <RightColumn title="Text and page" onClose={onClose} closeLabel="Close text and page">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        <Section title="Paper">
          <div role="radiogroup" aria-label="Paper" className="grid grid-cols-5 gap-1.5">
            {PAPERS.map((p) => {
              const on = paper === p.id;
              return (
                <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => onChange({ readingTheme: p.id, paperFollowsApp: false })} className="focus-ring flex flex-col items-center gap-1.5 rounded-lg pb-1">
                  <span
                    className={cn("grid h-11 w-full place-items-center rounded-lg font-book text-lg font-semibold", on ? "shadow-[inset_0_0_0_2px_var(--accent-brand)]" : "hairline")}
                    style={{ backgroundColor: p.paper, color: p.ink }}
                  >
                    Aa
                  </span>
                  <span className={cn("text-xs font-medium", on ? "text-label" : "text-label-secondary")}>{p.label}</span>
                </button>
              );
            })}
          </div>
          <SettingRow label="Match the app" hint="White or Night, like the library">
            <Switch checked={s.paperFollowsApp} onCheckedChange={(on) => onChange({ paperFollowsApp: on, readingTheme: paper })} aria-label="Match the app" />
          </SettingRow>
        </Section>

        <Section title="Style"><TextPresets settings={s} onChange={onChange} /></Section>

        <Section title="Typeface">
          <SettingRow label="Size">
            <NumberStepper label="Text size" value={s.fontSize} min={MIN_TEXT} max={MAX_TEXT} onValueChange={(fontSize) => onChange({ fontSize })} />
          </SettingRow>
          <div role="radiogroup" aria-label="Typeface" className="mt-1 grid grid-cols-3 gap-1.5">
            {ALL_FONTS.map((f) => {
              const on = f.family === s.fontFamily;
              return (
                <button key={f.name} type="button" role="radio" aria-checked={on} title={f.name} onClick={() => onChange({ fontFamily: f.family })} className={cn("focus-ring flex h-16 flex-col items-center justify-center gap-1 rounded-lg text-label transition-colors duration-150", on ? CHOSEN : "bg-fill-tertiary hover:bg-fill-secondary")}>
                  <span className="text-xl" style={{ fontFamily: f.family }}>Aa</span>
                  <span className="w-full truncate text-center text-2xs text-label-secondary">{f.name}</span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section title="Layout">
          <SliderRow label="Line height" value={s.lineHeight} min={1.2} max={2.2} step={0.1} display={s.lineHeight.toFixed(1)} onChange={(lineHeight) => onChange({ lineHeight })} />
          <SliderRow label="Paragraphs" value={s.paraSpacing} min={0} max={32} step={4} display={`${s.paraSpacing}`} onChange={(paraSpacing) => onChange({ paraSpacing })} />
          <SliderRow label="Margins" value={s.textPadding} min={16} max={96} step={8} display={`${s.textPadding}`} onChange={(textPadding) => onChange({ textPadding })} />
          <SliderRow label="Width" value={s.maxTextWidth} min={480} max={1000} step={20} display={`${s.maxTextWidth}`} onChange={(maxTextWidth) => onChange({ maxTextWidth })} />
          <TypographyRows settings={s} onChange={onChange} />
        </Section>

        <Section title="Reading aids">
          <SettingRow label="Light up where you are" hint="The rest of the page steps back a little">
            <Switch checked={s.lyrics} onCheckedChange={(lyrics) => onChange({ lyrics })} aria-label="Light up where you are" />
          </SettingRow>
          <ReadingAids settings={s} onChange={onChange} autoTurnOn={autoTurnOn} onAutoTurnChange={onAutoTurnChange} />
        </Section>

        <Section title="Moving through the text">
          <SettingRow label="Text moves by">
            <SegmentedControl size="sm" aria-label="Text moves by" value={s.pageFlow} onValueChange={(pageFlow) => onChange({ pageFlow })} options={[{ value: "scroll", label: "Scroll" }, { value: "pages", label: "Pages" }]} />
          </SettingRow>
          <SettingRow label={s.pageFlow === "scroll" ? "Page keys" : "Page turn"}>
            <SegmentedControl size="sm" aria-label="Page turn" value={s.animatedPageTurn ? "slide" : "instant"} onValueChange={(v) => onChange({ animatedPageTurn: v === "slide" })} options={[{ value: "slide", label: "Slide" }, { value: "instant", label: "Instant" }]} />
          </SettingRow>
          <SettingRow label="Focus mode" hint="Only the text. Esc brings the rest back" keys="F">
            <Switch checked={s.immersiveMode} onCheckedChange={(immersiveMode) => onChange({ immersiveMode })} aria-label="Focus mode" />
          </SettingRow>
        </Section>
      </div>
    </RightColumn>
  );
}
