"use client";

/**
 * The reader: the book beside its text, a tool bar, the text itself, and a column on the right when
 * one is open. One source of rendered text and one AI path:
 *
 *   useChapterPipeline  → RenderedChapter (source → rewrite → format → sanitize → lexicon →
 *                         entities ≤ frontier → decorations → page/speech projections)
 *   useChapterArtifacts → orchestrator `ensure` for the chapter (+ prefetch), per-kind status
 *   useBookAIPrefs      → per-book feature switches (Formatting tab)
 *
 * The page, the speed reader and reading aloud all read the same RenderedChapter, so they can't
 * disagree; word replacements happen once, in the lexicon layer. Every user anchor (comments, quotes,
 * bookmarks, branch points, read marks) is a ParaRef resolved with `resolveAnchor`, so it stays
 * on its paragraph whichever variant is showing. The reader reports its position as you read,
 * which moves the spoiler frontier the wiki, entity cards and assistant are gated by.
 *
 * Columns open and close beside the text, never over it; the text is laid out again and returns to
 * the same words (`useReadingPosition`). Behind the library (`!session.shown`) the voice goes on
 * and everything else stands down.
 */

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, useSyncExternalStore } from "react";
import type { Annotation, ParaId, ParaRef, RenderedChapter } from "@shared/pipeline/types";
import type { EntityIndexItem } from "@shared/knowledge/types";
import type { HighlightColor } from "@shared/notes/types";
import type { SpeechClip } from "@shared/speech/types";
import { resolveAnchor } from "@shared/pipeline/build";
import { applyLexicon, applyLexiconText } from "@shared/pipeline/lexicon";
import { buildSpeech } from "@shared/pipeline/speech";
import { authorWords, sourceTextOf } from "@shared/pipeline/source-selection";
import type { ReadingMode } from "@shared/pipeline/reading-modes";
import { QUIZ_MIN_CHARS } from "@shared/assistant/types";
import { Button } from "@/components/ui/button";
import { NoticeToast, useNotice } from "@/components/notes/NoticeToast";
import { ReaderCompanions, type CompanionView } from "@/components/companion/ReaderCompanions";
import { useAssistantRequests } from "@/components/assistant";
import { createSelectionActions, type SelectionPayload } from "@/lib/assistant/selection";
import { useBookAIPrefs, useChapterArtifacts, useChapterTitles } from "@/lib/ai/chapters";
import { useAISettings } from "@/lib/ai/useAISettings";
import { hasRpc, rpc } from "@/lib/ai/rpc";
import { onAIEvent } from "@/lib/ai/events";
import { knowledge } from "@/lib/knowledge/bridge";
import { useEntityIndex, useFrontier } from "@/lib/knowledge/useKnowledge";
import { buildChapterLabels, fmtCh, type ChapterLabels } from "@/lib/chapter-labels";
import { bookProgress, placeLabel } from "@/lib/reading-progress";
import { navigate, type Route } from "@/lib/shell/nav";
import { isListening } from "@/lib/shell/player";
import { leaveReader, showReader, type ReaderMode, type ReaderSession } from "@/lib/shell/reader-session";
import { setTheme, useAppAppearance, usePaper } from "@/lib/use-app-theme";
import { flippedPaper, paperAppearance, paperTokens } from "../lib/papers";
import { selectedSegments, type SelectedSegment } from "../lib/highlight-selection";
import type { ReadingTheme } from "../lib/types";
import { updateSetting, updateSettings, useReaderSettings } from "../hooks/useReaderSettings";
import { useBookmarks } from "../hooks/useBookmarks";
import { useTTS, isSpeakable, type TTSItem } from "../hooks/useTTS";
import { useVoiceCast } from "../hooks/useVoiceCast";
import { useTTSMetrics } from "../hooks/useTTSMetrics";
import { useChapterPipeline } from "../hooks/useChapterPipeline";
import { useReaderAnchors } from "../hooks/useReaderAnchors";
import { useSimulateBranch } from "../hooks/useSimulateBranch";
import { highlightAnnotations, useHighlights } from "../hooks/useHighlights";
import { useReadingPosition } from "../hooks/useReadingPosition";
import { useReadingPace } from "../hooks/useReadingPace";
import { useAutoPageTurn } from "../hooks/useAutoPageTurn";
import { useReaderKeys } from "../hooks/useReaderKeys";
import { useReaderShortcuts } from "../hooks/useReaderShortcuts";
import { useNavHistory } from "../hooks/useNavHistory";
import { useBookNavigation, type JumpExtra } from "../hooks/useBookNavigation";
import { usePlayerLink } from "../hooks/usePlayerLink";
import { useReadingClock } from "../hooks/useReadingClock";
import { useSceneCompanion } from "../hooks/useSceneCompanion";
import { useSpeedReading } from "../hooks/useSpeedReading";
import { useWheelPages } from "../hooks/useWheelPages";
import { AutoTurnControl } from "./AutoTurnControl";
import { BookTableOfContents, isTOCChapter } from "./BookTableOfContents";
import { ReaderPopovers, rectOf, type EntityCardState, type EntityMenuState } from "./ReaderPopovers";
import { SpeedReaderView } from "./SpeedReaderView";
import { TextContent, type ReaderComment, type Typography } from "./TextContent";
import { TextSettingsPanel } from "./TextSettingsPanel";
import { FormattingPanel, ReaderStatus } from "./ai-tools";
import { BranchColumn } from "./frame/BranchColumn";
import { PageFoot } from "./frame/PageFoot";
import { Sleeve } from "./frame/Sleeve";
import { ToolBar } from "./frame/ToolBar";
import { ListenView } from "./listen/ListenView";
import { VoicePanel } from "./listen/VoicePanel";
import { NavigationLayer } from "./navigate/NavigationLayer";
import { markAt, type MarkTarget } from "./notes/highlight-marks";
import { ReaderNotes } from "./notes/ReaderNotes";
import { HelpColumn, SceneAmbience, SceneFocus, type SceneActions } from "./scene";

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

