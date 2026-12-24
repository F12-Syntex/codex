import type { AccentId } from "./accent";

export type AppearanceMode = "dark" | "light";
export type CoverStyle = "rounded" | "sharp";
export type CursorStyle = "default" | "modern" | "classic" | "dark";

export interface ThemeConfig {
  accent: AccentId;
  /** Hex colour for `accent: "custom"`. */
  customAccentColor: string;
  appearance: AppearanceMode;
  coverStyle: CoverStyle;
  cursorStyle: CursorStyle;
  showFormatBadge: boolean;
  /** The design these choices were made in; a theme saved by an earlier one keeps only what still applies. */
  design: "studio";
}

export const DEFAULT_THEME: ThemeConfig = {
  accent: "studio",
  customAccentColor: "#ff5a78",
  appearance: "dark",
  coverStyle: "rounded",
  cursorStyle: "default",
  showFormatBadge: false,
  design: "studio",
};

export const APPEARANCE_OPTIONS: { id: AppearanceMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const HEX = /^#[0-9a-f]{6}$/i;

/** The saved `theme` setting as a full theme. Anything unreadable falls back to the defaults. */
export function readTheme(raw: string | null | undefined): ThemeConfig {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    if (parsed && typeof parsed === "object") saved = parsed as Record<string, unknown>;
  } catch { /* defaults */ }
  const base: ThemeConfig = {
    ...DEFAULT_THEME,
    appearance: saved.appearance === "light" ? "light" : "dark",
    ...(saved.coverStyle === "sharp" ? { coverStyle: "sharp" as const } : {}),
    ...(typeof saved.cursorStyle === "string" ? { cursorStyle: saved.cursorStyle as CursorStyle } : {}),
  };
  if (saved.design !== "studio") return base;
  return {
    ...base,
    ...(typeof saved.accent === "string" ? { accent: saved.accent as AccentId } : {}),
    ...(typeof saved.customAccentColor === "string" && HEX.test(saved.customAccentColor) ? { customAccentColor: saved.customAccentColor } : {}),
    showFormatBadge: saved.showFormatBadge === true,
  };
}
