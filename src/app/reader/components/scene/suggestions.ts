/** Questions the visible page suggests, best first. */

import type { AssistantSeed } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import type { SceneModel } from "@shared/scene/types";

export interface Suggestion {
  text: string;
  seed?: AssistantSeed;
}

const MAX = 3;
/** A passage longer than this is more than the question needs. */
const PAGE_CHARS = 3000;

export function suggestionsFor(scene: SceneModel | null, page: { ref: ParaRef; text: string } | null | undefined): Suggestion[] {
  const out: Suggestion[] = [];
  if (page?.text.trim()) out.push({ text: "Explain this page", seed: { selection: { ref: page.ref, text: page.text.slice(0, PAGE_CHARS) } } });
  if (scene) {
    const back = scene.cast.find((c) => c.awayFor !== null);
    if (back) out.push({ text: `Remind me what ${back.name} did last`, seed: { entityId: back.id } });
    const [a, b] = scene.cast;
    if (a && b) out.push({ text: `How do ${a.name} and ${b.name} know each other?` });
    else if (a && a !== back) out.push({ text: `Who is ${a.name}?`, seed: { entityId: a.id } });
    if (scene.things[0]) out.push({ text: `Why does ${scene.things[0].name} matter?`, seed: { entityId: scene.things[0].id } });
    if (scene.unknownNames[0]) out.push({ text: `Who or what is ${scene.unknownNames[0]}?` });
    if (scene.threads[0]) out.push({ text: `What do we know about ${scene.threads[0].name}?` });
  }
  return out.slice(0, MAX);
}
