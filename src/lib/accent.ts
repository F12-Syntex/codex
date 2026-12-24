/** Accents. Each has a value for dark and one for light, in `globals.css` (`[data-accent]`). */
export type AccentId =
  | "studio" | "crimson" | "rose" | "pink" | "orange" | "amber" | "lime"
  | "emerald" | "teal" | "cyan" | "blue" | "indigo" | "violet"
  | "custom";

export interface AccentOption {
  id: AccentId;
  label: string;
  /** Colour of the picker's dot. */
  swatch: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  { id: "studio", label: "Studio", swatch: "#ff5a78" },
  { id: "crimson", label: "Red", swatch: "#ff6b5e" },
  { id: "rose", label: "Rose", swatch: "#ff8fa5" },
  { id: "pink", label: "Pink", swatch: "#ff74b8" },
  { id: "orange", label: "Orange", swatch: "#ff9d45" },
  { id: "amber", label: "Yellow", swatch: "#ffc64d" },
  { id: "lime", label: "Lime", swatch: "#b4e35a" },
  { id: "emerald", label: "Green", swatch: "#55d68a" },
  { id: "teal", label: "Teal", swatch: "#4fd0c4" },
  { id: "cyan", label: "Cyan", swatch: "#66cdf5" },
  { id: "blue", label: "Blue", swatch: "#6aa8ff" },
  { id: "indigo", label: "Indigo", swatch: "#9a96ff" },
  { id: "violet", label: "Purple", swatch: "#c794ff" },
];
