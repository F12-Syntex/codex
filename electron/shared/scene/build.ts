/**
 * Page → scene. Everything the companion shows is derived here, in one pure function, so it can be
 * tested without a window and restyled without touching the logic.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import type { Frontier } from "../knowledge/types";
import { decodeEntities } from "../pipeline/html";
import type { SceneCastMember, SceneEntityInfo, SceneInput, SceneKnowledge, SceneModel, ScenePara, ScenePlace, SceneStat, SceneTie } from "./types";
import { findMood, findStats, findTimeCue, findNames, hasGameWindow, speaksIn } from "./text";

/** Someone gone for this many chapters gets a "last seen" reminder. */
export const AWAY_CHAPTERS = 3;

const LIMITS = { cast: 8, ties: 5, things: 5, newcomers: 4, threads: 2, stats: 10 } as const;

export const EMPTY_KNOWLEDGE: SceneKnowledge = { entities: [], relationships: [], arcs: [], stats: [] };

const MENTION_RE = /<span class="wiki-entity[^"]*" data-wiki-id="([^"]*)">([^<]*)/g;

interface Mention {
  id: string;
  text: string;
}

export function mentionsIn(html: string): Mention[] {
  if (!html.includes("data-wiki-id")) return [];
  return Array.from(html.matchAll(MENTION_RE), (m) => ({ id: decodeEntities(m[1]), text: decodeEntities(m[2]) }));
}

/** "in Ashfall", "reached the Ashfall": the text puts someone there, rather than just naming it. */
const AT_RE = /\b(?:in|into|at|to|inside|within|through|reached|entered|across|outside|near|left)\s+(?:the\s+)?$/i;

function findPlace(paras: readonly ScenePara[], first: number, last: number, byId: Map<string, SceneEntityInfo>): ScenePlace | null {
  const isPlace = (m: Mention) => byId.get(m.id)?.type === "location";
  const make = (id: string, onPage: boolean): ScenePlace => {
    const e = byId.get(id)!;
    return { id, name: e.name, color: e.color, description: e.shortDescription, onPage };
  };
  /** The place paragraphs [from, to] put the reader in, if any is named there. */
  const bestIn = (from: number, to: number): string | null => {
    const scores = new Map<string, number>();
    for (let i = from; i <= to; i++) {
      let cursor = 0;
      for (const m of mentionsIn(paras[i].html)) {
        if (!isPlace(m)) continue;
        const at = paras[i].text.indexOf(m.text, cursor);
        if (at >= 0) cursor = at + m.text.length;
        const placed = at >= 0 && AT_RE.test(paras[i].text.slice(Math.max(0, at - 24), at));
        scores.set(m.id, (scores.get(m.id) ?? 0) + (placed ? 3 : 1));
      }
    }
    let best: string | null = null;
    // `>=`: on a tie the later place wins, since that's where the text leaves the reader.
    for (const [id, s] of scores) if (best === null || s >= scores.get(best)!) best = id;
    return best;
  };
  const here = bestIn(first, last);
  if (here) return make(here, true);
  for (let i = first - 1; i >= 0; i--) {
    const earlier = bestIn(i, i);
    if (earlier) return make(earlier, false);
  }
  return null;
}

/** The analysed scene fills in a place the page itself doesn't name. */
function settingPlace(k: SceneKnowledge, byId: Map<string, SceneEntityInfo>): ScenePlace | null {
  const s = k.setting;
  if (!s?.location) return null;
  const e = s.locationId ? byId.get(s.locationId) : undefined;
  return e
    ? { id: e.id, name: e.name, color: e.color, description: e.shortDescription, onPage: true }
    : { id: null, name: s.location, color: "blue", description: "", onPage: true };
}

/** Arcs aren't linked to entities in the reads we have, so match them on the names they mention. */
function findThreads(k: SceneKnowledge, names: readonly string[]) {
  if (names.length === 0) return [];
  return k.arcs
    .filter((a) => a.status !== "resolved" && a.status !== "abandoned")
    .map((arc, order) => {
      const hay = `${arc.name}\n${arc.description}\n${arc.latestBeat ?? ""}`.toLowerCase();
      return { arc, order, hits: names.filter((n) => hay.includes(n.toLowerCase())).length };
    })
    .filter((x) => x.hits > 0)
    // Same relevance: the arc that started later is the one unfolding now.
    .sort((a, b) => b.hits - a.hits || b.order - a.order)
    .slice(0, LIMITS.threads)
    .map((x) => x.arc);
}

const sameValue = (a: string, b: string) => a.replace(/[\s,]/g, "").toLowerCase() === b.replace(/[\s,]/g, "").toLowerCase();

function findStatRows(page: readonly ScenePara[], k: SceneKnowledge): SceneModel["stats"] {
  const shown = findStats(page);
  if (shown.length > 0) {
    const known = new Map(k.stats.map((s) => [s.name.toLowerCase(), s.value]));
    const rows = shown.slice(0, LIMITS.stats).map((s): SceneStat => {
      const prev = known.get(s.name.toLowerCase());
      return prev && !sameValue(prev, s.value) ? { ...s, previous: prev } : s;
    });
    return { source: "page", rows };
  }
  if (!hasGameWindow(page)) return null;
  const rows = k.stats.filter((s): s is SceneStat => !!s.value).slice(0, LIMITS.stats);
  return rows.length ? { source: "known", rows } : null;
}

export function buildScene(input: SceneInput): SceneModel {
  const { paras, active, chapterIndex } = input;
  const k = input.knowledge ?? EMPTY_KNOWLEDGE;
  const last = Math.min(input.last, paras.length - 1);
  const first = Math.max(0, Math.min(input.first, last));
  const page = paras.slice(first, last + 1);
  const byId = new Map(k.entities.map((e) => [e.id, e]));

  // Who and what is named on the page, in reading order.
  const seen = new Map<string, { count: number; speaks: boolean; active: boolean }>();
  page.forEach((p, i) => {
    const names = new Map<string, string[]>();
    for (const m of mentionsIn(p.html)) {
      if (!byId.has(m.id)) continue;
      const s = seen.get(m.id) ?? { count: 0, speaks: false, active: false };
      s.count++;
      if (first + i === active) s.active = true;
      seen.set(m.id, s);
      names.set(m.id, [...(names.get(m.id) ?? []), m.text]);
    }
    for (const [id, list] of names) {
      const s = seen.get(id)!;
      if (!s.speaks && byId.get(id)!.type === "character") s.speaks = speaksIn(p.text, list);
    }
  });

  const cast: SceneCastMember[] = [];
  const things: SceneModel["things"] = [];
  for (const [id, s] of seen) {
    const e = byId.get(id)!;
    if (e.type === "character") {
      const gap = chapterIndex - e.lastSeen;
      cast.push({
        id, name: e.name, color: e.color, description: e.shortDescription,
        mentions: s.count, speaks: s.speaks, active: s.active,
        awayFor: gap >= AWAY_CHAPTERS ? gap : null, lastSeen: e.lastSeen,
      });
    } else if (e.type !== "location") {
      things.push({ id, name: e.name, type: e.type, color: e.color, description: e.shortDescription });
    }
  }
  const weight = (c: SceneCastMember) => c.mentions + (c.speaks ? 2 : 0) + byId.get(c.id)!.significance * 0.5;
  cast.sort((a, b) => weight(b) - weight(a));

  const inCast = new Map(cast.map((c) => [c.id, c.name]));
  const pairs = new Set<string>();
  const ties: SceneTie[] = [];
  for (const r of k.relationships) {
    const a = inCast.get(r.sourceId);
    const b = inCast.get(r.targetId);
    if (!a || !b || r.sourceId === r.targetId) continue;
    // Stored from both ends with the same word ("ally"): one line is enough.
    const key = [r.sourceId, r.targetId].sort().join("\u0000") + r.relation.toLowerCase();
    if (pairs.has(key)) continue;
    pairs.add(key);
    ties.push({ sourceId: r.sourceId, targetId: r.targetId, sourceName: a, targetName: b, relation: r.relation.replace(/[-_]/g, " ") });
  }

  const onPageNames = [...seen.keys()].map((id) => byId.get(id)!.name);
  const named = findPlace(paras, first, last, byId);
  const foundPlace = named?.onPage ? named : settingPlace(k, byId) ?? named;
  const names = findNames(paras, first, last, [
    ...k.entities.map((e) => e.name), ...(k.newcomers ?? []).map((n) => n.name), ...page.flatMap((p) => mentionsIn(p.html).map((m) => m.text)),
  ]);
  const placeName = foundPlace ? null : names.find((n) => n.kind === "place")?.name ?? null;
  const newcomers = (k.newcomers ?? []).filter((n) => !byId.has(n.id)).slice(0, LIMITS.newcomers);
  return {
    previously: input.chapterStart ? k.previousSummary?.trim() || null : null,
    time: findTimeCue(page) ?? (k.setting?.time ? { kind: "when", text: k.setting.time } : null),
    place: foundPlace ?? (placeName ? { id: null, name: placeName, color: "blue", description: "", onPage: true } : null),
    cast: cast.slice(0, LIMITS.cast),
    newcomers,
    ties: ties.slice(0, LIMITS.ties),
    stats: findStatRows(page, k),
    things: things.slice(0, LIMITS.things),
    threads: findThreads(k, onPageNames),
    unknownNames: names.filter((n) => n.name !== placeName).map((n) => n.name),
    hasWiki: input.knowledge !== null,
    mood: findMood(page),
  };
}

/** Whether something read at frontier `have` may be shown to a reader at `want`. */
export function withinFrontier(have: Frontier, want: Frontier): boolean {
  return want.mode === "off" || (have.mode !== "off" && have.chapterIndex <= want.chapterIndex);
}

/** Whether there is anything to show (mood alone isn't a panel). */
export function isSceneEmpty(s: SceneModel): boolean {
  return !s.previously && !s.time && !s.place && !s.stats && s.cast.length === 0 && s.newcomers.length === 0 && s.things.length === 0 && s.threads.length === 0 && s.unknownNames.length === 0;
}
