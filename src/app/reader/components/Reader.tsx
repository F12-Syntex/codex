"use client";

/**
 * The reader (Phase 2c cutover). One source of rendered text and one AI path:
 *
 *   useChapterPipeline  → RenderedChapter (source → rewrite → format → sanitize → lexicon →
 *                         entities ≤ frontier → decorations → page/speech projections)
 *   useChapterArtifacts → orchestrator `ensure` for the chapter (+ prefetch), per-kind status
 *   useBookAIPrefs      → per-book feature switches (AI Tools panel)
 *
 * The page, the speed reader and TTS all read the same RenderedChapter, so they can't disagree;
 * word replacements happen once, in the lexicon layer. Every user anchor (comments, quotes,
 * bookmarks, branch points, read marks) is a ParaRef resolved with `resolveAnchor`, so it stays
 * on its paragraph whichever variant is showing. The reader reports its position as you read,
 * which moves the spoiler frontier the wiki, entity cards and assistant are gated by.
 */

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, useSyncExternalStore } from "react";
import { AnimatePresence } from "motion/react";
import { AlertCircle, Loader2, Quote } from "@/components/icons";
import type { Annotation, ParaId, ParaRef, RenderedChapter } from "@shared/pipeline/types";
import type { EntityIndexItem, WikiEntryType } from "@shared/knowledge/types";
import type { HighlightColor } from "@shared/notes/types";
import type { SpeechClip } from "@shared/speech/types";
import { resolveAnchor } from "@shared/pipeline/build";
import { applyLexicon, applyLexiconText } from "@shared/pipeline/lexicon";
import { buildSpeech } from "@shared/pipeline/speech";
import { getThemeClasses, isLightPaper } from "../lib/theme";
import type { CustomFont } from "../lib/types";
import { useReaderSettings } from "../hooks/useReaderSettings";
import { useAppAppearance } from "@/lib/use-app-theme";
import { navigate, type Route } from "@/lib/shell/nav";
import { isListening } from "@/lib/shell/player";
import { leaveReader, type ReaderSession } from "@/lib/shell/reader-session";
import type { ReadingTheme } from "../lib/types";
import { useBookmarks } from "../hooks/useBookmarks";
import { useTTS, isSpeakable, type TTSItem } from "../hooks/useTTS";
import { useVoiceCast } from "../hooks/useVoiceCast";
import { useTTSMetrics } from "../hooks/useTTSMetrics";
import { useChapterPipeline } from "../hooks/useChapterPipeline";
import { useReaderAnchors } from "../hooks/useReaderAnchors";
import { useSimulateBranch } from "../hooks/useSimulateBranch";
import { highlightAnnotations, useHighlights } from "../hooks/useHighlights";
import { selectedSegments, type SelectedSegment } from "../lib/highlight-selection";
import { authorWords, sourceTextOf } from "@shared/pipeline/source-selection";
import { readingModeInfo, type ReadingMode } from "@shared/pipeline/reading-modes";
import { ReadingModePanel } from "./ReadingModePanel";
import { ReaderNotes } from "./notes/ReaderNotes";
import { markAt, type MarkTarget } from "./notes/highlight-marks";
import { useReadingPosition } from "../hooks/useReadingPosition";
import { useReadingPace } from "../hooks/useReadingPace";
import { useAutoPageTurn } from "../hooks/useAutoPageTurn";
import { useReaderShortcuts } from "../hooks/useReaderShortcuts";
import { AutoTurnControl } from "./AutoTurnControl";
import { useNavHistory } from "../hooks/useNavHistory";
import { useBookNavigation, type JumpExtra } from "../hooks/useBookNavigation";
import { NavigationLayer } from "./navigate/NavigationLayer";
import { useReadingClock } from "../hooks/useReadingClock";
import { useSceneCompanion } from "../hooks/useSceneCompanion";
import { ReaderHeader } from "./ReaderHeader";
import { FOOTER_HEIGHT, ReaderFooter } from "./ReaderFooter";
import { TOCSidebar } from "./TOCSidebar";
import { TTSPanel } from "./TTSPanel";
import { TextSettingsPanel } from "./TextSettingsPanel";
import { BookTableOfContents, isTOCChapter } from "./BookTableOfContents";
import { TextContent, type ReaderComment, type Typography } from "./TextContent";
import { SpeedReaderView } from "./SpeedReaderView";
import { EntityCard } from "./EntityCard";
import { EntityContextMenu } from "./EntityContextMenu";
import { RecapSheet } from "./RecapSheet";
import { modalOpen, spaceActivates } from "@/lib/shortcuts";
import { ReaderCompanions, type CompanionView } from "@/components/companion/ReaderCompanions";
import { QUIZ_MIN_CHARS } from "@shared/assistant/types";
import { AIToolsPanel, BulkDock } from "./ai-tools";
import { SceneAmbience, SceneCards, SceneFocus, ScenePanel, SceneStrip, sceneCardWidth, type SceneActions } from "./scene";
import { AssistantLauncher, DefinePopover } from "@/components/assistant";
import { openAssistant } from "@/lib/assistant/open";
import { createSelectionActions, type SelectionPayload } from "@/lib/assistant/selection";
import { useBookAIPrefs, useChapterArtifacts, useChapterTitles } from "@/lib/ai/chapters";
import { useAISettings } from "@/lib/ai/useAISettings";
import { hasRpc, rpc } from "@/lib/ai/rpc";
import { onAIEvent } from "@/lib/ai/events";
import { knowledge } from "@/lib/knowledge/bridge";
import { useEntityIndex, useFrontier } from "@/lib/knowledge/useKnowledge";
import { buildChapterLabels, fmtCh, type ChapterLabels } from "@/lib/chapter-labels";
import { bookProgress } from "@/lib/reading-progress";
import { chunkParagraphs } from "@/lib/speed-reader-engine";

/** Side panels float over the page; the text column never reflows when one opens, so the
 *  page count and the line you were reading stay put. The right edge is ONE inspector slot
 *  (§13.11): AI Tools and the Assistant take turns in it, never both. */

type Rect = { top: number; left: number; bottom: number; right: number; width: number; height: number };
const rectOf = (r: { x: number; y: number; width: number; height: number }): Rect => ({
  top: r.y, left: r.x, bottom: r.y + r.height, right: r.x + r.width, width: r.width, height: r.height,
});

interface EntityCardState {
  entityId: string | null;
  name?: string;
  rect: Rect | DOMRect;
  /** Paragraph the entity was clicked in (branch point for "Simulate"). */
  paraIndex?: number;
}

interface ReaderProps {
  session: ReaderSession;
}

/** Go to a page of the app; the book goes on in the player bar when it is reading aloud. */
function leaveTo(route: Route) {
  navigate(route);
  leaveReader(isListening());
}

const NO_ANNOTATIONS: Annotation[] = [];
const NO_ENTITIES: EntityIndexItem[] = [];

