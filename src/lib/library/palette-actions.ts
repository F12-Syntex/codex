import type { LucideIcon } from "lucide-react";

export type PaletteGroup = "Actions" | "Go to" | "Appearance";

/** One command in the Ctrl+K palette. */
export interface PaletteAction {
  id: string;
  /** May depend on what is typed, e.g. (q) => `Search inside books for “${q}”`. */
  title: string | ((query: string) => string);
  group: PaletteGroup;
  icon: LucideIcon;
  /** Extra words that find it ("night" for Dark). */
  keywords?: string;
  /** Colour dot instead of the icon. */
  swatch?: string;
  /** Shown beside it, "Ctrl+I" style. */
  shortcut?: string;
  /** The current choice, marked with a check. */
  active?: boolean;
  /** Listed before anything is typed. */
  suggested?: boolean;
  /** Listed for every non-empty query, whatever it says. */
  anyQuery?: boolean;
  /** Receives the typed text. */
  run: (query: string) => void;
}

export const actionTitle = (a: PaletteAction, query: string) => (typeof a.title === "function" ? a.title(query) : a.title);
