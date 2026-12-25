/** The names readers see for the kinds of style a book can have. */

const LABELS: Record<string, string> = {
  stat: "Stats",
  badge: "Badges",
  dialogue: "Dialogue",
  item: "Items",
  system: "System messages",
  effect: "Effects",
};

/** Kinds the AI makes up itself keep their own name. */
export const categoryLabel = (id: string) => LABELS[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
