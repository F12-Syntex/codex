"use client";

/**
 * The scene on the visible page: paragraphs from the rendered chapter + the wiki at the reader's
 * frontier → `SceneModel`. The wiki is read once per chapter (and when its knowledge changes); a
 * small `knowledge:scene` read per page adds who is first met in this chapter and where it happens.
 * The pure engine re-runs at deferred priority so the page turn stays smooth.
 *
 * `toKnowledge` and `withPage` are the only places that know the shape of the database reads.
 */

import { useDeferredValue, useMemo, useState } from "react";
import type { Frontier, SceneRequest, SceneSnapshot, WikiSnapshot } from "@shared/knowledge/types";
import type { Lexicon, RenderedChapter } from "@shared/pipeline/types";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { buildScene, withinFrontier } from "@shared/scene/build";
import type { SceneInput, SceneKnowledge, SceneModel } from "@shared/scene/types";
import { knowledge } from "@/lib/knowledge/bridge";
import { frontierKey, useKnowledgeQuery, useScene } from "@/lib/knowledge/useKnowledge";

function toKnowledge(w: WikiSnapshot, chapterIndex: number, lexicon: Lexicon): SceneKnowledge {
  const t = (s: string) => applyLexiconText(s, lexicon, "display");
  // The nearest earlier chapter with a summary: front matter and skipped chapters have none.
  const before = w.summaries.filter((s) => s.chapter < chapterIndex && s.chapter >= chapterIndex - 2).pop();
  return {
    entities: w.entries.map((e) => ({ ...e, name: t(e.name), shortDescription: t(e.shortDescription) })),
    relationships: w.relationships.filter((r) => r.until === null),
    arcs: w.arcs.map((a) => {
      const beat = a.beats[a.beats.length - 1]?.description;
      return { id: a.id, name: t(a.name), description: t(a.description), status: a.status, ...(beat ? { latestBeat: t(beat) } : {}) };
    }),
    stats: (w.mc?.stats ?? []).filter((s) => s.active).map((s) => ({ name: t(s.name), value: s.value })),
    ...(before ? { previousSummary: t(before.summary) } : {}),
  };
}

/** Adds what the analysed chapter says about this page. `onPage`: ids of the visible paragraphs. */
function withPage(k: SceneKnowledge, s: SceneSnapshot | null, chapterIndex: number, onPage: ReadonlySet<string>, lexicon: Lexicon): SceneKnowledge {
  // The last page's answer stays until the new one arrives: use only what is true of this page.
  if (!s || s.chapterIndex !== chapterIndex) return k;
  const t = (v: string) => applyLexiconText(v, lexicon, "display");
  const newcomers = s.present
    .filter((e) => e.isNew && e.onPage && onPage.has(e.lastParaId))
    .map((e) => ({ id: e.id, name: t(e.name), type: e.type, color: e.color, fact: t(e.facts[0]?.content ?? "") }));
  const { location, locationId, time } = s.scene ?? {};
  return {
    ...k,
    newcomers,
    setting: { ...(location ? { location: t(location) } : {}), ...(locationId ? { locationId } : {}), ...(time ? { time: t(time) } : {}) },
  };
}

export interface SceneCompanionOptions {
  enabled: boolean;
  /** The per-book wiki switch: without it the scene comes from the text alone. */
  useWiki: boolean;
  filePath: string;
  chapter: RenderedChapter | null;
  chapterIndex: number;
  /** Indices into `chapter.paras`. */
  visibleRange: [number, number];
  /** On the chapter's first page. */
  chapterStart: boolean;
  /** Paragraph being read aloud, as an index into `chapter.paras` (-1 = none). */
  activeIndex: number;
  frontier: Frontier | null;
  lexicon: Lexicon;
}

export function useSceneCompanion(o: SceneCompanionOptions): SceneModel | null {
  const { enabled, useWiki, filePath, chapter, chapterIndex, frontier, lexicon, activeIndex, chapterStart } = o;
  const [first, last] = o.visibleRange;

  // Re-reading an early chapter shows people as they were then, not as they are now.
  const at = useMemo<Frontier | null>(
    () => frontier && (frontier.mode === "off" ? frontier : { chapterIndex: Math.min(frontier.chapterIndex, chapterIndex), mode: frontier.mode }),
    [frontier, chapterIndex],
  );
  const wikiOn = enabled && useWiki && !!at;
  // `frontier` events fire on every page turn; only the chapter part changes what we read.
  // Query deps are compared by identity, so this has to be the string key and not the object.
  const { data } = useKnowledgeQuery(filePath, () => knowledge.wiki(filePath, at ?? undefined), [frontierKey(at)], { enabled: wikiOn, onFrontier: false });

  // Keep the last read while the next chapter's loads, so the cards don't blink. Going back, or
  // turning spoiler protection on, drops it: it knows more than the reader should see.
  const [kept, setKept] = useState<WikiSnapshot | null>(null);
  if (data && data !== kept) setKept(data);
  const wiki = wikiOn && at && kept?.filePath === filePath && withinFrontier(kept.frontier, at) ? kept : null;
  const known = useMemo(() => (wiki ? toKnowledge(wiki, chapterIndex, lexicon) : null), [wiki, chapterIndex, lexicon]);

  const paraId = chapter?.paras[first]?.id;
  const endParaId = chapter?.paras[Math.min(last, (chapter?.paras.length ?? 0) - 1)]?.id;
  const pageReq = useMemo<SceneRequest | null>(
    () => (wikiOn && at && paraId && endParaId ? { chapterIndex, paraId, endParaId, frontier: at } : null),
    [wikiOn, at, chapterIndex, paraId, endParaId],
  );
  const { data: page } = useScene(filePath, pageReq);
  const pageKnown = useMemo(() => {
    if (!known || !chapter) return known;
    return withPage(known, page, chapterIndex, new Set(chapter.paras.slice(first, last + 1).map((p) => p.id)), lexicon);
  }, [known, page, chapter, chapterIndex, first, last, lexicon]);

  const visible = useMemo(() => {
    if (!chapter) return null;
    // chapter.paras index → position among visible paragraphs (hidden ones point at the next).
    const position: number[] = [];
    let n = 0;
    for (const p of chapter.paras) position.push(p.hidden ? n : n++);
    return { paras: chapter.paras.filter((p) => !p.hidden), position };
  }, [chapter]);

  const input = useMemo<SceneInput | null>(() => {
    if (!enabled || !visible || visible.paras.length === 0) return null;
    const pos = (i: number) => Math.min(visible.position[i] ?? visible.paras.length - 1, visible.paras.length - 1);
    return { paras: visible.paras, first: pos(first), last: pos(last), active: activeIndex >= 0 ? pos(activeIndex) : -1, chapterStart, chapterIndex, knowledge: pageKnown };
  }, [enabled, visible, first, last, activeIndex, chapterStart, chapterIndex, pageKnown]);

  const deferred = useDeferredValue(input);
  return useMemo(() => (deferred ? buildScene(deferred) : null), [deferred]);
}
