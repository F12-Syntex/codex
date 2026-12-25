"use client";

/**
 * useChapterPipeline(filePath, chapterIndex) — the reader's single source of rendered text
 * (owner: WS-C). Mounted by the reader since Phase 2c; the logic lives in the framework-free
 * controller `electron/shared/pipeline/controller.ts` (electron/pipeline-controller.test.ts).
 *
 * It loads `book:outline` and the open chapter (sanitized, ParaId-anchored), its artifacts
 * (`chapters:artifacts`), the lexicon and the frontier-gated entity index, builds the
 * `RenderedChapter` with the fixed layer order, and refreshes on `ai:event`s.
 *
 *   const { status, chapter, source, book, layers } = useChapterPipeline(filePath, chapterIndex, {
 *     showRewrite: prefs.rewrite !== "off", showFormat: prefs.formatting, annotations, blocks,
 *   });
 *   chapter.visible.map(i => chapter.paras[i])   // page: html (+ marker), speed reader: text,
 *                                                // TTS: speech.text / speech.tokens[j].domWord
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BookOutline, EntityMatcher, SourceChapter } from "@shared/pipeline/types";
import type { EntityIndexItem } from "@shared/knowledge/types";
import {
  createChapterPipeline,
  type ChapterPipeline,
  type ChapterPipelineOptions,
  type ChapterPipelineSources,
  type ChapterPipelineState,
} from "@shared/pipeline/controller";
import { rpc } from "@/lib/ai/rpc";
import { onAnyAIEvent } from "@/lib/ai/events";
import { book as bookRpc } from "@/lib/book/bridge";
import { getLexicon } from "@/lib/book/lexicon";

/** Chapters kept per book, so turning back and forth never waits. */
const KEEP_CHAPTERS = 12;

// The reader shows one book: its outline and the chapters around the open one. Never the whole text,
// which for a long novel takes the window about half a second to receive.
let bookCache: { filePath: string; promise: Promise<BookOutline>; chapters: Map<number, Promise<SourceChapter>> } | null = null;

function getBookCached(filePath: string): Promise<BookOutline> {
  if (bookCache?.filePath === filePath) return bookCache.promise;
  const promise = bookRpc.outline(filePath);
  bookCache = { filePath, promise, chapters: new Map() };
  promise.catch(() => {
    if (bookCache?.promise === promise) bookCache = null;
  });
  return promise;
}

/** One chapter's source text. */
export function getChapterCached(filePath: string, index: number): Promise<SourceChapter> {
  void getBookCached(filePath).catch(() => undefined); // it owns the chapters kept
  const { chapters } = bookCache!;
  const known = chapters.get(index);
  const promise = known ?? bookRpc.chapter(filePath, index);
  chapters.delete(index);
  chapters.set(index, promise); // newest last
  if (!known) promise.catch(() => { if (chapters.get(index) === promise) chapters.delete(index); });
  if (chapters.size > KEEP_CHAPTERS) chapters.delete(chapters.keys().next().value!);
  return promise;
}

/** The open chapter; the ones beside it follow, ready for the next turn. */
async function openChapter(filePath: string, index: number): Promise<SourceChapter> {
  const chapter = await getChapterCached(filePath, index);
  void getBookCached(filePath).then(({ chapters }) => {
    for (const i of [index + 1, index - 1]) if (chapters[i]) getChapterCached(filePath, i).catch(() => undefined);
  }, () => undefined);
  return chapter;
}

export function toEntityMatchers(items: EntityIndexItem[]): EntityMatcher[] {
  return items.map((e) => ({ id: e.id, names: [e.name, ...(e.aliases ?? [])], color: e.color, type: e.type }));
}

/** RPC-backed sources. Exported for tests and for secondary windows that want the same wiring. */
export const rpcPipelineSources: ChapterPipelineSources = {
  getBook: getBookCached,
  getChapter: openChapter,
  getLexicon,
  getArtifacts: (filePath, chapterIndex) => rpc("chapters:artifacts", filePath, chapterIndex),
  getEntities: async (filePath) => toEntityMatchers(await rpc("knowledge:entityIndex", filePath)),
  subscribe: onAnyAIEvent,
  onError: (what, err) => {
    // Artifacts/knowledge may legitimately be unavailable (feature off, handler not registered yet).
    if (what === "book") console.error("[useChapterPipeline] the book could not be read", err);
  },
};

export type UseChapterPipelineOptions = Partial<ChapterPipelineOptions> & {
  /** Override the data sources (tests, alternative hosts). Read once on mount. */
  sources?: ChapterPipelineSources;
};

export type ChapterPipelineResult = ChapterPipelineState & {
  /** Re-fetch one input, e.g. after clearing artifacts. */
  refresh: ChapterPipeline["refresh"];
};

const IDLE: ChapterPipelineState = {
  status: "idle", error: null, filePath: null, chapterIndex: -1, book: null, source: null, chapter: null,
  original: null, artifacts: null, layers: { rewrite: "none", format: "none" },
  lexicon: { version: "", entries: [] },
};

export function useChapterPipeline(
  filePath: string | null | undefined,
  chapterIndex: number,
  options: UseChapterPipelineOptions = {},
): ChapterPipelineResult {
  const { sources, ...opts } = options;
  const [pipeline] = useState(() => createChapterPipeline(sources ?? rpcPipelineSources, opts));

  // attach/detach (not dispose) so StrictMode's mount → unmount → mount keeps working.
  useEffect(() => {
    pipeline.attach();
    return () => pipeline.detach();
  }, [pipeline]);

  useEffect(() => {
    pipeline.setTarget(filePath ?? null, chapterIndex);
  }, [pipeline, filePath, chapterIndex]);

  // Options are compared by identity inside the controller; pass memoised arrays.
  const { showRewrite, showFormat, showGame, entities, withOriginal, annotations, blocks } = opts;
  useEffect(() => {
    const patch: Partial<ChapterPipelineOptions> = {};
    if (showRewrite !== undefined) patch.showRewrite = showRewrite;
    if (showFormat !== undefined) patch.showFormat = showFormat;
    if (showGame !== undefined) patch.showGame = showGame;
    if (entities !== undefined) patch.entities = entities;
    if (withOriginal !== undefined) patch.withOriginal = withOriginal;
    if (annotations !== undefined) patch.annotations = annotations;
    if (blocks !== undefined) patch.blocks = blocks;
    pipeline.setOptions(patch);
  }, [pipeline, showRewrite, showFormat, showGame, entities, withOriginal, annotations, blocks]);

  const state = useSyncExternalStore(pipeline.subscribe, pipeline.getState, () => IDLE);
  return { ...state, refresh: pipeline.refresh };
}