/** Narrower than this, the text has room for one column beside it, not two. */
const WIDE = "(min-width: 1200px)";
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/** A column opened by hand; without one the tab shows its own (`right` below). */
type Side = "help" | "settings" | "notebook" | "branches";

/** Waits for the saved settings, so the text never shows in another size first. */
export function Reader({ session }: ReaderProps) {
  const { isLoaded } = useReaderSettings();
  return isLoaded ? <OpenReader session={session} /> : null;
}

function OpenReader({ session }: ReaderProps) {
  const { filePath, title, author } = session.book;
  const { shown, ask } = session;
  /** How the book was opened. */
  const [first] = useState({ ask, reveal: session.reveal });
  const [chapterLabels, setChapterLabels] = useState<ChapterLabels>({});
  const [currentChapter, setCurrentChapter] = useState(0);

  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  /** Chapter whose page count `totalPages` was measured for (-1 = not measured since the change). */
  const [measuredChapter, setMeasuredChapter] = useState(-1);
  const [visibleRange, setVisibleRange] = useState<[number, number]>([0, 0]);
  const [mode, setMode] = useState<ReaderMode>(session.mode);
  const [side, setSide] = useState<Side | null>(null);
  /** Too narrow for both columns: the contents were asked for, so the right one waits. */
  const [peek, setPeek] = useState(false);
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);
  /** The lit paragraph (`useLitPara`), -1 while none is. */
  const [lit, setLit] = useState(-1);
  /** Text has gone under the tool bar. */
  const [ruled, setRuled] = useState(false);
  /** The reader went back to the author's text without switching the mode off. */
  const [peekOriginal, setPeekOriginal] = useState(false);
  const [sceneFocus, setSceneFocus] = useState<string | null>(null);
  const [markTarget, setMarkTarget] = useState<MarkTarget | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reveal, setReveal] = useState<({ chapterIndex: number; paraId: ParaId; mark?: string } & JumpExtra) | null>(null);

  // Popovers over the text
  const [entityCard, setEntityCard] = useState<EntityCardState | null>(null);
  const [entityMenu, setEntityMenu] = useState<EntityMenuState | null>(null);
  const [define, setDefine] = useState<SelectionPayload | null>(null);
  const [companion, setCompanion] = useState<CompanionView | null>(null);
  const [companionOpen, setCompanionOpen] = useState(false);

  const { notice, show: notify, hide: hideNotice } = useNotice();

  /** Reading aloud starts as soon as this chapter and its voices are ready: from its first words, or
   *  from the page on screen. */
  const [pendingPlay, setPendingPlay] = useState<{ chapter: number | null; from: "start" | "here" } | null>(session.autoplay ? { chapter: null, from: "here" } : null);
  /** Recap asked for from Read Aloud. Each opening is a new sheet, up to the latest page. */
  const [spokenRecap, setSpokenRecap] = useState({ id: 0, open: false });

  const { settings } = useReaderSettings();
  // The paper on screen: the library's appearance while "Match app" is on, else the chosen paper.
  const appAppearance = useAppAppearance();
  const paper: ReadingTheme = settings.paperFollowsApp ? appAppearance : settings.readingTheme;
  usePaper(shown ? paperAppearance(paper) : null);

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

  const chapterLabel = useCallback((i: number) => {
    const n = fmtCh(i, chapterLabels);
    return n === null ? chapters[i]?.title || `Chapter ${i + 1}` : `Chapter ${n}`;
  }, [chapters, chapterLabels]);

  // ── Spoiler frontier + entities ≤ frontier ───────────────────────────────────────
  const frontier = useFrontier(filePath);
  // Not while only the cover or the contents were seen.
  const frontierLabel = frontier && frontier.chapterIndex >= 0 && fmtCh(frontier.chapterIndex, chapterLabels) !== null
    ? chapterLabel(frontier.chapterIndex) : undefined;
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

  const speed = useSpeedReading(chapter, branchHere ? sim.truncateAt : null, extraParagraphs);
  const { stop: stopSpeed, start: startSpeed } = speed;

  // ── TTS over the speech projection ───────────────────────────────────────────────
  const ttsChapter = readAloudOriginal && pipeline.original ? pipeline.original : chapter;
  const ttsItems = useMemo<TTSItem[]>(() => {
    if (!ttsChapter || isTOCChapter(rawChapterTitle)) return [];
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
  }, [ttsChapter, rawChapterTitle, branchHere, sim.truncateAt, sim.active?.id, branchSegmentsHtml, lexicon]);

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
        setPendingPlay({ chapter: next, from: "start" });
      }
    },
  });

  const chapterChars = useMemo(() => ttsItems.reduce((n, it) => n + (isSpeakable(it.text) ? it.text.length : 0), 0), [ttsItems]);
  const isTTSActive = tts.state.status !== "idle";

  // Full cast: each character's lines in their own voice.
  const voiceCast = useVoiceCast({
    enabled: settings.ttsFullCast && !isImageBook,
    listening: mode === "listen" || isTTSActive || pendingPlay !== null,
    filePath,
    bookTitle: title,
    chapterIndex: currentChapter,
    chapter: ttsChapter,
    fromParagraph: pendingPlay?.from === "start" ? 0 : visibleRange[0],
    entities: entityIndex ?? (!prefs || (prefs.knowledge && !entityError) ? null : NO_ENTITIES),
    lexicon,
    voices: tts.voices,
    narrator: settings.ttsVoice,
  });
  voicePlanRef.current = voiceCast.plan;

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
    setPendingPlay(null);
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

  // `book:reveal` (citation chips in Buddy / Wiki): the book may be parked behind that page.
  useEffect(() => onAIEvent("reveal", (e) => {
    if (e.filePath !== filePath) return;
    showReader();
    navigateToRef(e.ref);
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
    skipRestore: !!first.reveal,
    onSkipRestore: () => { if (first.reveal) navigateToRef(first.reveal, undefined, false, { quiet: true }); },
    onRestore: (index, page) => {
      navViaRef.current = "jump";
      pendingLastPageRef.current = false;
      setCurrentChapter(index);
      setCurrentPage(page);
    },
    onSkipContents: () => {
      reportPosition({ chapterIndex: 0, atChapterEnd: true, via: "page" });
      setCurrentChapter(1);
    },
    onReflow: setCurrentPage,
  });

  history.hereRef.current = chapter
    ? { chapterIndex: currentChapter, page: currentPage, totalPages, paraId: isTOCChapter(rawChapterTitle) ? null : chapter.paras[visibleRange[0]]?.id ?? null, held }
    : null;
  useLayoutEffect(() => { savingRef.current = { hold: holdSaving, resume: resumeSaving }; }, [holdSaving, resumeSaving]);
  useEffect(() => {
    if (isTTSActive || speed.active) resumeSaving();
  }, [isTTSActive, speed.active, resumeSaving]);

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
    suspended: speed.active,
  });
  const { onPageTurn } = nav;

  // Words on the page, and time left at the reader's own pace.
  const attentionElsewhere = mode === "listen" || (side !== null && side !== "help")
    || !!entityCard || !!entityMenu || !!define || !!markTarget
    || companionOpen || nav.findOpen || nav.goToOpen || !!nav.note || !!nav.externalUrl || !!nav.viewer;
  const { pageWords, timeLeft, chapterMinutes, recordTurn } = useReadingPace({
    book, chapter, currentChapter, pageInfo,
    distracted: attentionElsewhere || isTTSActive || speed.active || !!sim.active,
  });

  // Record page view for reading activity tracking
  const recordPageRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!filePath || !book || !shown) return;
    if (recordPageRef.current) clearTimeout(recordPageRef.current);
    recordPageRef.current = setTimeout(() => {
      window.electronAPI?.recordPageView(filePath, title, currentChapter, chapterTitle, currentPage, totalPages, totalChapters);
    }, 1000);
    return () => { if (recordPageRef.current) clearTimeout(recordPageRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChapter, currentPage, filePath, book, shown]);

  // Reading time per day, for the Stats page
  useReadingClock({
    filePath,
    title,
    ready: !!book && (shown || tts.state.status === "playing"),
    page: `${currentChapter}:${currentPage}`,
    listening: tts.state.status === "playing",
    activity: speed.active ? `${speed.at.para}:${speed.at.offset}:${speed.at.text}` : "",
  });

  // Spoiler safety: report the position as you read (reading_state → frontier). A chapter is
  // finished on its last page, or when 90% of a long chapter's pages were viewed.
  useEffect(() => {
    if (!chapter || !chapterId || speed.active || !restored || !shown) return;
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
  }, [chapter, chapterId, currentChapter, currentPage, totalPages, measuredChapter, rawChapterTitle, visibleRange, speed.active, restored, shown, reportPosition]);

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
    const scroller = settings.pageFlow === "scroll" ? readerContentRef.current?.querySelector(".reader-content") : null;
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
    if (isTTSActive || speed.active) stopAutoTurn();
  }, [isTTSActive, speed.active, stopAutoTurn]);
  const toggleAutoTurn = useCallback(() => {
    if (isImageBook || speed.active) return;
    if (isTTSActive) tts.actions.stop();
    flipAutoTurn();
  }, [isImageBook, speed.active, isTTSActive, tts.actions, flipAutoTurn]);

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
    "reader-original": () => { if (readingMode !== "off" && !isImageBook && !speed.active) flipOriginal(); },
    "reader-ruler": () => { if (!isImageBook) updateSetting("rulerOn", !settings.rulerOn); },
    "reader-auto-turn": toggleAutoTurn,
  });

  const seekPage = useCallback((p: number) => {
    navViaRef.current = "jump";
    resumeSaving();
    setCurrentPage(p);
  }, [resumeSaving]);

  /** From the contents, the player or Listen. A voice that was reading goes on there. */
  const speaking = tts.state.status === "playing" || tts.state.status === "synthesizing" || pendingPlay !== null;
  const chooseChapter = useCallback((i: number, quiet = false) => {
    resumeSaving();
    handleChapterChange(i, { via: "jump", quiet });
    if (speaking) setPendingPlay({ chapter: i, from: "start" });
  }, [speaking, handleChapterChange, resumeSaving]);

  /** Paragraph being read: the lit one, else the first on the page. */
  const here = lit >= visibleRange[0] && lit <= visibleRange[1] ? lit : visibleRange[0];

  // ── Reading aloud: from the paragraph being read, and on through chapters ─────────
  const startReading = useCallback((from: "start" | "here" = "here") => {
    if (isImageBook || tts.state.status === "playing" || tts.state.status === "synthesizing") return;
    stopSpeed();
    if (tts.state.status === "paused") { tts.actions.play(); return; }
    // Nothing to read on this page (a cover, the contents): the next chapter with words is found below.
    if (ttsItems.length === 0) { setPendingPlay({ chapter: null, from: "here" }); return; }
    const bottom = visibleRange[1];
    // What was heard on this page isn't read again.
    const index = from === "start" ? 0 : readMarkIndex >= here && readMarkIndex < bottom ? readMarkIndex + 1 : here;
    tts.actions.playFrom(index);
  }, [isImageBook, tts.state.status, tts.actions, stopSpeed, ttsItems.length, visibleRange, here, readMarkIndex]);
  const pauseReading = useCallback(() => {
    setPendingPlay(null);
    tts.actions.pause();
  }, [tts.actions]);

  const due = pendingPlay !== null && restored && !!chapter && (pendingPlay.chapter ?? currentChapter) === currentChapter && reveal === null;
  const laidOut = measuredChapter === currentChapter;
  useEffect(() => {
    if (!due || !pendingPlay) return;
    if (ttsItems.length === 0) {
      const next = currentChapter + 1;
      if (next < totalChapters && branchLockChapter === null) {
        handleChapterChange(next);
        setPendingPlay({ chapter: next, from: "start" });
      } else setPendingPlay(null);
      return;
    }
    // The first page has to be there to know where "here" is. Behind the library nothing waits for it.
    if (!voiceCast.settled || (pendingPlay.from === "here" && !laidOut)) return;
    const t = setTimeout(() => {
      setPendingPlay(null);
      startReading(pendingPlay.from);
    }, pendingPlay.from === "here" ? 120 : 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new page range must not start the wait again
  }, [due, pendingPlay, ttsItems.length, voiceCast.settled, laidOut]);

  const ttsError = tts.state.error;
  useEffect(() => {
    if (ttsError && !(mode === "listen" && settings.listenVoices)) notify({ text: ttsError });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per error
  }, [ttsError]);

  const onPrevChapter = !sim.active && currentChapter > 0 ? () => chooseChapter(currentChapter - 1, true) : null;
  const onNextChapter = !sim.active && currentChapter < totalChapters - 1 ? () => chooseChapter(currentChapter + 1, true) : null;

  // ── The columns and tabs around the text ──────────────────────────────────────────
  const tab: ReaderMode = isImageBook ? "text" : mode;
  const focusMode = settings.immersiveMode;
  const listenShown = tab === "listen" && !speed.active;

  // Paused, and read on by hand: the pause is over, so light, player and Play go by the page again.
  const pausedAway = tts.state.status === "paused" && !listenShown && session.shown && ttsParagraphIndex >= 0
    && (ttsParagraphIndex < visibleRange[0] || ttsParagraphIndex > visibleRange[1]);
  const stopVoice = tts.actions.stop;
  useEffect(() => {
    if (!pausedAway) return;
    // Columns opening or closing move the range for a moment.
    const t = setTimeout(stopVoice, 500);
    return () => clearTimeout(t);
  }, [pausedAway, stopVoice]);

  const right = side
    ?? (tab === "formatting" ? "formatting" : tab === "listen" ? (speed.active || !settings.listenVoices ? null : "voices") : settings.scenePinned && !isImageBook ? "help" : null);
  const crowded = !wide && right !== null;
  // Listening keeps its own choice: the text alone, until the chapters are asked for.
  const sleeveKey = tab === "listen" ? "listenSleeve" : "sleeve";
  const sleeveShown = nav.findOpen || (!focusMode && (crowded ? peek : settings[sleeveKey]));
  const rightShown = !focusMode && !(crowded && sleeveShown) ? right : null;
  const helpOpen = rightShown === "help";

  const { closeFind } = nav;
  const openSide = useCallback((next: Side | null) => {
    setSide(next);
    setPeek(false);
    if (next === null) return;
    if (!window.matchMedia(WIDE).matches) closeFind();
    updateSetting("immersiveMode", false);
  }, [closeFind]);
  const toggleSide = useCallback((s: Side) => openSide(rightShown === s ? null : s), [openSide, rightShown]);
  const closeHelp = useCallback(() => {
    openSide(null);
    if (tab === "text") updateSetting("scenePinned", false);
  }, [openSide, tab]);
  const toggleHelp = useCallback(() => {
    if (isImageBook) return;
    if (helpOpen) { closeHelp(); return; }
    // Beside the text it stays open for the next time; over another tab's column it is a visit.
    if (tab === "text") updateSetting("scenePinned", true);
    openSide(tab === "text" ? null : "help");
    updateSetting("immersiveMode", false);
  }, [isImageBook, helpOpen, closeHelp, openSide, tab]);
  const helpRequest = useAssistantRequests(filePath, () => openSide("help"));

  const chooseMode = useCallback((next: ReaderMode) => {
    stopSpeed();
    setMode(next);
    setSide(null);
    setPeek(false);
  }, [stopSpeed]);
  const beginSpeedReading = useCallback(() => {
    tts.actions.stop();
    setPendingPlay(null);
    setMode("listen");
    setSide(null);
    startSpeed();
  }, [tts.actions, startSpeed]);
  /** Done with it: the text is where the eye left off. */
  const endSpeedReading = useCallback(() => chooseMode("text"), [chooseMode]);
  const toggleBookmark = useCallback(() => void bookmarkState.toggleBookmark(), [bookmarkState]);
  const toggleFocusMode = useCallback(() => {
    // The bar shows while the keyboard is on it, so a clicked button must let go of it.
    const at = document.activeElement;
    if (!focusMode && at instanceof HTMLElement && at.closest("[data-reader-bar]")) at.blur();
    updateSetting("immersiveMode", !focusMode);
  }, [focusMode]);
  const toggleDark = useCallback(() => {
    if (settings.paperFollowsApp) setTheme({ appearance: appAppearance === "dark" ? "light" : "dark" });
    else updateSettings({ readingTheme: flippedPaper(paper) });
  }, [settings.paperFollowsApp, appAppearance, paper]);
  const hideSleeve = () => {
    closeFind();
    if (crowded) setPeek(false);
    else updateSetting(sleeveKey, false);
  };
  const toggleVoices = () => {
    const on = rightShown !== "voices";
    openSide(null);
    updateSettings({ listenVoices: on, immersiveMode: false });
  };
  const backToBook = useCallback(() => leaveTo({ view: "book", book: filePath }), [filePath]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  }, []);

  // ── Opened again, and left ─────────────────────────────────────────────────────────
  const [seenAsk, setSeenAsk] = useState(ask);
  if (seenAsk !== ask) {
    setSeenAsk(ask);
    setMode(session.mode);
    setSide(null);
    if (session.autoplay) setPendingPlay({ chapter: null, from: "here" });
  }
  const answered = useRef(first.ask);
  useEffect(() => {
    if (!totalChapters || answered.current === ask) return;
    answered.current = ask;
    if (session.reveal) navigateToRef(session.reveal);
  }, [ask, session.reveal, totalChapters, navigateToRef]);

  const { dismissAll } = nav;
  useEffect(() => {
    if (shown) return;
    // Behind the library only the voice goes on; what was open over the page is put away.
    dismissAll();
    stopSpeed();
    stopAutoTurn();
    setCompanion(null);
    if (document.fullscreenElement) void document.exitFullscreen();
  }, [shown, dismissAll, stopSpeed, stopAutoTurn]);

  // ── Speed reader ─────────────────────────────────────────────────────────────────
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

  usePlayerLink({
    book: session.book, chapterIndex: currentChapter, chapterTitle, items: ttsItems, state: tts.state, wordIndex: tts.activeWordIndex,
    pending: pendingPlay !== null, from: here, rate: settings.ttsRate, estimate: ttsMetrics.estimate,
    mode: tab, helpOpen, // From a contents page it goes on to the first chapter with words.
    silent: isImageBook || (!!chapter && ttsItems.length === 0 && !onNextChapter),
    play: startReading, pause: pauseReading, onPrev: onPrevChapter, onNext: onNextChapter,
    onSeekParagraph: (i) => tts.actions.playFrom(i),
    onSeekPage: (fraction) => {
      if (tts.state.status === "paused") tts.actions.stop();
      seekPage(Math.round(fraction * (totalPages - 1)));
    },
    onRateChange: (r) => updateSetting("ttsRate", r),
    onModeChange: chooseMode,
    onToggleHelp: toggleHelp,
  });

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
    notify({ text: "Saved to your quotes" });
  }, [chapter, filePath, currentChapter, chapterTitle, title, anchorsState, reworded, inAuthorWords, notify]);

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
  }, [filePath]);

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
  const sceneAvailable = settings.sceneCompanion && !isImageBook && !speed.active && !branchHere && !isTOCChapter(rawChapterTitle);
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
  }, [currentPage, currentChapter, shown]);

  /** An answer named someone: their card, beside the help column. */
  const showEntityFromHelp = useCallback((id: string, rect?: DOMRect) => {
    const x = window.innerWidth - 360;
    const y = window.innerHeight / 2 - 120;
    setEntityCard({ entityId: id, rect: rect ?? new DOMRect(x, y, 1, 20) });
  }, []);

  const movePage = (dir: 1 | -1) => {
    // Over the text in Listen, the arrows step through what is being read.
    if (listenShown) {
      if (isTTSActive) (dir > 0 ? tts.actions.skipNext : tts.actions.skipPrev)();
    } else (dir > 0 ? goNextPage : goPrevPage)();
  };
  useReaderKeys({
    next: () => movePage(1),
    prev: () => movePage(-1),
    space: (back) => {
      if (autoStatus !== "off") pauseAutoTurn();
      else if (!isImageBook && (isTTSActive || pendingPlay || listenShown || settings.pageFlow === "pages")) {
        if (pendingPlay || tts.state.status === "playing" || tts.state.status === "synthesizing") pauseReading();
        else startReading();
      } else movePage(back ? -1 : 1);
    },
    // The topmost thing first; the book itself never closes on Escape.
    escape: () => {
      if (speed.active) endSpeedReading();
      else if (nav.findOpen) closeFind();
      else if (sim.active) sim.exit();
      else if (focusMode) updateSetting("immersiveMode", false);
      else if (helpOpen) closeHelp();
      else if (side) openSide(null);
      else if (peek) setPeek(false);
      else if (autoStatus !== "off") stopAutoTurn();
      else if (isFullscreen) toggleFullscreen();
      else if (tts.state.status === "playing") tts.actions.pause();
    },
    leave: () => leaveReader(isListening()),
    bookmark: toggleBookmark,
    fullscreen: toggleFullscreen,
    help: isImageBook ? null : toggleHelp,
    focusMode: toggleFocusMode,
  });
  useWheelPages(readerContentRef, goNextPage, goPrevPage);

  const handleVisibleRange = useCallback((first: number, last: number) => {
    setVisibleRange((cur) => (cur[0] === first && cur[1] === last ? cur : [first, last]));
  }, []);


  const pageText = useMemo(() => {
    if (!pageRef || !chapter || rightShown !== "help") return null;
    const text = chapter.paras.slice(visibleRange[0], visibleRange[1] + 1).filter((p) => !p.hidden).map((p) => p.text).join("\n\n");
    return { ref: pageRef, text };
  }, [pageRef, chapter, visibleRange, rightShown]);

  // Last page of a chapter long enough for a check-in, and nothing else going on.
  const hasStory = (i: number) => (chapters[i]?.paras.reduce((n, p) => n + p.text.length, 0) ?? 0) >= QUIZ_MIN_CHARS;
  const plain = !isImageBook && !sim.active && !speed.active;
  const endOfChapter = plain && !isTTSActive && laidOut && currentPage === totalPages - 1 && hasStory(currentChapter) ? currentChapter : null;
  const justStarted = !isImageBook && !!frontier && !chapters.slice(0, frontier.chapterIndex + 1).some((_, i) => hasStory(i));

  const numbered = Object.keys(chapterLabels).length;
  const place = totalChapters > 0 ? placeLabel({
    chapter: currentChapter, page: currentPage, totalPages, totalChapters,
    ...(numbered > 0 ? { number: chapterLabels[currentChapter] ?? null, numbered } : {}),
  }) : null;
  const progress = bookProgress({ chapterIndex: currentChapter, totalChapters, page: currentPage, totalPages, number: chapterLabels[currentChapter] ?? null, numbered });
  const speech = { voice: settings.ttsVoice, rate: settings.ttsRate, pitch: settings.ttsPitch, volume: settings.ttsVolume };
  const bookmarked = !!bookmarkState.currentBookmark;
  const scrolls = settings.pageFlow === "scroll";
  const chooseFormatting = () => chooseMode("formatting");
  const openQuotes = () => leaveTo({ view: "notebook", book: filePath });

  return (
    <div className="flex h-full overflow-hidden bg-canvas text-label">
      {sleeveShown && (
        <Sleeve
          filePath={filePath}
          title={title}
          author={author}
          cover={session.book.cover}
          nav={nav}
          chapterCount={totalChapters}
          chapterLabels={chapterLabels}
          chapterMinutes={chapterMinutes}
          currentChapter={currentChapter}
          readUpTo={frontier?.chapterIndex ?? -1}
          bookmarks={bookmarkState.bookmarks}
          onBack={backToBook}
          onHide={hideSleeve}
          onSelectChapter={(i) => chooseChapter(i)}
          onOpenBookmark={(b) => {
            const a = bookmarkState.anchorOf.get(String(b.id));
            if (a) navigateToRef(a, b.chapterIndex);
            else handleChapterChange(b.chapterIndex, { via: "jump" });
          }}
          onRemoveBookmark={bookmarkState.removeBookmark}
        />
      )}

      <main data-reader-paper={paper} data-appearance={paperAppearance(paper)} style={paperTokens(paper)} className="relative flex min-w-0 flex-1 flex-col bg-canvas text-label transition-colors duration-200">
        <ToolBar
          text={isImageBook ? null : {
            mode: tab,
            onModeChange: chooseMode,
            wording: {
              mode: readingMode,
              onModeChange: chooseReadingMode,
              showingOriginal: peekOriginal,
              onShowOriginalChange: setPeekOriginal,
              working: rewording,
              noKey,
              onOpenFormatting: chooseFormatting,
            },
            speedReader: speed.active,
            onSpeedReaderChange: (on) => (on ? beginSpeedReading() : stopSpeed()),
            fontSize: settings.fontSize,
            onFontSizeChange: (size) => updateSetting("fontSize", size),
            settingsOpen: rightShown === "settings",
            onToggleSettings: () => toggleSide("settings"),
            helpOpen,
            onToggleHelp: toggleHelp,
            voicesOpen: rightShown === "voices",
            onToggleVoices: toggleVoices,
            trackOpen: settings.listenTrack && !focusMode,
            onToggleTrack: () => updateSettings({ listenTrack: focusMode || !settings.listenTrack, immersiveMode: false }),
            onHideSleeve: hideSleeve,
          }}
          sleeveHidden={!sleeveShown}
          onShowSleeve={() => {
            if (crowded) setPeek(true);
            else updateSettings({ [sleeveKey]: true, immersiveMode: false });
          }}
          onBack={backToBook}
          status={<ReaderStatus filePath={filePath} chapterLabel={chapterLabel} onOpenFormatting={chooseFormatting} />}
          place={{ timeLeft: sim.active ? null : timeLeft, page: currentPage, pages: totalPages, chapter: place, progress, onSeekPage: sim.active ? undefined : seekPage, onGoTo: nav.openGoTo }}
          dark={paperAppearance(paper) === "dark"}
          onToggleDark={toggleDark}
          bookmarked={bookmarked}
          onToggleBookmark={toggleBookmark}
          more={{
            bookmarked,
            onToggleBookmark: toggleBookmark,
            onOpenNotebook: () => openSide("notebook"),
            onOpenQuotes: openQuotes,
            onOpenBranches: sim.branches.length > 0 ? () => openSide("branches") : undefined,
            onGoTo: nav.openGoTo,
            aids: isImageBook ? null : {
              speedReader: beginSpeedReading,
              autoTurn: { on: autoStatus !== "off", toggle: toggleAutoTurn },
              ruler: { on: settings.rulerOn, toggle: () => updateSetting("rulerOn", !settings.rulerOn) },
            },
            onFocusMode: toggleFocusMode,
            fullscreen: isFullscreen,
            onToggleFullscreen: toggleFullscreen,
          }}
          focusMode={focusMode}
          ruled={ruled && !listenShown}
        />

        <div className="relative min-h-0 flex-1">
          <div
            ref={readerContentRef}
            inert={listenShown}
            className="relative h-full overflow-hidden"
            onClickCapture={(e) => {
              // A footnote or link inside a highlight stays a link.
              const hit = (e.target as Element).closest("[data-link]") ? null : markAt(e);
              if (!hit) return;
              e.stopPropagation();
              setMarkTarget(hit);
            }}
          >
            {pipeline.status === "error" ? (
              <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                <h2 className="text-title">This book couldn’t be opened</h2>
                <p className="mt-1.5 max-w-md text-base text-label-secondary">{pipeline.error || "The file may have been moved, renamed or damaged."}</p>
                <Button variant="secondary" className="mt-5" onClick={backToBook}>Back to book</Button>
              </div>
            ) : !book || !chapter ? <Opening slow={!book} />
            : onContentsPage ? (
              <div className="h-full overflow-y-auto px-8">
                <BookTableOfContents toc={book.toc ?? []} currentChapter={currentChapter} titles={displayTitles} onSelectChapter={(i) => chooseChapter(i)} />
              </div>
            ) : (
              <TextContent
                chapterTitle={chapterTitle}
                paras={chapter.paras}
                chapterId={chapterId}
                truncateAfter={branchHere ? sim.truncateAt : null}
                extraParagraphs={extraParagraphs}
                paper={paper}
                lyrics={settings.lyrics}
                covered={listenShown}
                onLit={setLit}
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
                onScrolledUnder={setRuled}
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
                onPlayFromParagraph={isImageBook ? undefined : (idx) => { stopSpeed(); tts.actions.playFrom(idx); }}
                filePath={filePath}
                chapterIndex={currentChapter}
                onEntityClick={prefs?.knowledge ? handleEntityClick : undefined}
                onEntityContextMenu={prefs?.knowledge ? handleEntityContextMenu : undefined}
                simulateMode={branchHere}
                simulateInputVisible={branchHere && !sim.pending}
                simulateGenerating={branchHere && sim.pending}
                onSimulateSubmit={(text) => void sim.submit(text)}
                branchEntityName={sim.active?.entityName}
                simulateChoices={branchHere ? sim.choices : []}
                commentsEnabled={commentsUI}
                commentsByPara={commentsByPara}
                onAddComment={handleAddComment}
                onDeleteComment={handleDeleteComment}
                selectionActions={pageActions}
                speedReaderActive={speed.active}
                speedReaderParaIndex={speed.at.para}
                speedReaderChunkText={speed.at.text}
                speedReaderChunkOffset={speed.at.offset}
              />
            )}
          </div>
          {settings.sceneAmbience && !isImageBook && !branchHere && !speed.active && <SceneAmbience mood={scene?.mood ?? null} />}
          {/* The text keeps its place underneath and follows the voice. */}
          {listenShown && (
            <div className="absolute inset-0 z-20 flex bg-canvas">
              <ListenView
                chapterTitle={chapterTitle}
                chapter={ttsChapter}
                items={ttsItems}
                state={tts.state}
                actions={tts.actions}
                activeWordIndex={tts.activeWordIndex}
                cast={voiceCast}
                fullCast={settings.ttsFullCast}
                voices={tts.voices}
                narrator={settings.ttsVoice}
                rate={settings.ttsRate}
                highlightMode={settings.ttsHighlightMode}
                showTrack={settings.listenTrack && !focusMode}
                onHideTrack={() => updateSetting("listenTrack", false)}
                showReadMark={settings.ttsShowReadMark}
                readMarkIndex={readMarkIndex}
                fromParagraph={here}
                estimatedSeconds={ttsProgress.estimatedSeconds}
                fontFamily={settings.fontFamily}
                fontSize={settings.fontSize}
                lineHeight={settings.lineHeight}
                onPrevChapter={onPrevChapter}
                onNextChapter={onNextChapter}
              />
            </div>
          )}
        </div>

        {speed.active && (
          <SpeedReaderView
            chunks={speed.chunks}
            chapterKey={currentChapter}
            startPara={here}
            onExit={endSpeedReading}
            onChapterEnd={handleSpeedReaderChapterEnd}
            onReadProgress={handleSpeedReaderReadProgress}
            onChunkChange={speed.onChunk}
          />
        )}
        {!speed.active && !listenShown && (
          <PageFoot
            pages={scrolls || focusMode || onContentsPage ? null : {
              page: currentPage,
              count: totalPages,
              onPrev: !sim.active && (currentPage > 0 || currentChapter > 0) ? goPrevPage : null,
              onNext: !sim.active && (currentPage < totalPages - 1 || currentChapter < totalChapters - 1) ? goNextPage : null,
            }}
            back={nav.offerBack ? { go: nav.back, dismiss: nav.dismissBack } : null}
            branch={sim.active ? { name: sim.active.entityName ?? sim.active.title, onExit: sim.exit } : null}
            autoTurn={autoStatus !== "off" ? <AutoTurnControl auto={auto} wpm={settings.autoTurnWpm} onWpmChange={(w) => updateSetting("autoTurnWpm", w)} /> : null}
          />
        )}
      </main>

      {rightShown === "help" && (
        <HelpColumn
          filePath={filePath}
          bookTitle={title}
          chapterIndex={currentChapter}
          page={pageText}
          scene={sceneAvailable ? scene : null}
          actions={sceneActions}
          wikiEnabled={!prefs || prefs.knowledge}
          onEnableWiki={aiSettings?.hasKey ? () => void setPrefs({ knowledge: true }) : undefined}
          onOpenFormatting={chooseFormatting}
          upTo={frontierLabel}
          request={helpRequest}
          onReveal={(ref) => navigateToRef(ref)}
          onOpenEntity={showEntityFromHelp}
          onOpenBuddy={(threadId) => leaveTo({ view: "buddy", book: filePath, ...(threadId ? { threadId } : {}) })}
          onOpenCompanion={setCompanion}
          speech={speech}
          onListen={tts.actions.pause}
          onClose={closeHelp}
        />
      )}
      {rightShown === "settings" && (
        <TextSettingsPanel settings={settings} onChange={updateSettings} paper={paper} autoTurnOn={autoStatus !== "off"} onAutoTurnChange={toggleAutoTurn} onClose={() => openSide(null)} />
      )}
      {rightShown === "branches" && (
        <BranchColumn
          branches={sim.branches}
          activeId={sim.active?.id}
          chapterLabel={chapterLabel}
          onOpen={(b) => {
            void sim.load(b.id);
            navigateToRef(b.ref, b.chapterIndex, true);
          }}
          onDelete={(id) => void sim.remove(id)}
          onClose={() => openSide(null)}
        />
      )}
      {rightShown === "voices" && (
        <VoicePanel
          onClose={toggleVoices}
          state={tts.state}
          voices={tts.voices}
          selectedVoice={settings.ttsVoice}
          onVoiceChange={(v) => updateSetting("ttsVoice", v)}
          rate={settings.ttsRate}
          onRateChange={(r) => updateSetting("ttsRate", r)}
          volume={settings.ttsVolume}
          onVolumeChange={(v) => updateSetting("ttsVolume", v)}
          highlightMode={settings.ttsHighlightMode}
          onHighlightModeChange={(m) => updateSetting("ttsHighlightMode", m)}
          autoAdvance={settings.ttsAutoAdvance}
          onAutoAdvanceChange={(a) => updateSetting("ttsAutoAdvance", a)}
          showReadMark={settings.ttsShowReadMark}
          onShowReadMarkChange={(on) => updateSetting("ttsShowReadMark", on)}
          chapterChars={chapterChars}
          sample={ttsChapter?.paras[visibleRange[0]]?.speech?.text ?? ""}
          fullCast={settings.ttsFullCast}
          onFullCastChange={(on) => updateSetting("ttsFullCast", on)}
          castStatus={voiceCast.status}
          cast={voiceCast.heardUpTo(Math.max(visibleRange[1], isTTSActive ? ttsParagraphIndex : -1))}
          onCastVoiceChange={voiceCast.setVoice}
          onCastVoiceReset={voiceCast.resetVoice}
          onListenToRecap={frontier && frontier.chapterIndex >= 0 ? () => {
            tts.actions.pause();
            setSpokenRecap((cur) => ({ id: cur.id + 1, open: true }));
          } : undefined}
        />
      )}
      {rightShown === "formatting" && (
        <FormattingPanel
          filePath={filePath}
          chapterIndex={currentChapter}
          totalChapters={totalChapters}
          chapterLabel={chapterLabel}
          readingMode={readingMode}
          onReadingModeChange={chooseReadingMode}
          rewriteState={rewriteState}
          rewriteError={chapterAI.status?.errors?.rewrite}
          onRetryRewrite={() => void chapterAI.retry("rewrite")}
          showingOriginal={peekOriginal}
          onShowOriginalChange={setPeekOriginal}
          gameElements={settings.gameElements}
          onGameElementsChange={(on) => updateSetting("gameElements", on)}
          sceneCompanion={settings.sceneCompanion}
          onSceneCompanionChange={(on) => updateSetting("sceneCompanion", on)}
          sceneAmbience={settings.sceneAmbience}
          onSceneAmbienceChange={(on) => updateSetting("sceneAmbience", on)}
          onOpenWiki={() => openWiki()}
          onOpenStyleDictionary={() => leaveTo({ view: "style-dictionary", book: filePath })}
        />
      )}
      {/* The notes column when it is open, the popover on a highlight, the share card. */}
      <ReaderNotes
        filePath={filePath} title={title} author={author} titles={displayTitles}
        highlights={highlights} anchorsState={anchorsState} bookmarkState={bookmarkState}
        open={rightShown === "notebook"} onClose={() => openSide(null)}
        target={markTarget} onTargetChange={setMarkTarget}
        onJump={navigateToRef}
        notify={notify}
      />

      <NavigationLayer nav={nav} fontFamily={settings.fontFamily} where={`You’re ${Math.round(progress)}% through, in ${chapterTitle}`} />
      <SceneFocus entityId={sceneFocus} />
      <ReaderCompanions
        filePath={filePath}
        bookTitle={title}
        view={companion}
        onViewChange={setCompanion}
        onOpenChange={setCompanionOpen}
        chapterLabel={chapterLabel}
        onReveal={(ref, i) => navigateToRef(ref, i)}
        onReadCleanedUp={readingMode === "off" ? () => chooseReadingMode("clean") : undefined}
        frontier={frontier}
        endOfChapter={endOfChapter}
        justStarted={justStarted}
        roomForOffer={shown && plain && !focusMode}
      />
      <ReaderPopovers
        filePath={filePath}
        title={title}
        lexicon={lexicon}
        chapterLabel={chapterLabel}
        card={entityCard}
        onCardChange={setEntityCard}
        menu={entityMenu}
        onMenuChange={setEntityMenu}
        define={define}
        onDefineChange={setDefine}
        findEntityByName={findEntityByName}
        onSimulate={startSimulate}
        onCompanion={setCompanion}
        onOpenWiki={openWiki}
        recapOnReopen={!!prefs?.recapOnReopen}
        spokenRecap={spokenRecap}
        onSpokenRecapClose={() => setSpokenRecap((cur) => ({ ...cur, open: false }))}
        speech={speech}
        onListen={tts.actions.pause}
      />
      <NoticeToast notice={notice} onHide={hideNotice} className="bottom-26" />
    </div>
  );
}

/** While the text is on its way. Shown only when it takes a moment, so quick chapters don't flicker. */
function Opening({ slow }: { slow: boolean }) {
  return (
    <div role="status" aria-label="Opening the book" className={`mx-auto max-w-2xl animate-fade-in px-8 pt-20 ${slow ? "" : "[animation-delay:400ms] [animation-fill-mode:backwards]"}`}>
      <div className="h-8 w-2/3 rounded-md bg-fill-secondary" />
      {[100, 96, 88, 0, 100, 92, 64].map((w, i) => (
        <div key={i} className="mt-5 h-4 rounded-sm bg-fill-tertiary" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