/** Below this the pinned Scene panel would squeeze the text: it goes back to floating. */
const PIN_QUERY = "(min-width: 1000px)";
const subscribePin = (cb: () => void) => {
  const mq = window.matchMedia(PIN_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export function Reader({ session }: ReaderProps) {
  const { filePath, title, author } = session.book;
  const initialReveal = session.reveal;
  const [chapterLabels, setChapterLabels] = useState<ChapterLabels>({});
  const [currentChapter, setCurrentChapter] = useState(0);
  const [customFonts] = useState<CustomFont[]>([]);

  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  /** Chapter whose page count `totalPages` was measured for (-1 = not measured since the change). */
  const [measuredChapter, setMeasuredChapter] = useState(-1);
  const [visibleRange, setVisibleRange] = useState<[number, number]>([0, 0]);
  const [showTOC, setShowTOC] = useState(false);
  const [showTTS, setShowTTS] = useState(false);
  const [showTextSettings, setShowTextSettings] = useState(false);
  const [showAI, setShowAI] = useState(false);
  const [showReadingMode, setShowReadingMode] = useState(false);
  /** The reader went back to the author's text without switching the mode off. */
  const [peekOriginal, setPeekOriginal] = useState(false);
  const [showScene, setShowScene] = useState(false);
  /** A companion pill (check-in, series catch-up, way back) holds the bottom-left slot. */
  const [offerShown, setOfferShown] = useState(false);
  const [sceneFocus, setSceneFocus] = useState<string | null>(null);
  /** Free space beside the text block (TextContent reports it). */
  const [gutter, setGutter] = useState(0);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [showNotebook, setShowNotebook] = useState(false);
  const [markTarget, setMarkTarget] = useState<MarkTarget | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [immersiveVisible, setImmersiveVisible] = useState(true);
  const [reveal, setReveal] = useState<({ chapterIndex: number; paraId: ParaId; mark?: string } & JumpExtra) | null>(null);

  // Popovers over the text
  const [entityCard, setEntityCard] = useState<EntityCardState | null>(null);
  const [entityMenu, setEntityMenu] = useState<{ entity: EntityIndexItem; x: number; y: number; paraIndex: number } | null>(null);
  const [define, setDefine] = useState<SelectionPayload | null>(null);
  const [companion, setCompanion] = useState<CompanionView | null>(null);
  const [companionOpen, setCompanionOpen] = useState(false);

  // Quote toast
  const [quoteToastVisible, setQuoteToastVisible] = useState(false);
  const quoteToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Speed Reader state
  const [speedReaderActive, setSpeedReaderActive] = useState(false);
  const [srChunkParaIndex, setSrChunkParaIndex] = useState(-1);
  const [srChunkText, setSrChunkText] = useState("");
  const [srChunkOffset, setSrChunkOffset] = useState(0);

  const immersiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [autoPlayChapter, setAutoPlayChapter] = useState<number | null>(null);
  const [showBranchList, setShowBranchList] = useState(false);
  /** Recap asked for from Read Aloud. Each opening is a new sheet, up to the latest page. */
  const [spokenRecap, setSpokenRecap] = useState({ id: 0, open: false });

  const { settings, updateSetting, updateSettings, isLoaded } = useReaderSettings();
  // The paper on screen: the library's appearance while "Match app" is on, else the chosen paper.
  const appAppearance = useAppAppearance();
  const paper: ReadingTheme = settings.paperFollowsApp ? appAppearance : settings.readingTheme;
  const theme = getThemeClasses(paper);

  // ── AI: per-book prefs, chapter artifacts (orchestrator ensure), settings ──────────
  const { prefs, setPrefs } = useBookAIPrefs(filePath);
  const readingMode: ReadingMode = prefs?.rewrite ?? "off";
  const { settings: aiSettings } = useAISettings();
  const readAloudOriginal = aiSettings?.readAloud === "original";
  const anchorsState = useReaderAnchors(filePath);
  const { anchors, comments: userComments, readMarks } = anchorsState;

  // Pipeline inputs. Saved quotes are highlighted where they are, in any variant.
  const [pipelineChapterId, setPipelineChapterId] = useState<string | null>(null);
  const quoteAnnotations = useMemo<Annotation[]>(() => {
    const out: Annotation[] = [];
    for (const a of anchors) {
      if (a.kind !== "quote" || a.chapterId !== pipelineChapterId || !a.quote) continue;
      out.push({ kind: "highlight", paraId: a.paraId, quote: a.quote, id: `q${a.refId}`, tone: "quote" });
    }
    return out.length ? out : NO_ANNOTATIONS;
  }, [anchors, pipelineChapterId]);
  // The reader's own coloured highlights go through the same layer.
  const highlights = useHighlights(filePath);
  const pageAnnotations = useMemo(
    () => highlightAnnotations(quoteAnnotations, highlights.items, pipelineChapterId),
    [quoteAnnotations, highlights.items, pipelineChapterId],
  );

  const pipeline = useChapterPipeline(filePath, currentChapter, {
    showRewrite: readingMode !== "off" && !peekOriginal,
    showFormat: !!prefs?.formatting,
    showGame: settings.gameElements,
    entities: !!prefs?.knowledge,
    withOriginal: readAloudOriginal,
    annotations: pageAnnotations,
  });
  const { book, lexicon } = pipeline;
  const chapters = useMemo(() => book?.chapters ?? [], [book]);
  const totalChapters = chapters.length;
  const ready = pipeline.chapterIndex === currentChapter && pipeline.status === "ready";
  const chapter: RenderedChapter | null = ready ? pipeline.chapter : null;
  const chapterId = ready ? pipeline.source?.id ?? null : null;
  const isImageBook = book?.isImageBook ?? false;
  const isLoading = !book && pipeline.status !== "error";

  useEffect(() => {
    if (chapterId) setPipelineChapterId(chapterId);
  }, [chapterId]);

  // Queue this chapter's AI work (and prefetch the next) through the orchestrator.
  const chapterAI = useChapterArtifacts(filePath, currentChapter, { ensure: true, totalChapters: totalChapters || undefined });

  // Prefs decide which layers `chapters:artifacts` serves: re-read them when prefs change.
  const prefsKey = prefs ? JSON.stringify(prefs) : "";
  const { refresh: refreshPipeline } = pipeline;
  useEffect(() => {
    if (prefsKey) refreshPipeline("artifacts");
  }, [prefsKey, refreshPipeline]);

  const aiTitles = useChapterTitles(filePath);
  const displayTitles = useMemo(() => {
    const out: Record<number, string> = {};
    for (const [i, t] of Object.entries(aiTitles)) out[Number(i)] = applyLexiconText(t, lexicon, "display");
    return out;
  }, [aiTitles, lexicon]);

  const rawChapterTitle = chapters[currentChapter]?.title ?? `Chapter ${currentChapter + 1}`;
  const aiTitle = pipeline.chapterIndex === currentChapter ? pipeline.artifacts?.title : undefined;
  // AI output shown to the user passes through the display lexicon too (§4.5 contracts).
  const chapterTitle = applyLexiconText(aiTitle || rawChapterTitle, lexicon, "display");

  const chapterLabel = useCallback((i: number) => `Ch. ${fmtCh(i, chapterLabels) ?? i + 1}`, [chapterLabels]);

  // ── Spoiler frontier + entities ≤ frontier ───────────────────────────────────────
  const frontier = useFrontier(filePath);
  const frontierLabel = frontier && frontier.chapterIndex >= 0
    ? `Chapter ${fmtCh(frontier.chapterIndex, chapterLabels) ?? frontier.chapterIndex + 1}`
    : undefined;
  const { data: entityIndex, error: entityError } = useEntityIndex(prefs?.knowledge ? filePath : null);
  const entityById = useMemo(() => new Map((entityIndex ?? []).map((e) => [e.id, e])), [entityIndex]);

  // ── "What if" branches (anchored by ParaRef, stored in main) ─────────────────────
  const sim = useSimulateBranch(filePath, chapter, { chapterIndex: currentChapter });
  const branchHere = !!sim.active && sim.truncateAt !== null;
  const branchLockChapter = sim.active ? sim.active.chapterIndex : null;
  const branchSegmentsHtml = useMemo(
    () => (branchHere ? sim.segments.flatMap((s) => s.paragraphs) : []),
    [branchHere, sim.segments],
  );
  const extraParagraphs = useMemo(() => {
    const segs = branchSegmentsHtml.map((h) => applyLexicon(h, lexicon, "display"));
    if (branchHere && sim.streamText) {
      for (const para of sim.streamText.split(/\n{2,}/)) {
        const t = para.trim();
        if (t) segs.push(`<p>${escapeHtml(applyLexiconText(t, lexicon, "display"))}</p>`);
      }
    }
    return segs;
  }, [branchSegmentsHtml, branchHere, sim.streamText, lexicon]);

  // ── TTS over the speech projection ───────────────────────────────────────────────
  const ttsChapter = readAloudOriginal && pipeline.original ? pipeline.original : chapter;
  const ttsItems = useMemo<TTSItem[]>(() => {
    if (!ttsChapter) return [];
    const out: TTSItem[] = [];
    ttsChapter.paras.forEach((p, i) => {
      if (p.hidden || !p.speech) return;
      if (branchHere && sim.truncateAt !== null && i > sim.truncateAt) return;
      out.push({ id: p.id, index: i, text: p.speech.text, tokens: p.speech.tokens, covers: p.covers });
    });
    branchSegmentsHtml.forEach((h, k) => {
      const sp = buildSpeech(h, lexicon);
      if (sp) out.push({ id: `branch:${sim.active?.id}:${k}`, index: ttsChapter.paras.length + k, text: sp.text, tokens: sp.tokens });
    });
    return out;
  }, [ttsChapter, branchHere, sim.truncateAt, sim.active?.id, branchSegmentsHtml, lexicon]);

  const ttsChapterRef = useRef(ttsChapter);
  ttsChapterRef.current = ttsChapter;
  const resolveTTSIndex = useCallback((id: ParaId, items: TTSItem[]) => {
    const ch = ttsChapterRef.current;
    if (!ch) return -1;
    const r = resolveAnchor(ch, id);
    if (r < 0) return -1;
    const host = ch.paras[r].id;
    return items.findIndex((it) => it.id === host);
  }, []);

  const ttsMetrics = useTTSMetrics();
  const handleChapterChangeRef = useRef<(index: number, opts?: { lastPage?: boolean; via?: "page" | "jump" }) => void>(() => {});

  /** Looking up a passage doesn't move the saved place; reading on from it does. */
  const readerContentRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef({ hold: () => {}, resume: () => {} });

  const reportPosition = useCallback((pos: { chapterIndex: number; paraId?: ParaId; atChapterEnd: boolean; via: "page" | "tts" | "speed" | "jump" }) => {
    if (pos.via === "tts" || pos.via === "speed") savingRef.current.resume();
    if (!filePath || !hasRpc()) return;
    knowledge.reportPosition(filePath, pos).catch(() => undefined);
    if (pos.atChapterEnd && pos.via !== "jump" && pos.chapterIndex >= totalChapters - 1) rpc("library:reading:end", filePath).catch(() => undefined);
  }, [filePath, totalChapters]);

  const markReadAt = useCallback((paraId: ParaId) => {
    const ch = chapter;
    if (!ch || !chapterId || ch.byId[paraId] === undefined) return;
    const idx = ch.byId[paraId];
    anchorsState.markRead(chapterId, paraId, (prev) => (ch.byId[prev] ?? -1) < idx);
  }, [chapter, chapterId, anchorsState]);

  const voicePlanRef = useRef<((item: TTSItem) => SpeechClip[] | null) | null>(null);
  const tts = useTTS({
    items: ttsItems,
    planRef: voicePlanRef,
    resolveIndex: resolveTTSIndex,
    voice: settings.ttsVoice,
    rate: settings.ttsRate,
    pitch: settings.ttsPitch,
    volume: settings.ttsVolume,
    autoAdvance: settings.ttsAutoAdvance,
    onParagraphTiming: (timing) => ttsMetrics.record(timing),
    onParagraphDone: (item) => {
      if (item.id.startsWith("branch:")) return;
      markReadAt(item.id);
      reportPosition({ chapterIndex: currentChapter, paraId: item.id, atChapterEnd: false, via: "tts" });
    },
    onChapterEnd: () => {
      reportPosition({ chapterIndex: currentChapter, atChapterEnd: true, via: "tts" });
      if (currentChapter < totalChapters - 1) {
        const next = currentChapter + 1;
        handleChapterChangeRef.current(next);
        setAutoPlayChapter(next);
      }
    },
  });

  const isTTSActive = tts.state.status !== "idle";

  // Full cast: each character's lines in their own voice.
  const voiceCast = useVoiceCast({
    enabled: settings.ttsFullCast && !isImageBook,
    listening: showTTS || isTTSActive || autoPlayChapter !== null,
    filePath,
    bookTitle: title,
    chapterIndex: currentChapter,
    chapter: ttsChapter,
    fromParagraph: autoPlayChapter !== null ? 0 : visibleRange[0],
    entities: entityIndex ?? (!prefs || (prefs.knowledge && !entityError) ? null : NO_ENTITIES),
    lexicon,
    voices: tts.voices,
    narrator: settings.ttsVoice,
  });
  voicePlanRef.current = voiceCast.plan;

  // Auto-play after chapter change from auto-advance (once the new chapter is built)
  useEffect(() => {
    if (autoPlayChapter !== null && autoPlayChapter === currentChapter && ttsItems.length > 0 && voiceCast.settled) {
      setAutoPlayChapter(null);
      tts.actions.playFrom(0);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlayChapter, currentChapter, ttsItems.length, voiceCast.settled]);

  /** Page index of the paragraph TTS is reading (merged/dropped → the paragraph showing it). */
  const ttsParagraphIndex = useMemo(() => {
    const id = tts.state.currentParaId;
    if (!id || tts.state.status === "idle") return -1;
    if (id.startsWith("branch:")) return tts.state.currentParagraph;
    return chapter ? resolveAnchor(chapter, id) : -1;
  }, [tts.state.currentParaId, tts.state.status, tts.state.currentParagraph, chapter]);
  // Word highlights index the DISPLAYED variant's words; reading the original → paragraph only.
  const ttsWordIndex = ttsChapter === chapter ? tts.activeWordIndex : -1;

  const readMarkIndex = useMemo(() => {
    if (!chapter || !chapterId) return -1;
    const id = readMarks[chapterId];
    return id ? resolveAnchor(chapter, id) : -1;
  }, [chapter, chapterId, readMarks]);

  const ttsProgress = useMemo(() => {
    const total = ttsItems.length;
    const curIdx = tts.state.currentParaId ? ttsItems.findIndex((it) => it.id === tts.state.currentParaId) : -1;
    if (tts.state.status === "idle" || curIdx < 0) return { current: 0, total, estimatedSeconds: 0 };
    let words = 0;
    let speakable = 0;
    for (let i = curIdx; i < ttsItems.length; i++) {
      if (!isSpeakable(ttsItems[i].text)) continue;
      words += ttsItems[i].tokens.length;
      speakable++;
    }
    return { current: curIdx, total, estimatedSeconds: ttsMetrics.estimate(settings.ttsRate, words, speakable) };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttsItems, tts.state.currentParaId, tts.state.status, settings.ttsRate]);

  // ── Bookmarks (ParaRef of the page's first paragraph) ────────────────────────────
  const pageRef = useMemo<ParaRef | null>(() => {
    const p = chapter?.paras[visibleRange[0]];
    return p && chapterId ? { filePath, chapterId, paraId: p.id } : null;
  }, [chapter, chapterId, visibleRange, filePath]);
  const isOnPage = useCallback((a: { chapterId: string; paraId: ParaId }) => {
    if (!chapter || a.chapterId !== chapterId) return false;
    const idx = resolveAnchor(chapter, a.paraId);
    return idx >= visibleRange[0] && idx <= visibleRange[1];
  }, [chapter, chapterId, visibleRange]);
  const bookmarkState = useBookmarks({
    filePath,
    chapterIndex: currentChapter,
    chapterTitle,
    pageRef,
    pageParaIndex: visibleRange[0],
    isOnPage,
    anchors,
    setAnchor: anchorsState.setAnchor,
    deleteAnchor: anchorsState.deleteAnchor,
  });

  // ── Chapter labels (non-story pages unnumbered), stored once per book ───────────
  useEffect(() => {
    if (!book || !filePath) return;
    const toc = book.toc ?? [];
    if (toc.length === 0) return;
    const key = `chapter-labels-v2:${filePath}`;
    window.electronAPI?.getSetting(key).then((existing) => {
      if (existing) {
        try { setChapterLabels(JSON.parse(existing)); } catch { /* ignore */ }
        return;
      }
      const labels = buildChapterLabels(toc);
      if (Object.keys(labels).length > 0) {
        window.electronAPI?.setSetting(key, JSON.stringify(labels));
        setChapterLabels(labels);
      }
    });
  }, [book, filePath]);

  // ── Navigation ───────────────────────────────────────────────────────────────────
  const pendingLastPageRef = useRef(false);
  /** How the reader got to the current position: TOC/bookmark/citation jumps don't move the frontier. */
  const navViaRef = useRef<"page" | "jump">("page");
  const maxPageRef = useRef<{ chapter: number; page: number; total: number }>({ chapter: -1, page: 0, total: 0 });

  // Back/forward: every jump (contents, bookmarks, search, links, citations) leaves its place here.
  const history = useNavHistory();
  const { record: recordJump } = history;

  const handleChapterChange = useCallback((index: number, opts: { lastPage?: boolean; via?: "page" | "jump"; force?: boolean; quiet?: boolean } = {}) => {
    // While a "what if" branch is shown, the story can't continue past the branch chapter.
    if (!opts.force && branchLockChapter !== null && index > branchLockChapter) return;
    if (opts.via === "jump" && !opts.quiet) recordJump();
    tts.actions.stop();
    navViaRef.current = opts.via ?? "page";
    pendingLastPageRef.current = !!opts.lastPage;
    setCurrentPage(0);
    setTotalPages(1);
    setCurrentChapter(index);
    setShowTOC(false);
  }, [tts.actions, branchLockChapter, recordJump]);
  handleChapterChangeRef.current = handleChapterChange;

  const navigateToRef = useCallback((ref: { chapterId: string; paraId: ParaId; mark?: string }, fallbackChapter?: number, force = false, extra: JumpExtra = {}) => {
    const idx = chapters.findIndex((c) => c.id === ref.chapterId);
    const target = idx >= 0 ? idx : fallbackChapter;
    if (target === undefined || target < 0) return;
    // Looking something up keeps the saved place; going back to where one read, or choosing where to read, doesn't.
    if (extra.place ? !extra.place.held : extra.reading) savingRef.current.resume();
    else savingRef.current.hold();
    if (!extra.quiet) recordJump(extra.group);
    if (target !== currentChapter) handleChapterChange(target, { via: "jump", force, quiet: true });
    else navViaRef.current = "jump";
    setReveal({ ...extra, chapterIndex: target, paraId: ref.paraId, mark: ref.mark });
  }, [chapters, currentChapter, handleChapterChange, recordJump]);

  // `book:reveal` from another window (citation chips in Buddy / Wiki): main focused this window.
  useEffect(() => onAIEvent("reveal", (e) => {
    if (e.filePath === filePath) navigateToRef(e.ref);
  }), [filePath, navigateToRef]);

  const revealParaIndex = reveal && reveal.chapterIndex === currentChapter && chapter
    ? resolveAnchor(chapter, reveal.paraId)
    : null;
  const clearReveal = useCallback(() => setReveal(null), []);
  /** Going back lands on the very page left, not where its first paragraph starts. */
  const revealPlace = reveal?.place?.totalPages === totalPages ? reveal.place : null;
  const handlePageRequest = useCallback((p: number) => setCurrentPage(revealPlace?.page ?? p), [revealPlace]);

  // Reading position: restored once per book (a restore is not "reading"), saved as you turn pages,
  // and kept on the same words when the text is laid out anew.
  const { control: position, pageInfo, restored, held, holdSaving, resumeSaving } = useReadingPosition({
    filePath, book, chapter, chapterId, currentChapter, currentPage,
    totalPages: measuredChapter === currentChapter ? totalPages : undefined,
    chapterLabels,
    // Opened by `book:reveal`: land on the cited paragraph, not the saved position.
    skipRestore: !!initialReveal,
    onSkipRestore: () => { if (initialReveal) navigateToRef(initialReveal, undefined, false, { quiet: true }); },
    onRestore: (index, page) => {
      navViaRef.current = "jump";
      pendingLastPageRef.current = false;
      setCurrentChapter(index);
      setCurrentPage(page);
    },
    onReflow: setCurrentPage,
  });

  history.hereRef.current = chapter
    ? { chapterIndex: currentChapter, page: currentPage, totalPages, paraId: isTOCChapter(rawChapterTitle) ? null : chapter.paras[visibleRange[0]]?.id ?? null, held }
    : null;
  useLayoutEffect(() => { savingRef.current = { hold: holdSaving, resume: resumeSaving }; }, [holdSaving, resumeSaving]);
  useEffect(() => {
    if (isTTSActive || speedReaderActive) resumeSaving();
  }, [isTTSActive, speedReaderActive, resumeSaving]);

  // ── Find in book, Go to, notes and links, pictures, Back/Forward ─────────────────
  const navTitleOf = useCallback(
    (i: number) => displayTitles[i] || applyLexiconText(chapters[i]?.title ?? `Chapter ${i + 1}`, lexicon, "display"),
    [displayTitles, chapters, lexicon],
  );
  const nav = useBookNavigation({
    filePath, contentRef: readerContentRef, book, source: ready ? pipeline.source : null, lexicon, history,
    currentChapter, currentPage, visibleRange,
    titleOf: navTitleOf,
    numberOf: useCallback((i: number) => fmtCh(i, chapterLabels), [chapterLabels]),
    revealing: reveal !== null,
    navigate: useCallback((ref, i, extra) => {
      if (sim.active) sim.exit();
      navigateToRef(ref, i, true, extra);
    }, [navigateToRef, sim]),
    openChapter: useCallback((i, extra) => {
      if (sim.active) sim.exit();
      if (extra?.held) holdSaving();
      else resumeSaving();
      handleChapterChange(i, { quiet: extra?.quiet, via: "jump", force: true });
    }, [handleChapterChange, sim, holdSaving, resumeSaving]),
    otherPanelOpen: showTOC || showScene || showTTS || showTextSettings || showReadingMode || showAI || assistantOpen || showNotebook,
    closeOtherPanels: useCallback(() => { setShowTOC(false); setShowScene(false); setShowTTS(false); setShowTextSettings(false); setShowReadingMode(false); setShowAI(false); setShowNotebook(false); }, []),
    suspended: speedReaderActive,
  });
  const { onPageTurn } = nav;

  // Words on the page, and time left at the reader's own pace.
  const attentionElsewhere = showTOC || showScene || showTTS || showTextSettings || showReadingMode || showAI || assistantOpen || showNotebook || showBranchList
    || !!entityCard || !!entityMenu || !!define || !!markTarget
    || companionOpen || nav.findOpen || nav.goToOpen || !!nav.note || !!nav.externalUrl || !!nav.viewer;
  const { pageWords, timeLeft, recordTurn } = useReadingPace({
    book, chapter, currentChapter, pageInfo,
    distracted: attentionElsewhere || isTTSActive || speedReaderActive || !!sim.active,
  });

  // Record page view for reading activity tracking
  const recordPageRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!filePath || !book) return;
    if (recordPageRef.current) clearTimeout(recordPageRef.current);
    recordPageRef.current = setTimeout(() => {
      window.electronAPI?.recordPageView(filePath, title, currentChapter, chapterTitle, currentPage, totalPages, totalChapters);
    }, 1000);
    return () => { if (recordPageRef.current) clearTimeout(recordPageRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChapter, currentPage, filePath, book]);

  // Reading time per day, for the Stats page
  useReadingClock({
    filePath,
    title,
    ready: !!book,
    page: `${currentChapter}:${currentPage}`,
    listening: tts.state.status === "playing",
    activity: speedReaderActive ? `${srChunkParaIndex}:${srChunkOffset}:${srChunkText}` : "",
  });

  // Spoiler safety: report the position as you read (reading_state → frontier). A chapter is
  // finished on its last page, or when 90% of a long chapter's pages were viewed.
  useEffect(() => {
    if (!chapter || !chapterId || speedReaderActive || !restored) return;
    const t = setTimeout(() => {
      const mp = maxPageRef.current;
      // Page numbers only compare within one layout: a new font size starts over from here.
      // Pages jumped to weren't read on the way: they don't count towards the 90%.
      const read = navViaRef.current === "jump" ? 0 : currentPage;
      if (mp.chapter !== currentChapter || mp.total !== totalPages) maxPageRef.current = { chapter: currentChapter, page: read, total: totalPages };
      else if (read > mp.page) mp.page = read;
      const seen = maxPageRef.current.page + 1;
      // Only trust the page count once this chapter was measured: `totalPages` resets to 1 on a
      // chapter change, and a hidden window (rAF suspended) never re-measures, so TTS
      // auto-advance would otherwise report a just-started chapter as finished (QA-P2-10).
      // (The book's own TOC page is not paginated: it is never measured.)
      const measured = measuredChapter === currentChapter || isTOCChapter(rawChapterTitle);
      const atChapterEnd = measured && totalPages > 0 && (currentPage >= totalPages - 1 || (totalPages >= 10 && seen / totalPages >= 0.9));
      const last = chapter.paras[visibleRange[1]];
      reportPosition({ chapterIndex: currentChapter, paraId: last?.id, atChapterEnd, via: navViaRef.current });
    }, 600);
    return () => clearTimeout(t);
  }, [chapter, chapterId, currentChapter, currentPage, totalPages, measuredChapter, rawChapterTitle, visibleRange, speedReaderActive, restored, reportPosition]);

  useEffect(() => window.electronAPI?.onMaximized(setMaximized), []);

  // Immersive mode
  useEffect(() => {
    if (!settings.immersiveMode) { setImmersiveVisible(true); return; }
    const handler = (e: MouseEvent) => {
      if (window.innerHeight - e.clientY < 80) {
        setImmersiveVisible(true);
        if (immersiveTimerRef.current) clearTimeout(immersiveTimerRef.current);
        immersiveTimerRef.current = setTimeout(() => setImmersiveVisible(false), 2500);
      }
    };
    window.addEventListener("mousemove", handler);
    return () => { window.removeEventListener("mousemove", handler); if (immersiveTimerRef.current) clearTimeout(immersiveTimerRef.current); };
  }, [settings.immersiveMode]);

  // Called by TextContent when it measures the real page count (of the chapter it shows).
  const shownChapterRef = useRef(-1);
  shownChapterRef.current = chapter ? currentChapter : -1;
  const handleMeasure = useCallback((measured: number) => {
    setTotalPages(measured);
    setMeasuredChapter(shownChapterRef.current);
    if (pendingLastPageRef.current && measured > 1) {
      pendingLastPageRef.current = false;
      setCurrentPage(measured - 1);
    } else {
      setCurrentPage((prev) => Math.min(prev, measured - 1));
    }
  }, []);

  const advancePage = useCallback(() => {
    resumeSaving();
    onPageTurn();
    if (currentPage < totalPages - 1) {
      navViaRef.current = "page";
      setCurrentPage(currentPage + 1);
    } else if (branchLockChapter === null || currentChapter < branchLockChapter) {
      if (currentChapter < totalChapters - 1) handleChapterChange(currentChapter + 1);
    }
  }, [currentPage, totalPages, currentChapter, totalChapters, handleChapterChange, branchLockChapter, resumeSaving, onPageTurn]);

  const goNextPage = useCallback(() => {
    recordTurn();
    advancePage();
  }, [recordTurn, advancePage]);

  const goPrevPage = useCallback(() => {
    resumeSaving();
    onPageTurn();
    if (currentPage > 0) {
      navViaRef.current = "page";
      setCurrentPage(currentPage - 1);
      return;
    }
    // Scrolled part way down the first page: its top comes before the last chapter.
    const scroller = settings.pageFlow === "scroll" ? document.querySelector(".reader-content") : null;
    if (scroller && scroller.scrollTop > 2) {
      scroller.scrollTo({ top: 0, behavior: settings.animatedPageTurn ? "smooth" : "instant" });
    } else if (currentChapter > 0) {
      handleChapterChange(currentChapter - 1, { lastPage: true });
    }
  }, [currentPage, currentChapter, handleChapterChange, resumeSaving, onPageTurn, settings.pageFlow, settings.animatedPageTurn]);

  // Scrolling flow: the scroll position decides the page.
  const handleScrolled = useCallback((p: number, byHand: boolean) => {
    if (byHand) {
      navViaRef.current = "page";
      resumeSaving();
      if (p !== currentPage) onPageTurn();
    }
    setCurrentPage(p);
  }, [currentPage, resumeSaving, onPageTurn]);
  const handlePastEdge = useCallback((dir: "next" | "prev") => {
    if (sim.active) return;
    if (dir === "next" ? currentChapter >= totalChapters - 1 : currentChapter <= 0) return;
    resumeSaving();
    onPageTurn();
    handleChapterChange(currentChapter + (dir === "next" ? 1 : -1), { lastPage: dir === "prev" });
  }, [sim.active, currentChapter, totalChapters, handleChapterChange, resumeSaving, onPageTurn]);

  // ── Reading aids: ruler and auto page turn ───────────────────────────────────────
  const typography = useMemo<Typography>(() => ({
    letterSpacing: settings.letterSpacing, wordSpacing: settings.wordSpacing, textAlign: settings.textAlign,
    hyphenate: settings.hyphenate, paraIndent: settings.paraIndent,
  }), [settings.letterSpacing, settings.wordSpacing, settings.textAlign, settings.hyphenate, settings.paraIndent]);

  const ruler = useMemo(() => (settings.rulerOn ? {
    lines: settings.rulerLines,
    dim: settings.rulerDim,
    onTurn: (dir: "next" | "prev") => (dir === "next" ? goNextPage() : goPrevPage()),
  } : null), [settings.rulerOn, settings.rulerLines, settings.rulerDim, goNextPage, goPrevPage]);

  const onContentsPage = isTOCChapter(rawChapterTitle);
  const pageMeasured = measuredChapter === currentChapter || onContentsPage;
  const auto = useAutoPageTurn({
    pageKey: !chapter ? null
      : onContentsPage ? `contents:${currentChapter}`
      : pageInfo && pageMeasured ? `${pageInfo.chapterId}:${pageInfo.page}:${pageInfo.start?.paraId}:${pageInfo.start?.offset}` : null,
    words: pageWords ?? 0,
    wpm: settings.autoTurnWpm,
    blocked: attentionElsewhere,
    // End of the book, or a "what if" branch: the story can't go on.
    finished: !!sim.active || (pageMeasured && currentPage >= totalPages - 1 && currentChapter >= totalChapters - 1),
    onTurn: advancePage,
  });
  const { status: autoStatus, stop: stopAutoTurn, toggle: flipAutoTurn, togglePause: pauseAutoTurn } = auto;
  // One thing moves the pages at a time.
  useEffect(() => {
    if (isTTSActive || speedReaderActive) stopAutoTurn();
  }, [isTTSActive, speedReaderActive, stopAutoTurn]);
  const toggleAutoTurn = useCallback(() => {
    if (isImageBook || speedReaderActive) return;
    if (isTTSActive) tts.actions.stop();
    flipAutoTurn();
  }, [isImageBook, speedReaderActive, isTTSActive, tts.actions, flipAutoTurn]);
  const autoTurnInFooter = autoStatus !== "off" && (!settings.immersiveMode || immersiveVisible);

  // ── Reading mode ─────────────────────────────────────────────────────────────────
  const noKey = aiSettings?.hasKey === false;
  const rewriteState = chapterAI.status?.kinds.rewrite ?? null;
  const rewording = pipeline.layers.rewrite !== "applied" && !peekOriginal && !noKey
    && (rewriteState === "missing" || rewriteState === "queued" || rewriteState === "running" || rewriteState === "stale");
  const reworded = pipeline.layers.rewrite === "applied";
  const chooseReadingMode = useCallback((mode: ReadingMode) => {
    setPeekOriginal(false);
    void setPrefs({ rewrite: mode });
  }, [setPrefs]);
  const flipOriginal = useCallback(() => setPeekOriginal((v) => !v), []);

  useReaderShortcuts({
    "reader-original": () => { if (readingMode !== "off" && !isImageBook && !speedReaderActive) flipOriginal(); },
    "reader-ruler": () => { if (!isImageBook) updateSetting("rulerOn", !settings.rulerOn); },
    "reader-auto-turn": toggleAutoTurn,
  });

  const seekPage = useCallback((p: number) => {
    navViaRef.current = "jump";
    resumeSaving();
    setCurrentPage(p);
  }, [resumeSaving]);

  const chooseChapter = useCallback((i: number) => {
    resumeSaving();
    handleChapterChange(i, { via: "jump" });
  }, [handleChapterChange, resumeSaving]);

  const toggleTOC = useCallback(() => { setShowScene(false); setShowTTS(false); setShowTextSettings(false); setShowReadingMode(false); setShowAI(false); setShowTOC(v => !v); }, []);
  const toggleTTS = useCallback(() => { setShowTOC(false); setShowScene(false); setShowTextSettings(false); setShowReadingMode(false); setShowAI(false); setShowTTS(v => !v); }, []);
  const toggleTextSettings = useCallback(() => { setShowTOC(false); setShowScene(false); setShowTTS(false); setShowAI(false); setShowReadingMode(false); setShowTextSettings(v => !v); }, []);
  const toggleAI = useCallback(() => { setShowTOC(false); setShowScene(false); setShowTTS(false); setShowTextSettings(false); setShowReadingMode(false); setShowAI(v => !v); }, []);

  const toggleReadingMode = useCallback(() => { setShowTOC(false); setShowScene(false); setShowTTS(false); setShowTextSettings(false); setShowAI(false); setShowNotebook(false); setShowReadingMode(v => !v); }, []);

  const toggleScene = useCallback(() => { setShowTOC(false); setShowTTS(false); setShowTextSettings(false); setShowReadingMode(false); setShowAI(false); setShowNotebook(false); setShowScene(v => !v); }, []);

  // The Notebook gives way when another panel opens (`otherPanelOpen` on <ReaderNotes>).
  const toggleNotebook = useCallback(() => { setShowTOC(false); setShowScene(false); setShowTTS(false); setShowTextSettings(false); setShowReadingMode(false); setShowAI(false); setAssistantOpen(false); setShowNotebook(v => !v); }, []);
  const closeNotebook = useCallback(() => setShowNotebook(false), []);

  const handleAssistantOpenChange = useCallback((open: boolean) => {
    setAssistantOpen(open);
    // One panel at a time: the Assistant shares the right slot with AI Tools and Text settings.
    if (open) { setShowAI(false); setShowTextSettings(false); setShowReadingMode(false); }
  }, []);

  // ── Speed reader (same RenderedChapter: lexicon + entities applied) ──────────────
  const speedReaderChunks = useMemo(() => {
    if (!speedReaderActive || !chapter) return [];
    const html = chapter.paras.map((p, i) =>
      p.hidden || (branchHere && sim.truncateAt !== null && i > sim.truncateAt) ? "" : p.html,
    );
    return chunkParagraphs([...html, ...extraParagraphs]);
  }, [speedReaderActive, chapter, branchHere, sim.truncateAt, extraParagraphs]);

  const handleSpeedReaderToggle = useCallback(() => {
    setSpeedReaderActive(prev => {
      if (prev) { setSrChunkParaIndex(-1); setSrChunkText(""); setSrChunkOffset(0); }
      return !prev;
    });
  }, []);

  const exitSpeedReader = useCallback(() => {
    setSpeedReaderActive(false);
    setSrChunkParaIndex(-1);
    setSrChunkText("");
    setSrChunkOffset(0);
  }, []);

  const handleSpeedReaderChunkChange = useCallback((paraIndex: number, chunkText: string, charOffset: number) => {
    setSrChunkParaIndex(paraIndex);
    setSrChunkText(chunkText);
    setSrChunkOffset(charOffset);
  }, []);

  const handleSpeedReaderChapterEnd = useCallback(() => {
    reportPosition({ chapterIndex: currentChapter, atChapterEnd: true, via: "speed" });
    if (currentChapter < totalChapters - 1) handleChapterChange(currentChapter + 1);
  }, [currentChapter, totalChapters, handleChapterChange, reportPosition]);

  const handleSpeedReaderReadProgress = useCallback((paraIndex: number) => {
    const p = chapter?.paras[paraIndex];
    if (!p) return;
    markReadAt(p.id);
    reportPosition({ chapterIndex: currentChapter, paraId: p.id, atChapterEnd: false, via: "speed" });
  }, [chapter, markReadAt, reportPosition, currentChapter]);

  // Theme scope is <html> (conventions §1): mirror the paper's appearance so
  // portals (modals, menus, tooltips) match the reader chrome.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const light = isLightPaper(paper);
    if (light) root.setAttribute("data-appearance", "light");
    else root.removeAttribute("data-appearance");
    root.style.colorScheme = light ? "light" : "dark";
    return () => {
      root.removeAttribute("data-appearance");
      root.style.removeProperty("color-scheme");
    };
  }, [paper]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) { document.documentElement.requestFullscreen?.(); setIsFullscreen(true); }
    else { document.exitFullscreen?.(); setIsFullscreen(false); }
  }, []);

  // ── Comments: AI (artifact) + yours (annotations), resolved through merges/drops ──
  const commentsByPara = useMemo(() => {
    const map = new Map<number, ReaderComment[]>();
    if (!chapter || !chapterId) return map;
    const add = (paraId: ParaId, c: ReaderComment) => {
      const i = resolveAnchor(chapter, paraId);
      if (i < 0) return;
      const list = map.get(i);
      if (list) list.push(c);
      else map.set(i, [c]);
    };
    (pipeline.artifacts?.comments ?? []).forEach((c, k) =>
      add(c.paraId, { key: `a${k}`, author: "ai", text: applyLexiconText(c.text, lexicon, "display") }));
    for (const c of userComments) {
      if (c.chapterId === chapterId) add(c.paraId, { key: `u${c.id}`, author: "user", text: c.text, id: c.id });
    }
    return map;
  }, [chapter, chapterId, pipeline.artifacts, userComments, lexicon]);
  const commentsUI = !!prefs?.comments || userComments.some((c) => c.chapterId === chapterId);

  const handleAddComment = useCallback((paraIndex: number, text: string) => {
    const p = chapter?.paras[paraIndex];
    if (!p || !chapterId) return;
    void anchorsState.addComment({ filePath, chapterId, paraId: p.id }, text, p.text.slice(0, 200));
  }, [chapter, chapterId, filePath, anchorsState]);

  const handleDeleteComment = useCallback((c: ReaderComment) => {
    if (c.author === "user" && c.id !== undefined) void anchorsState.deleteComment(c.id);
  }, [anchorsState]);

  // ── Selection actions (Ask · Explain · Define · Who's this? · Quote · Save word) ──
  const quoteIdsRef = useRef(new Map<string, number>());
  const sourceChapter = pipeline.source;
  const inAuthorWords = useCallback((seg: SelectedSegment): SelectedSegment => {
    const shown = chapter?.paras[chapter.byId[seg.paraId] ?? -1];
    const source = reworded && sourceChapter ? sourceTextOf(sourceChapter.paras, shown?.covers ?? [seg.paraId]) : undefined;
    const own = source ? authorWords(source, seg.text, lexicon) : null;
    return own ? { ...seg, text: own.text, start: own.start } : seg;
  }, [reworded, sourceChapter, chapter, lexicon]);
  const handleSaveQuote = useCallback(async (s: SelectionPayload) => {
    const api = window.electronAPI;
    if (!api || !chapter) return;
    const idx = chapter.byId[s.ref.paraId] ?? 0;
    // A quote is the author's words, also when it was picked in a reworded chapter.
    const marked = reworded ? selectedSegments(readerContentRef.current) : [];
    const text = marked.length ? marked.map((m) => inAuthorWords(m).text).join("\n") : s.text;
    const saved = await api.quotesAdd(filePath, currentChapter, idx, text, chapterTitle, title).catch(() => null);
    if (!saved) return;
    quoteIdsRef.current.set(s.text, saved.id);
    void anchorsState.setAnchor({ kind: "quote", refId: String(saved.id), filePath, chapterId: s.ref.chapterId, paraId: s.ref.paraId, quote: text });
    if (quoteToastTimer.current) clearTimeout(quoteToastTimer.current);
    setQuoteToastVisible(true);
    quoteToastTimer.current = setTimeout(() => setQuoteToastVisible(false), 2000);
  }, [chapter, filePath, currentChapter, chapterTitle, title, anchorsState, reworded, inAuthorWords]);

  const findEntityByName = useCallback((name: string): string | null => {
    const n = name.trim().toLowerCase();
    for (const e of entityIndex ?? []) {
      if (e.name.toLowerCase() === n || e.aliases.some((a) => a.toLowerCase() === n)) return e.id;
    }
    return null;
  }, [entityIndex]);

  const selectionActions = useMemo(() => createSelectionActions({
    filePath,
    bookTitle: title,
    showDefine: (s) => setDefine(s),
    showSimplify: (selection) => setCompanion({ kind: "simplify", selection }),
    showWhoIs: (s) => setEntityCard({ entityId: findEntityByName(s.text), name: s.text.trim(), rect: rectOf(s.rect) }),
    saveQuote: handleSaveQuote,
    onQuoteClassified: (s, r) => {
      const id = quoteIdsRef.current.get(s.text);
      if (id === undefined) return;
      void window.electronAPI?.quotesUpdate(id, { speaker: r.speakerName ?? r.speaker, kind: r.kind, aiEnhanced: true });
    },
  }), [filePath, title, findEntityByName, handleSaveQuote]);
  const { add: addHighlight } = highlights;
  const pageActions = useMemo(() => ({
    ...selectionActions,
    onHighlight: (s: SelectionPayload, color: HighlightColor) => {
      addHighlight(s.ref.chapterId, selectedSegments(readerContentRef.current).map(inAuthorWords), color)
        .catch((err) => console.warn("[reader] highlighting failed", err));
    },
  }), [selectionActions, addHighlight, inAuthorWords]);

  // ── Entities ──────────────────────────────────────────────────────────────────────
  const refAt = useCallback((paraIndex: number | undefined): ParaRef | null => {
    if (!chapter || !chapterId) return null;
    const p = chapter.paras[paraIndex ?? visibleRange[0]] ?? chapter.paras[chapter.visible[0] ?? 0];
    return p ? { filePath, chapterId, paraId: p.id } : null;
  }, [chapter, chapterId, filePath, visibleRange]);

  const startSimulate = useCallback((entity: { id: string; name: string }, paraIndex?: number) => {
    const ref = refAt(paraIndex);
    if (!ref) return;
    tts.actions.stop();
    void sim.start(ref, entity);
  }, [refAt, sim, tts.actions]);

  const openWiki = useCallback((entryId?: string) => {
    leaveTo({ view: "wiki", book: filePath, ...(entryId ? { entryId } : {}) });
  }, [filePath, title]);

  const handleEntityClick = useCallback((id: string, rect: DOMRect, paraIndex: number) => {
    setEntityMenu(null);
    setEntityCard((cur) => (cur?.entityId === id ? null : { entityId: id, rect, paraIndex }));
  }, []);

  const handleEntityContextMenu = useCallback((id: string, x: number, y: number, paraIndex: number) => {
    const entity = entityById.get(id);
    if (!entity) return;
    setEntityCard(null);
    setEntityMenu({ entity, x, y, paraIndex });
  }, [entityById]);

  // ── Scene companion: what's on the visible page, and what the wiki knows about it ─────
  const sceneAvailable = settings.sceneCompanion && !isImageBook && !speedReaderActive && !branchHere && !isTOCChapter(rawChapterTitle);
  const scene = useSceneCompanion({
    enabled: (sceneAvailable || settings.sceneAmbience) && !isImageBook,
    useWiki: sceneAvailable && !!prefs?.knowledge,
    filePath,
    chapter,
    chapterIndex: currentChapter,
    visibleRange,
    chapterStart: currentPage === 0,
    activeIndex: ttsParagraphIndex,
    frontier,
    lexicon,
  });
  const canPinScene = useSyncExternalStore(subscribePin, () => window.matchMedia(PIN_QUERY).matches, () => false);
  /** Room is kept for the panel whatever covers it (Contents, speed reader), so the text stays put. */
  const sceneDocked = canPinScene && settings.sceneCompanion && settings.scenePinned && !isImageBook;
  /** Pinning changes the page width: turn back to the paragraph that was at the top. */
  const setScenePinned = useCallback((pinned: boolean) => {
    const top = pageRef;
    updateSetting("scenePinned", pinned);
    setShowScene(!pinned);
    if (top) setTimeout(() => setReveal({ chapterIndex: currentChapter, paraId: top.paraId }), 250);
  }, [pageRef, updateSetting, currentChapter]);
  const closeScene = useCallback(() => {
    if (sceneDocked) setScenePinned(false);
    setShowScene(false);
  }, [sceneDocked, setScenePinned]);
  const sceneActions = useMemo<SceneActions>(() => ({
    chapterLabel,
    onOpenEntity: (id, rect) => setEntityCard({ entityId: id, rect }),
    onLookupName: (name, rect) => setEntityCard({ entityId: null, name, rect }),
    onFocusEntity: setSceneFocus,
  }), [chapterLabel]);

  // Popovers anchored to the page close when the page or chapter changes.
  useEffect(() => {
    setSceneFocus(null);
    setEntityMenu(null);
    setEntityCard(null);
    setDefine(null);
    setMarkTarget(null);
  }, [currentPage, currentChapter]);

  /** The assistant asked to show an entity: a card beside the assistant panel. */
  const showEntityFromAssistant = useCallback((id: string) => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    setEntityCard({ entityId: id, rect: { top: h / 2 - 120, bottom: h / 2 - 100, left: w - 444 - 300, right: w - 444 - 16, width: 284, height: 20 } });
  }, []);

  // Escape: the window handler only acts on keys nobody consumed (surfaces that consume Escape
  // call preventDefault in the capture phase). Esc NEVER closes the window — Ctrl+W does.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Ctrl/Cmd+W closes the reader, like every desktop app (Esc never does).
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        leaveReader(isListening());
        return;
      }
      if (e.key === "Escape") {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") {
          (e.target as HTMLElement).blur();
          return;
        }
        if (speedReaderActive) exitSpeedReader();
        else if (sim.active) sim.exit();
        else if (showNotebook) setShowNotebook(false);
        else if (nav.findOpen) nav.closeFind();
        else if (showAI) setShowAI(false);
        else if (showReadingMode) setShowReadingMode(false);
        else if (showTextSettings) setShowTextSettings(false);
        else if (showTOC) setShowTOC(false);
        else if (showScene) setShowScene(false);
        else if (showTTS) setShowTTS(false);
        else if (isTTSActive) tts.actions.stop();
        else if (autoStatus !== "off") stopAutoTurn();
        else if (isFullscreen) { document.exitFullscreen?.(); setIsFullscreen(false); }
        return;
      }
      if (e.key === " " && !isImageBook && !modalOpen() && !spaceActivates(e.target)) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) return;
        e.preventDefault();
        if (autoStatus !== "off") pauseAutoTurn();
        else if (tts.state.status === "playing") tts.actions.pause();
        else tts.actions.play();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [speedReaderActive, exitSpeedReader, showTextSettings, showReadingMode, showTOC, showTTS, showAI, showScene, showNotebook, sim, isFullscreen, isTTSActive, isImageBook, tts.state.status, tts.actions, autoStatus, stopAutoTurn, pauseAutoTurn, nav]);

  // Arrow key page navigation
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable || modalOpen()) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        goNextPage();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        goPrevPage();
      } else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && sceneAvailable) {
        e.preventDefault();
        if (sceneDocked) closeScene();
        else toggleScene();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [goNextPage, goPrevPage, sceneAvailable, sceneDocked, closeScene, toggleScene]);

  // Scroll wheel / trackpad page navigation
  const scrollAccum = useRef(0);
  const scrollTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = readerContentRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      let node = e.target as HTMLElement | null;
      while (node && node !== el) {
        const { overflowY } = getComputedStyle(node);
        if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return;
        node = node.parentElement;
      }
      e.preventDefault();
      scrollAccum.current += e.deltaY;
      const threshold = 80;
      if (scrollAccum.current > threshold) {
        goNextPage();
        scrollAccum.current = 0;
      } else if (scrollAccum.current < -threshold) {
        goPrevPage();
        scrollAccum.current = 0;
      }
      if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
      scrollTimeout.current = setTimeout(() => { scrollAccum.current = 0; }, 200);
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => {
      el.removeEventListener("wheel", handler);
      if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
    };
  }, [goNextPage, goPrevPage]);

  const handleVisibleRange = useCallback((first: number, last: number) => {
    setVisibleRange((cur) => (cur[0] === first && cur[1] === last ? cur : [first, last]));
  }, []);

  if (!isLoaded) return null;

  const scenePanelOpen = (showScene || sceneDocked) && sceneAvailable && !showTOC;
  const sceneWidth = sceneCardWidth(gutter);
  const sceneCardsVisible = sceneAvailable && !!chapter && sceneWidth > 0 && !scenePanelOpen && !(showTOC && totalChapters > 1);
  // Docked, the panel is part of the page rather than something open over it.
  const anyPanelOpen = (scenePanelOpen && !sceneDocked) || (showTOC && totalChapters > 1) || (showTTS && !isImageBook) || showAI || assistantOpen || showNotebook || nav.findOpen;

  // Last page of a chapter long enough for a check-in, and nothing else going on.
  const hasStory = (i: number) => (chapters[i]?.paras.reduce((n, p) => n + p.text.length, 0) ?? 0) >= QUIZ_MIN_CHARS;
  const endOfChapter = !isImageBook && !sim.active && !isTTSActive && !speedReaderActive
    && measuredChapter === currentChapter && currentPage === totalPages - 1 && hasStory(currentChapter) ? currentChapter : null;
  const justStarted = !isImageBook && !!frontier && !chapters.slice(0, frontier.chapterIndex + 1).some((_, i) => hasStory(i));

  const recapSpeech = { voice: settings.ttsVoice, rate: settings.ttsRate, pitch: settings.ttsPitch, volume: settings.ttsVolume };

  const simulateMode = branchHere;
  const branchEntityName = sim.active?.entityName;

  return (
    <div
      className={`relative flex h-full flex-col ${theme.bg} transition-colors duration-500 ease-apple`}
      data-appearance={isLightPaper(paper) ? "light" : undefined}
      // Light papers (White, Sepia, Sage) take the light appearance, which also brings its
      // paper-weight elevation (--elev-*), so panels never cast a grey slab.
      style={{
        "--reader-paper": paper === "dark" ? "var(--canvas)" : theme.bgRaw,
      } as React.CSSProperties}
    >
      {settings.sceneAmbience && !isImageBook && !branchHere && !speedReaderActive && <SceneAmbience mood={scene?.mood ?? null} />}

      {/* Header — floating pills on the paper, no bar */}
      <header className="relative shrink-0">
        <ReaderHeader
          title={title} author={author} theme={theme}
          chapterTitle={book ? chapterTitle : undefined}
          readingTheme={paper} maximized={maximized}
          isFullscreen={isFullscreen} hasMultipleChapters={totalChapters > 1}
          isImageBook={isImageBook} isBookmarked={!!bookmarkState.currentBookmark}
          isTTSActive={isTTSActive} showTOC={showTOC} showScene={scenePanelOpen} showTTS={showTTS}
          showTextSettings={showTextSettings} showAI={showAI}
          onThemeChange={(t) => updateSettings({ readingTheme: t, paperFollowsApp: false })}
          onTOCToggle={toggleTOC} onTTSToggle={toggleTTS}
          showFind={nav.findOpen} onFindToggle={nav.toggleFind}
          onSceneToggle={sceneAvailable ? (sceneDocked ? closeScene : toggleScene) : undefined}
          onTextSettingsToggle={toggleTextSettings}
          showReadingMode={showReadingMode}
          onReadingModeToggle={toggleReadingMode}
          readingMode={readingMode !== "off" && (reworded || peekOriginal || rewording)
            ? { label: readingModeInfo(readingMode).label, showingOriginal: peekOriginal, working: rewording, onFlip: flipOriginal }
            : undefined}
          onBookmarkToggle={() => void bookmarkState.toggleBookmark()}
          onFullscreenToggle={toggleFullscreen}
          onAIToggle={toggleAI}
          speedReaderActive={speedReaderActive}
          onSpeedReaderToggle={handleSpeedReaderToggle}
          playbackInFooter={!settings.immersiveMode}
          onOpenQuotes={() => leaveTo({ view: "notebook", book: filePath })}
          showNotebook={showNotebook}
          onNotebookToggle={toggleNotebook}
        />

        <AnimatePresence>
        {showReadingMode && !isImageBook && (
          <ReadingModePanel
            key="reading-mode"
            mode={readingMode}
            onModeChange={chooseReadingMode}
            state={rewriteState}
            error={chapterAI.status?.errors?.rewrite}
            onRetry={() => void chapterAI.retry("rewrite")}
            noKey={noKey}
            onKeyReady={() => void chapterAI.retry("rewrite")}
            showingOriginal={peekOriginal}
            onShowOriginalChange={setPeekOriginal}
            onClose={() => setShowReadingMode(false)}
          />
        )}
        {showTextSettings && !isImageBook && (
          <TextSettingsPanel
            key="text-settings"
            theme={theme} fontFamily={settings.fontFamily} fontSize={settings.fontSize}
            readingTheme={paper}
            onThemeChange={(t) => updateSettings({ readingTheme: t, paperFollowsApp: false })}
            followApp={settings.paperFollowsApp}
            onFollowAppChange={(on) => updateSettings({ paperFollowsApp: on, readingTheme: paper })}
            lineHeight={settings.lineHeight} paraSpacing={settings.paraSpacing}
            textPadding={settings.textPadding} maxTextWidth={settings.maxTextWidth}
            animatedPageTurn={settings.animatedPageTurn} immersiveMode={settings.immersiveMode}
            customFonts={customFonts}
            pageFlow={settings.pageFlow}
            onPageFlowChange={(f) => updateSetting("pageFlow", f)}
            onFontFamilyChange={(f) => updateSetting("fontFamily", f)}
            onFontSizeChange={(s) => updateSetting("fontSize", s)}
            onLineHeightChange={(lh) => updateSetting("lineHeight", lh)}
            onParaSpacingChange={(ps) => updateSetting("paraSpacing", ps)}
            onTextPaddingChange={(tp) => updateSetting("textPadding", tp)}
            onMaxTextWidthChange={(mw) => updateSetting("maxTextWidth", mw)}
            onAnimatedPageTurnChange={(a) => updateSetting("animatedPageTurn", a)}
            onImmersiveModeChange={(im) => updateSetting("immersiveMode", im)}
            comfort={{ settings, onChange: updateSettings, autoTurnOn: autoStatus !== "off", onAutoTurnChange: toggleAutoTurn }}
            sceneCompanion={settings.sceneCompanion}
            onSceneCompanionChange={(on) => updateSetting("sceneCompanion", on)}
            sceneAmbience={settings.sceneAmbience}
            onSceneAmbienceChange={(on) => updateSetting("sceneAmbience", on)}
            onClose={() => setShowTextSettings(false)}
          />
        )}
        </AnimatePresence>
      </header>

      {/* Side panels live on the reader root, outside the overflow-hidden content wrappers, so
          their glass shadows are never clipped (a hard grey slab on White and Sepia). They sit
          between the header and the footer row: top 52 + 8, bottom 60 + 8. */}
      <AnimatePresence>
      {showTOC && totalChapters > 1 && (
        <TOCSidebar
          key="toc"
          chapters={chapters} currentChapter={currentChapter}
          bookmarks={bookmarkState.bookmarks} theme={theme}
          chapterLabels={chapterLabels}
          titles={displayTitles}
          currentPage={currentPage}
          totalPages={totalPages}
          onSelectChapter={chooseChapter}
          onJumpToBookmark={(bm) => {
            const a = bookmarkState.anchorOf.get(String(bm.id));
            if (a) navigateToRef(a, bm.chapterIndex);
            else handleChapterChange(bm.chapterIndex, { via: "jump" });
          }}
          onDeleteBookmark={bookmarkState.removeBookmark}
          onGoTo={() => { setShowTOC(false); nav.openGoTo(); }}
          onClose={() => setShowTOC(false)}
        />
      )}
      </AnimatePresence>

      <AnimatePresence>
      {scenePanelOpen && (
        <ScenePanel key="scene" scene={scene} actions={sceneActions} wikiEnabled={!prefs || prefs.knowledge} onEnableWiki={aiSettings?.hasKey ? () => void setPrefs({ knowledge: true }) : undefined} onOpenAITools={toggleAI} pinned={sceneDocked} onPinnedChange={canPinScene ? setScenePinned : undefined} onClose={closeScene} />
      )}
      </AnimatePresence>
      <SceneFocus entityId={sceneFocus} />

      <AnimatePresence>
      {showAI && (
        <AIToolsPanel
          key="ai-tools"
          filePath={filePath}
          chapterIndex={currentChapter}
          totalChapters={totalChapters || undefined}
          chapterLabel={chapterLabel}
          onClose={() => setShowAI(false)}
          onOpenReadingMode={toggleReadingMode}
          onOpenWiki={() => openWiki()}
          onOpenStyleDictionary={() => leaveTo({ view: "style-dictionary", book: filePath })}
          onOpenCompanion={isImageBook ? undefined : (v) => { setShowAI(false); setCompanion(v); }}
        />
      )}
      </AnimatePresence>

      {/* Notebook panel, highlight popover, share card, undo toast */}
      <ReaderNotes
        filePath={filePath} title={title} author={author} titles={displayTitles}
        highlights={highlights} anchorsState={anchorsState} bookmarkState={bookmarkState}
        open={showNotebook} onClose={closeNotebook}
        otherPanelOpen={showTOC || showTTS || showTextSettings || showReadingMode || showAI || showScene || assistantOpen || nav.findOpen}
        target={markTarget} onTargetChange={setMarkTarget}
        onJump={navigateToRef}
      />

      <NavigationLayer
        nav={nav}
        fontFamily={settings.fontFamily}
        where={`You’re ${Math.round(bookProgress({ chapterIndex: currentChapter, totalChapters, page: currentPage, totalPages }))}% through, in ${chapterTitle}`}
      />

      <div className="relative flex flex-1 flex-col overflow-hidden">
        <div
          ref={readerContentRef}
          className="relative flex-1 overflow-hidden"
          onClickCapture={(e) => {
            // A footnote or link inside a highlight stays a link.
            const hit = (e.target as Element).closest("[data-link]") ? null : markAt(e);
            if (!hit) return;
            e.stopPropagation();
            setMarkTarget(hit);
          }}
        >
          <div className={`h-full ${sceneDocked ? "pl-83" : ""}`}>
          {isLoading || (!chapter && pipeline.status !== "error") ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className={`size-5 animate-spin ${theme.muted}`} strokeWidth={1.5} />
            </div>
          ) : pipeline.status === "error" || !chapter ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
              <AlertCircle className={`size-5 ${theme.muted}`} strokeWidth={1.5} />
              <p className={`text-sm ${theme.muted}`}>This book couldn’t be opened.</p>
              {pipeline.error && <p className={`max-w-md text-xs ${theme.muted}`}>{pipeline.error}</p>}
            </div>
          ) : isTOCChapter(rawChapterTitle) ? (
            <div className="h-full overflow-y-auto" style={{ padding: `${settings.textPadding}px` }}>
              <BookTableOfContents
                toc={book?.toc ?? []}
                currentChapter={currentChapter}
                theme={theme}
                titles={displayTitles}
                onSelectChapter={chooseChapter}
              />
            </div>
          ) : (
            <TextContent
              chapterTitle={chapterTitle}
              paras={chapter.paras}
              chapterId={chapterId}
              truncateAfter={branchHere ? sim.truncateAt : null}
              extraParagraphs={extraParagraphs}
              theme={theme}
              readingTheme={paper}
              fontFamily={settings.fontFamily}
              fontSize={settings.fontSize}
              lineHeight={settings.lineHeight}
              paraSpacing={settings.paraSpacing}
              padding={settings.textPadding}
              maxTextWidth={settings.maxTextWidth}
              typography={typography}
              position={position}
              ruler={ruler}
              animated={settings.animatedPageTurn}
              flow={settings.pageFlow}
              onScrolled={handleScrolled}
              onPastEdge={handlePastEdge}
              nextChapterTitle={currentChapter < totalChapters - 1 ? navTitleOf(currentChapter + 1) : null}
              currentPage={currentPage}
              totalPages={totalPages}
              onMeasure={handleMeasure}
              onGutterChange={setGutter}
              onVisibleRangeChange={handleVisibleRange}
              onPageRequest={handlePageRequest}
              revealParaIndex={revealParaIndex}
              revealMark={reveal?.mark}
              revealLocate={reveal?.locate}
              onRevealed={clearReveal}
              ttsStatus={tts.state.status}
              ttsParagraphIndex={ttsParagraphIndex}
              ttsActiveWordIndex={ttsWordIndex}
              ttsHighWaterMark={readMarkIndex}
              ttsHighlightMode={settings.ttsHighlightMode}
              ttsShowReadMark={settings.ttsShowReadMark}
              onPlayFromParagraph={(idx) => tts.actions.playFrom(idx)}
              filePath={filePath}
              chapterIndex={currentChapter}
              onEntityClick={prefs?.knowledge ? handleEntityClick : undefined}
              onEntityContextMenu={prefs?.knowledge ? handleEntityContextMenu : undefined}
              simulateMode={simulateMode}
              simulateInputVisible={simulateMode && !sim.pending}
              simulateGenerating={simulateMode && sim.pending}
              onSimulateSubmit={(text) => void sim.submit(text)}
              branchEntityName={branchEntityName}
              simulateChoices={simulateMode ? sim.choices : []}
              commentsEnabled={commentsUI}
              commentsByPara={commentsByPara}
              onAddComment={handleAddComment}
              onDeleteComment={handleDeleteComment}
              selectionActions={pageActions}
              speedReaderActive={speedReaderActive}
              speedReaderParaIndex={srChunkParaIndex}
              speedReaderChunkText={srChunkText}
              speedReaderChunkOffset={srChunkOffset}
            />
          )}
          </div>


          {/* Top fade */}
          <div
            className="pointer-events-none absolute left-0 right-0 top-0"
            style={{ height: `${settings.textPadding}px`, background: `linear-gradient(to bottom, ${theme.bgRaw}, transparent)` }}
          />
          {/* Bottom fade */}
          <div
            className="pointer-events-none absolute bottom-0 left-0 right-0"
            style={{ height: `${settings.textPadding}px`, background: `linear-gradient(to top, ${theme.bgRaw}, transparent)` }}
          />
          {sceneCardsVisible && scene && <SceneCards scene={scene} width={sceneWidth} actions={sceneActions} />}
        </div>

        {/* Bulk progress (orchestrator status). One bottom row on the footer's centre line:
            progress · page controls · Ask. Floating pills hide while a panel is open (§13.11);
            AI Tools shows the run itself ("Bulk run in progress…"). */}
        {!anyPanelOpen && (
          <BulkDock
            filePath={filePath}
            chapterLabel={chapterLabel}
            // Never reaches the centred footer pill (~610px, ~680 on wide windows, where it says
            // "in chapter"): half of it + this inset + a 12px gap.
            className="absolute bottom-2.5 left-4 z-40 max-w-[min(26rem,calc(50vw-334px))] xl:max-w-[min(26rem,calc(50vw-368px))]"
          />
        )}

        <ReaderCompanions
          filePath={filePath}
          bookTitle={title}
          view={companion}
          onViewChange={setCompanion}
          onOpenChange={setCompanionOpen}
          onPillChange={setOfferShown}
          chapterLabel={chapterLabel}
          onReveal={(ref, i) => navigateToRef(ref, i)}
          onReadCleanedUp={readingMode === "off" ? () => chooseReadingMode("clean") : undefined}
          frontier={frontier}
          endOfChapter={endOfChapter}
          justStarted={justStarted}
          roomForOffer={!anyPanelOpen && !speedReaderActive && !sim.active}
        />
        {/* No room for cards beside the text: the scene in one line, on the same row. */}
        {sceneAvailable && !anyPanelOpen && !scenePanelOpen && !sceneCardsVisible && !offerShown && (!settings.immersiveMode || immersiveVisible) && (
          <SceneStrip
            scene={scene}
            filePath={filePath}
            onOpen={toggleScene}
            className="absolute bottom-2.5 left-4 z-30 max-w-[min(18rem,calc(50vw-292px))]"
          />
        )}

        {!isImageBook && book && (
          <AssistantLauncher
            filePath={filePath}
            bookTitle={title}
            frontierLabel={frontierLabel}
            material="glass-thick"
            onOpenChange={handleAssistantOpenChange}
            onDetach={() => leaveTo({ view: "buddy", book: filePath })}
            onOpenEntity={showEntityFromAssistant}
            onReveal={(ref) => navigateToRef(ref)}
            hidePill={speedReaderActive}
            yieldSlot={showAI || showTextSettings || showNotebook || nav.findOpen}
            slotClassName="right-3"
          />
        )}

        {/* Quote saved toast */}
        <div
          className="pointer-events-none absolute bottom-20 left-1/2 z-50 -translate-x-1/2 transition-all duration-300 ease-spring"
          style={{ opacity: quoteToastVisible ? 1 : 0, transform: `translateX(-50%) translateY(${quoteToastVisible ? "0" : "6px"})` }}
        >
          <div className="glass-thick flex h-9 items-center gap-2 rounded-full px-4 text-xs font-medium text-label">
            <Quote className="size-3.5 text-brand" strokeWidth={2} />
            Quote saved
          </div>
        </div>

        {/* Speed reader spans the page and the footer zone; its pill sits on the footer's line. */}
        {speedReaderActive && (
          <SpeedReaderView
            theme={theme}
            chunks={speedReaderChunks}
            chapterTitle={chapterTitle}
            onExit={exitSpeedReader}
            onChapterEnd={handleSpeedReaderChapterEnd}
            onParagraphChange={() => {}}
            onReadProgress={handleSpeedReaderReadProgress}
            onChunkChange={handleSpeedReaderChunkChange}
          />
        )}

        {speedReaderActive && <div aria-hidden className="shrink-0" style={{ height: FOOTER_HEIGHT }} />}
        {!speedReaderActive && <ReaderFooter
          currentPage={currentPage} totalPages={totalPages}
          chapterIndex={currentChapter} chapterCount={totalChapters}
          chapterTitle={chapterTitle} theme={theme} immersiveMode={settings.immersiveMode}
          immersiveVisible={immersiveVisible}
          canGoPrev={!sim.active && (currentPage > 0 || currentChapter > 0)}
          canGoNext={!sim.active && (currentPage < totalPages - 1 || currentChapter < totalChapters - 1)}
          onPrev={goPrevPage}
          onNext={goNextPage}
          onSeekPage={sim.active ? undefined : seekPage}
          showPlayback={!isImageBook && !settings.immersiveMode}
          showTTS={showTTS}
          onTTSToggle={toggleTTS}
          speedReaderActive={speedReaderActive}
          onSpeedReaderToggle={handleSpeedReaderToggle}
          ttsStatus={tts.state.status}
          estimatedSeconds={ttsProgress.estimatedSeconds}
          branchMode={!!sim.active}
          branchEntityName={branchEntityName}
          onExitBranch={sim.exit}
          savedBranches={sim.branches}
          showBranchList={showBranchList}
          onToggleBranchList={() => setShowBranchList((v) => !v)}
          onLoadBranch={(b) => {
            setShowBranchList(false);
            void sim.load(b.id);
            navigateToRef(b.ref, b.chapterIndex, true);
          }}
          onDeleteBranch={(id) => void sim.remove(id)}
          activeBranchId={sim.active?.id}
          chapterLabels={chapterLabels}
          timeLeft={sim.active ? null : timeLeft}
          autoTurn={autoTurnInFooter ? <AutoTurnControl auto={auto} wpm={settings.autoTurnWpm} onWpmChange={(w) => updateSetting("autoTurnWpm", w)} /> : undefined}
        />}
        {autoStatus !== "off" && !autoTurnInFooter && (
          <div className="absolute bottom-2.5 left-1/2 z-40 -translate-x-1/2">
            <AutoTurnControl compact auto={auto} wpm={settings.autoTurnWpm} onWpmChange={(w) => updateSetting("autoTurnWpm", w)} />
          </div>
        )}
      </div>

      {/* TTS Panel — rises above the footer pill */}
      <AnimatePresence>
      {showTTS && !isImageBook && (
        <TTSPanel
          key="tts"
          theme={theme}
          state={tts.state}
          voices={tts.voices}
          selectedVoice={settings.ttsVoice}
          rate={settings.ttsRate}
          volume={settings.ttsVolume}
          autoAdvance={settings.ttsAutoAdvance}
          highlightMode={settings.ttsHighlightMode}
          showReadMark={settings.ttsShowReadMark}
          currentParagraph={ttsProgress.current}
          totalParagraphs={ttsProgress.total}
          estimatedSeconds={ttsProgress.estimatedSeconds}
          onPlayFromStart={() => tts.actions.playFrom(0)}
          onPlayFromCurrent={() => {
            // Resume after the read mark if it's on this page or later, else from the page.
            const from = readMarkIndex >= visibleRange[0] ? readMarkIndex + 1 : visibleRange[0];
            tts.actions.playFrom(from);
          }}
          onPause={() => tts.actions.pause()}
          onResume={() => tts.actions.play()}
          onStop={() => tts.actions.stop()}
          onSkipPrev={() => tts.actions.skipPrev()}
          onSkipNext={() => tts.actions.skipNext()}
          onVoiceChange={(v) => updateSetting("ttsVoice", v)}
          onRateChange={(r) => updateSetting("ttsRate", r)}
          onVolumeChange={(v) => updateSetting("ttsVolume", v)}
          onAutoAdvanceChange={(a) => updateSetting("ttsAutoAdvance", a)}
          onHighlightModeChange={(m) => updateSetting("ttsHighlightMode", m)}
          onShowReadMarkChange={(s) => updateSetting("ttsShowReadMark", s)}
          onClose={() => setShowTTS(false)}
          sample={ttsChapter?.paras[visibleRange[0]]?.speech?.text ?? ""}
          fullCast={settings.ttsFullCast}
          onFullCastChange={(on) => updateSetting("ttsFullCast", on)}
          castStatus={voiceCast.status}
          cast={voiceCast.heardUpTo(Math.max(visibleRange[1], isTTSActive ? ttsParagraphIndex : -1))}
          onCastVoiceChange={voiceCast.setVoice}
          onCastVoiceReset={voiceCast.resetVoice}
          onListenToRecap={frontier && frontier.chapterIndex >= 0 ? () => {
            tts.actions.pause();
            setShowTTS(false);
            setSpokenRecap((r) => ({ id: r.id + 1, open: true }));
          } : undefined}
        />
      )}
      </AnimatePresence>

      {/* Spoiler-safe entity card (click on a highlighted name, "Who's this?") */}
      {entityCard && (
        <EntityCard
          filePath={filePath}
          entityId={entityCard.entityId}
          name={entityCard.name}
          anchorRect={entityCard.rect}
          bookTitle={title}
          chapterLabel={chapterLabel}
          onAsk={(e) => {
            setEntityCard(null);
            if (e.id) openAssistant({ entityId: e.id }, { filePath });
            else openAssistant(undefined, { filePath, mode: "lookup", prompt: `Who is ${e.name}?`, autoSend: true });
          }}
          onSimulate={(e) => {
            const at = entityCard.paraIndex;
            setEntityCard(null);
            startSimulate(e, at);
          }}
          onStory={(entity) => {
            setEntityCard(null);
            setCompanion({ kind: "story", entity });
          }}
          onOpenWiki={(id) => openWiki(id)}
          onOpenEntity={(id) => setEntityCard((cur) => (cur ? { ...cur, entityId: id, name: undefined } : cur))}
          onClose={() => setEntityCard(null)}
        />
      )}

      {/* Right-click on a highlighted name */}
      {entityMenu && (
        <EntityContextMenu
          entity={{ id: entityMenu.entity.id, name: applyLexiconText(entityMenu.entity.name, lexicon, "display"), type: entityMenu.entity.type as WikiEntryType, color: entityMenu.entity.color }}
          x={entityMenu.x}
          y={entityMenu.y}
          onSimulate={() => startSimulate({ id: entityMenu.entity.id, name: entityMenu.entity.name }, entityMenu.paraIndex)}
          onOpenWiki={() => openWiki(entityMenu.entity.id)}
          onAsk={() => openAssistant({ entityId: entityMenu.entity.id }, { filePath })}
          onClose={() => setEntityMenu(null)}
        />
      )}

      {/* In-place Define / Translate */}
      {define && (
        <DefinePopover
          term={define.text}
          sentence={define.sentence}
          anchorRect={define.rect}
          filePath={filePath}
          bookTitle={title}
          ref={define.ref}
          onClose={() => setDefine(null)}
          onWhoIs={(name) => {
            const rect = rectOf(define.rect);
            setDefine(null);
            setEntityCard({ entityId: findEntityByName(name), name, rect });
          }}
        />
      )}

      {/* "Previously on…" when reopening after a while (per-book pref) */}
      {prefs?.recapOnReopen && (
        <RecapSheet
          filePath={filePath}
          bookTitle={title}
          onEntityClick={(id, rect) => setEntityCard({ entityId: id, rect })}
          speech={recapSpeech}
          onListen={tts.actions.pause}
        />
      )}
      {spokenRecap.id > 0 && (
        <RecapSheet
          key={spokenRecap.id}
          filePath={filePath}
          bookTitle={title}
          open={spokenRecap.open}
          onClose={() => setSpokenRecap((r) => ({ ...r, open: false }))}
          onEntityClick={(id, rect) => setEntityCard({ entityId: id, rect })}
          speech={recapSpeech}
          listen
        />
      )}
    </div>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
