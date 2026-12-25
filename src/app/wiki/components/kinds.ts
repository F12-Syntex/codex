/** Kinds of wiki entries as the reader sees them. */

import type { WikiEntryType } from "@shared/knowledge/types";

export const KIND_ORDER: WikiEntryType[] = ["character", "location", "item", "event", "concept"];

export const KINDS: Record<WikiEntryType, { one: string; many: string }> = {
  character: { one: "Character", many: "Characters" },
  location: { one: "Place", many: "Places" },
  item: { one: "Thing", many: "Things" },
  event: { one: "Event", many: "Events" },
  concept: { one: "Idea", many: "Ideas" },
};
