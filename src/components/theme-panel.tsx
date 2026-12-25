"use client";

/** Appearance choices: light or dark, accent, covers, pointer. Plain rows for Settings. */

import { Check } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { ACCENT_OPTIONS } from "@/lib/accent";
import { APPEARANCE_OPTIONS, type AppearanceMode, type CoverStyle, type CursorStyle } from "@/lib/theme";
import { setTheme, useTheme } from "@/lib/use-app-theme";
import { cn } from "@/lib/utils";

export function ThemePanel() {
  const theme = useTheme();
  const custom = theme.accent === "custom";
  const dot = "focus-ring grid size-7 place-items-center rounded-full transition-transform duration-150 hover:scale-110";
  return (
    <ListGroup title="Appearance">
      <ListRow label="Light or dark">
        <SegmentedControl<AppearanceMode>
          aria-label="Light or dark"
          value={theme.appearance}
          onValueChange={(appearance) => setTheme({ appearance })}
          options={APPEARANCE_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
        />
      </ListRow>
      <ListRow label="Accent">
        <div role="radiogroup" aria-label="Accent" className="flex max-w-60 flex-wrap justify-end gap-1.5">
          {ACCENT_OPTIONS.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={theme.accent === o.id} aria-label={o.label} title={o.label} onClick={() => setTheme({ accent: o.id })} className={dot} style={{ backgroundColor: o.swatch }}>
              {theme.accent === o.id && <Check className="size-4 text-canvas" />}
            </button>
          ))}
          <label className={cn(dot, "relative cursor-pointer overflow-hidden text-2xs font-bold text-label shadow-[inset_0_0_0_1px_var(--separator-strong)]")} title="Your own colour" style={custom ? { backgroundColor: theme.customAccentColor } : undefined}>
            {custom ? <Check className="size-4 text-brand-fg" /> : "+"}
            <input
              type="color"
              aria-label="Your own accent colour"
              value={theme.customAccentColor}
              onChange={(e) => setTheme({ accent: "custom", customAccentColor: e.target.value })}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>
      </ListRow>
      {custom && (
        <ListRow label="Accent code">
          <Input
            key={theme.customAccentColor}
            defaultValue={theme.customAccentColor}
            onChange={(e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setTheme({ customAccentColor: e.target.value }); }}
            className="w-28 font-mono"
            spellCheck={false}
            aria-label="Accent code"
          />
        </ListRow>
      )}
      <ListRow label="Cover corners">
        <SegmentedControl<CoverStyle>
          aria-label="Cover corners"
          value={theme.coverStyle}
          onValueChange={(coverStyle) => setTheme({ coverStyle })}
          options={[{ value: "rounded", label: "Rounded" }, { value: "sharp", label: "Square" }]}
        />
      </ListRow>
      <ListRow label="Show the file type on covers">
        <Switch checked={theme.showFormatBadge} onCheckedChange={(showFormatBadge) => setTheme({ showFormatBadge })} aria-label="Show the file type on covers" />
      </ListRow>
      <ListRow label="Pointer">
        <SegmentedControl<CursorStyle>
          aria-label="Pointer"
          value={theme.cursorStyle}
          onValueChange={(cursorStyle) => setTheme({ cursorStyle })}
          options={[{ value: "default", label: "System" }, { value: "modern", label: "Modern" }, { value: "classic", label: "Classic" }, { value: "dark", label: "Dark" }]}
        />
      </ListRow>
    </ListGroup>
  );
}
