import type { AppearanceMode } from "@/lib/theme";
import { isLightPaper } from "./theme";
import type { ReadingTheme } from "./types";

/**
 * Reading papers. White and Night are the app's own light and dark; the tinted ones replace the
 * page's tokens inside the reading column, so everything on the paper (bar, text, notes) follows.
 * Literal colours are allowed here: a paper is a colour.
 */
const TINTS: Partial<Record<ReadingTheme, { paper: string; ink: string; soft: string }>> = {
  sepia: { paper: "#f4ecd8", ink: "#43321f", soft: "#6f5a45" },
  sage: { paper: "#dfe5da", ink: "#232c25", soft: "#4d5a50" },
  dusk: { paper: "#221c16", ink: "#eadbc2", soft: "#b3a188" },
};

const mix = (ink: string, share: number) => `color-mix(in srgb, ${ink} ${share}%, transparent)`;

/** Token overrides for the reading column; empty for White and Night. */
export function paperTokens(paper: ReadingTheme): React.CSSProperties {
  const t = TINTS[paper];
  if (!t) return {};
  return {
    "--canvas": t.paper,
    "--label": t.ink,
    "--label-secondary": t.soft,
    "--label-tertiary": t.soft,
    "--label-quaternary": mix(t.ink, 45),
    "--separator": mix(t.ink, 14),
    "--separator-strong": mix(t.ink, 26),
    "--fill": mix(t.ink, 17),
    "--fill-secondary": mix(t.ink, 11),
    "--fill-tertiary": mix(t.ink, 8),
    "--fill-quaternary": mix(t.ink, 5),
    "--bg-surface": `color-mix(in srgb, ${t.ink} 5%, ${t.paper})`,
    "--bg-elevated": `color-mix(in srgb, ${t.ink} 10%, ${t.paper})`,
    "--bg-inset": `color-mix(in srgb, ${t.ink} 6%, ${t.paper})`,
  } as React.CSSProperties;
}

export const paperAppearance = (paper: ReadingTheme): AppearanceMode => (isLightPaper(paper) ? "light" : "dark");

/** The light/dark switch keeps the character of the paper: Sepia and Dusk are a pair. */
const OTHER_SIDE: Record<ReadingTheme, ReadingTheme> = { light: "dark", dark: "light", sepia: "dusk", dusk: "sepia", sage: "dusk" };
export const flippedPaper = (paper: ReadingTheme): ReadingTheme => OTHER_SIDE[paper];

/** For the picker. */
export const PAPERS: { id: ReadingTheme; label: string; paper: string; ink: string }[] = [
  { id: "light", label: "White", paper: "#ffffff", ink: "#18171b" },
  { id: "sepia", label: "Sepia", paper: "#f4ecd8", ink: "#43321f" },
  { id: "sage", label: "Sage", paper: "#dfe5da", ink: "#232c25" },
  { id: "dusk", label: "Dusk", paper: "#221c16", ink: "#eadbc2" },
  { id: "dark", label: "Night", paper: "#121114", ink: "#f6f4f7" },
];
