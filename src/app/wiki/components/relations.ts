/** Who is connected to whom, and what kind of connection it is. */

import type { WikiEntryListItem, WikiRelationshipItem } from "@shared/knowledge/types";

export type Tone = "warm" | "tense" | "plain";

const GROUPS: { label: string; match: RegExp; tone: Tone }[] = [
  { label: "Allies and friends", match: /ally|friend|companion|comrade|partner|trusted/i, tone: "warm" },
  { label: "Family", match: /family|father|mother|brother|sister|parent|child|\bson\b|daughter|spouse|husband|wife|sibling|relative|\bkin\b|\bpet\b/i, tone: "warm" },
  { label: "Rivals and enemies", match: /enemy|rival|antagonist|opponent|adversary|nemesis|hostile/i, tone: "tense" },
  { label: "Mentors and students", match: /mentor|student|teacher|master|apprentice|disciple|pupil|guide/i, tone: "plain" },
  { label: "Other", match: /.*/, tone: "plain" },
];
const groupOf = (relation: string) => GROUPS.find((g) => g.match.test(relation)) ?? GROUPS[GROUPS.length - 1];
export const toneOf = (relation: string): Tone => groupOf(relation).tone;

export interface Link { entry: WikiEntryListItem; relation: string; since: number; description: string }

/** Everyone `id` is connected to, most important first; of several connections to one, the latest. */
export function linksOf(id: string, rels: readonly WikiRelationshipItem[], entries: ReadonlyMap<string, WikiEntryListItem>): Link[] {
  const byOther = new Map<string, Link>();
  for (const r of rels) {
    if (r.sourceId !== id && r.targetId !== id) continue;
    const entry = entries.get(r.sourceId === id ? r.targetId : r.sourceId);
    if (!entry || entry.id === id) continue;
    const known = byOther.get(entry.id);
    if (!known || r.since > known.since) byOther.set(entry.id, { entry, relation: r.relation, since: r.since, description: r.description });
  }
  return [...byOther.values()].sort((a, b) => b.entry.significance - a.entry.significance || b.since - a.since);
}

export function groupLinks(links: readonly Link[]): { label: string; links: Link[] }[] {
  return GROUPS.flatMap((g) => {
    const mine = links.filter((l) => groupOf(l.relation) === g);
    return mine.length ? [{ label: g.label, links: mine }] : [];
  });
}
