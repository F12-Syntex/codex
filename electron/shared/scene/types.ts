/**
 * Scene companion contracts: what the reader shows beside the page, derived from the paragraphs
 * on screen plus what the wiki knows at the reader's frontier.
 *
 * PURE: no `electron`, Node or DOM imports.
 *
 * `SceneKnowledge` is the only thing the engine knows about the database. The renderer adapts
 * the reads it has (`knowledge:wiki` per chapter, `knowledge:scene` per page) to it, so schema changes
 * stop at the adapter.
 */

import type { WikiEntryType } from "../knowledge/types";

export interface SceneEntityInfo {
  id: string;
  name: string;
  type: WikiEntryType;
  color: string;
  shortDescription: string;
  significance: number;
  firstAppearance: number;
  /** Last chapter (≤ frontier) it appears in. */
  lastSeen: number;
}

export interface SceneRelationship {
  sourceId: string;
  targetId: string;
  relation: string;
}

export interface SceneArc {
  id: string;
  name: string;
  description: string;
  status: string;
  latestBeat?: string;
}

export interface SceneKnowledge {
  entities: SceneEntityInfo[];
  /** Relationships still in force at the frontier. */
  relationships: SceneRelationship[];
  arcs: SceneArc[];
  /** Main-character stats as last known. */
  stats: { name: string; value: string | null }[];
  /** Summary of the chapter before this one. */
  previousSummary?: string;
  /** Named on this page and first met in this chapter, so not in `entities` yet (analysed chapters). */
  newcomers?: SceneNewcomer[];
  /** Where and when the page's scene happens (analysed chapters). */
  setting?: { location?: string; locationId?: string; time?: string };
}

export interface SceneNewcomer {
  id: string;
  name: string;
  type: WikiEntryType;
  color: string;
  /** What the text up to this page says about them; "" when nothing yet. */
  fact: string;
}

/** One paragraph as rendered: `html` carries `data-wiki-id` spans and `ai-fmt-*` classes. */
export interface ScenePara {
  html: string;
  text: string;
}

export interface SceneInput {
  /** Every visible paragraph of the chapter, in order (hidden ones removed). */
  paras: ScenePara[];
  /** Inclusive range of `paras` on the current page. */
  first: number;
  last: number;
  /** The page is the chapter's first. Not the same as `first === 0`: the page leaves out a leading
   *  paragraph that repeats the title. */
  chapterStart: boolean;
  /** Paragraph being read aloud, as an index into `paras` (-1 = none). */
  active: number;
  chapterIndex: number;
  knowledge: SceneKnowledge | null;
}

export interface SceneCastMember {
  id: string;
  name: string;
  color: string;
  description: string;
  /** Times named on this page. */
  mentions: number;
  speaks: boolean;
  /** Named in the paragraph being read aloud. */
  active: boolean;
  /** Chapters since they last appeared, when that is long enough to be worth saying. */
  awayFor: number | null;
  lastSeen: number;
}

export interface ScenePlace {
  /** null: known only by name, with no wiki entry to open. */
  id: string | null;
  name: string;
  color: string;
  description: string;
  /** False when the place was named earlier in the chapter, not on this page. */
  onPage: boolean;
}

export interface SceneThing {
  id: string;
  name: string;
  type: WikiEntryType;
  color: string;
  description: string;
}

export interface SceneTie {
  sourceId: string;
  targetId: string;
  sourceName: string;
  targetName: string;
  relation: string;
}

export interface SceneStat {
  name: string;
  value: string;
  /** Last known value, when the page shows a different one. */
  previous?: string;
}

export interface SceneTimeCue {
  /** "when": the scene's own time, not a jump. */
  kind: "skip" | "flashback" | "meanwhile" | "when";
  text: string;
}

export type SceneMood = "battle" | "dread" | "sorrow" | "warmth" | "wonder";

export interface SceneModel {
  /** Present on the chapter's first page only. */
  previously: string | null;
  time: SceneTimeCue | null;
  place: ScenePlace | null;
  cast: SceneCastMember[];
  /** People and things the reader meets for the first time in this chapter. */
  newcomers: SceneNewcomer[];
  ties: SceneTie[];
  /** Values shown on the page, or the last known sheet when the page shows a game window. */
  stats: { source: "page" | "known"; rows: SceneStat[] } | null;
  things: SceneThing[];
  threads: SceneArc[];
  /** The wiki was read for this page. Without it, names and the place come from the text alone. */
  hasWiki: boolean;
  /** Names on the page that the wiki doesn't know yet. */
  unknownNames: string[];
  mood: SceneMood | null;
}
