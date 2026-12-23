import { THEMES } from "./constants";
import type { ReadingTheme, ThemeClasses } from "./types";

export function getThemeClasses(theme: ReadingTheme): ThemeClasses {
  return THEMES[theme] ?? THEMES.dark;
}

/** The paper each theme is a shade of: picks the app's light/dark chrome (`isLightPaper`) and the
 *  AI-formatting palette (`[data-reading-theme]` in `@/lib/ai-formatting-css`). */
const PAPER_BASE: Record<ReadingTheme, "dark" | "light" | "sepia"> = {
  dark: "dark", dusk: "dark", light: "light", sage: "light", sepia: "sepia",
};

export const paperBase = (theme: ReadingTheme) => PAPER_BASE[theme] ?? "dark";
export const isLightPaper = (theme: ReadingTheme) => paperBase(theme) !== "dark";
