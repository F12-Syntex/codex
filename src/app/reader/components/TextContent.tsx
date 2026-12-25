"use client";

import { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from "react";
import { X, ArrowRight } from "@/components/icons";
import type { RenderedPara } from "@shared/pipeline/types";
import type { BranchChoice } from "@shared/assistant/types";
import { Button } from "@/components/ui/button";
import { TypingDots } from "@/components/ui/typing-dots";
import type { SelectionActions } from "@/lib/assistant/selection";
import { AI_FORMATTING_STYLES } from "@/lib/ai-formatting-css";
import { GAME_ELEMENT_STYLES } from "@/lib/game-elements-css";
import { GAME_CARD_PLANES } from "../lib/game-cards";
import { wordRange } from "./listen/word-range";
import { CommentInput } from "./CommentInput";
import { CommentAvatar, ImageParagraph, Paragraph } from "./Paragraph";
import type { PageFlow, ReadingTheme, TTSStatus, TTSHighlightMode } from "../lib/types";
import { SelectionToolbar } from "./SelectionToolbar";
import { flashPassage } from "../lib/highlight-selection";
import { hyphenateHtml, type ParaIndent, type TextAlign } from "@shared/reader-comfort";
import { paperBase } from "../lib/theme";
import { hasNativeHyphens } from "../lib/native-hyphens";
import { usePageAnchor, type PositionControl } from "../hooks/usePageAnchor";
import { useScrollFlow } from "../hooks/useScrollFlow";
import { useLitPara } from "../hooks/useLitPara";
import { scrollPages } from "@shared/reader-comfort";
import { ReadingRuler, type RulerSettings } from "./ReadingRuler";

/** Fine typography (Text settings); lengths in em. */
export interface Typography {
  letterSpacing: number;
  wordSpacing: number;
  textAlign: TextAlign;
  hyphenate: boolean;
  paraIndent: ParaIndent;
}

/** A margin note on a paragraph: AI (artifact, read-only) or the user's (annotation). */
export interface ReaderComment {
  key: string;
  author: "ai" | "user";
  text: string;
  /** Annotation id (user comments). */
  id?: number;
}

interface TextContentProps {
  chapterTitle: string;
  /** The rendered chapter's paragraphs (`RenderedChapter.paras`, same order as the source).
   *  Hidden (dropped/merged) paragraphs are skipped. `data-para-idx` = index into this array. */
  paras: RenderedPara[];
  chapterId: string | null;
  /** Show only paragraphs up to this index (a "what if" branch point), then `extraParagraphs`. */
  truncateAfter?: number | null;
  /** Safe html (sanitized in main, lexicon applied) appended after the paragraphs. */
  extraParagraphs?: string[];
  /** Live preview of a branch continuation being written. */
  streamText?: string;
  paper: ReadingTheme;
  /** The paragraph being read in full ink, the ones around it a step back. */
  lyrics: boolean;
  /** Another view stands over the text, which keeps its place underneath. */
  covered?: boolean;
  /** Which paragraph that is (-1 = none). Pass a stable function. */
  onLit: (index: number) => void;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  paraSpacing: number;
  padding: number;
  maxTextWidth: number;
  typography: Typography;
  /** Keeps the page on the same words through layout changes (`useReadingPosition`). */
  position: PositionControl;
  ruler?: (RulerSettings & { onTurn: (dir: "next" | "prev") => void }) | null;
  animated: boolean;
  /** Turn pages, or scroll the chapter as one column. */
  flow: PageFlow;
  /** Scroll flow: the page scrolled to. `byHand`: not a jump or a page key. */
  onScrolled?: (page: number, byHand: boolean) => void;
  /** Scroll flow: scrolled on past the end or the start of the chapter. */
  onPastEdge?: (dir: "next" | "prev") => void;
  /** Scroll flow: what comes after this chapter (null = the end of the book). */
  nextChapterTitle?: string | null;
  currentPage: number;
  totalPages: number;
  onMeasure: (totalPages: number) => void;
  /** The first line has left the top of the page. */
  onScrolledUnder?: (under: boolean) => void;
  /** First and last paragraph index visible on the current page. */
  onVisibleRangeChange?: (first: number, last: number) => void;
  onPageRequest?: (page: number) => void;
  /** Turn to the page showing this paragraph index, then call `onRevealed`. */
  revealParaIndex?: number | null;
  /** Mark (`data-hl-id`) inside that paragraph to land on, when it starts on a later page. */
  revealMark?: string;
  /** The spot inside that paragraph to show (a paragraph can span pages). Default: its start. */
  revealLocate?: (paraEl: HTMLElement) => Range | null;
  onRevealed?: () => void;
  ttsStatus?: TTSStatus;
  /** Paragraph index being read aloud (-1 = none). */
  ttsParagraphIndex?: number;
  /** DOM word index (speech token → `domWord`) in that paragraph. */
  ttsActiveWordIndex?: number;
  /** Paragraphs up to this index are marked read (-1 = none). */
  ttsHighWaterMark?: number;
  ttsHighlightMode?: TTSHighlightMode;
  ttsShowReadMark?: boolean;
  onPlayFromParagraph?: (paraIndex: number) => void;
  filePath: string;
  chapterIndex: number;
  /** Entity highlights are in the html (pipeline layer 5/6); these handle clicks on them. */
  onEntityClick?: (entityId: string, rect: DOMRect, paraIndex: number) => void;
  onEntityContextMenu?: (entityId: string, x: number, y: number, paraIndex: number) => void;
  simulateMode?: boolean;
  simulateInputVisible?: boolean;
  simulateGenerating?: boolean;
  onSimulateSubmit?: (text: string) => void;
  branchEntityName?: string;
  simulateChoices?: BranchChoice[];
  /** Show margin-note badges and the "add note" affordance. */
  commentsEnabled?: boolean;
  /** Comments by paragraph index (already resolved through merges/drops). */
  commentsByPara?: Map<number, ReaderComment[]>;
  onAddComment?: (paraIndex: number, text: string) => void;
  onDeleteComment?: (comment: ReaderComment) => void;
  selectionActions: SelectionActions;
  // Speed reader overlay
  speedReaderActive?: boolean;
  speedReaderParaIndex?: number;
  speedReaderChunkText?: string;
  speedReaderChunkOffset?: number;
}

/*
 * Paginated two-column text renderer (or, with `flow="scroll"`, one scrolling column).
 *
 * Layout:
 *   outerRef   — full-height container with padding, overflow:hidden
 *   └─ clipper — clipped to exactly pageWidth × contentHeight (plus the badge gutter on the right), mx-auto
 *      └─ slider — position:absolute, column-width layout, translateX with CSS transition
 *
 * Scrolling, outerRef is the scroller and the clipper and slider take the height of the text, so
 * the overlays (drawn relative to the clipper) travel with it. See useScrollFlow.
 */

/** Comment badges sit this far into the column gap / page margin (badge 10px off the column + up to 34px). */
const BADGE_GUTTER = 44;

/** Narrower than this and the page is one column. */
const TWO_COLUMNS_FROM = 1060;

const EMPTY_COMMENTS = new Map<number, ReaderComment[]>();

export function TextContent({
  chapterTitle,
  paras,
  chapterId,
  truncateAfter = null,
  extraParagraphs = [],
  streamText = "",
  paper,
  lyrics,
  covered = false,
  onLit,
  fontFamily,
  fontSize,
  lineHeight,
  paraSpacing,
  padding,
  maxTextWidth,
  typography,
  position,
  ruler = null,
  animated,
  flow,
  onScrolled,
  onPastEdge,
  nextChapterTitle,
  currentPage,
  totalPages,
  onMeasure,
  onScrolledUnder,
  onVisibleRangeChange,
  onPageRequest,
  revealParaIndex = null,
  revealMark,
  revealLocate,
  onRevealed,
  ttsStatus,
  ttsParagraphIndex = -1,
  ttsActiveWordIndex = -1,
  ttsHighWaterMark = -1,
  ttsHighlightMode = "both",
  ttsShowReadMark = true,
  onPlayFromParagraph,
  filePath,
  chapterIndex,
  onEntityClick,
  onEntityContextMenu,
  simulateMode = false,
  simulateInputVisible = false,
  simulateGenerating = false,
  onSimulateSubmit,
  branchEntityName,
  simulateChoices = [],
  commentsEnabled = false,
  commentsByPara = EMPTY_COMMENTS,
  onAddComment,
  onDeleteComment,
  selectionActions,
  speedReaderActive = false,
  speedReaderParaIndex = -1,
  speedReaderChunkText,
  speedReaderChunkOffset = 0,
}: TextContentProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const clipperRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const simInputRef = useRef<HTMLInputElement>(null);
  const [simInputValue, setSimInputValue] = useState("");

  // Comment state
  const [expandedCommentPara, setExpandedCommentPara] = useState<number | null>(null);
  const [commentInput, setCommentInput] = useState("");
  const [addingCommentPara, setAddingCommentPara] = useState<number | null>(null);

  // What the page shows: visible paragraphs (up to a branch point), by index.
  const shown = useMemo(() => {
    const out: { i: number; p: RenderedPara }[] = [];
    paras.forEach((p, i) => {
      if (p.hidden) return;
      if (truncateAfter !== null && i > truncateAfter) return;
      out.push({ i, p });
    });
    // The parser often repeats the chapter title as the first paragraph: the heading shows it.
    if (out.length > 0 && isTitleParagraph(out[0].p.html, chapterTitle)) out.shift();
    return out;
  }, [paras, truncateAfter, chapterTitle]);

  const hasAiFormatting = useMemo(
    () => shown.some(({ p }) => p.html.includes("ai-fmt-")) || extraParagraphs.some((h) => h.includes("ai-fmt-")),
    [shown, extraParagraphs],
  );

  // Auto-focus simulate input when it becomes visible
  useEffect(() => {
    if (simulateInputVisible && simInputRef.current) {
      setTimeout(() => simInputRef.current?.focus(), 300);
    }
  }, [simulateInputVisible, extraParagraphs.length]);

  const [pageWidth, setPageWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [contentFitsSingleCol, setContentFitsSingleCol] = useState(false);
  const singleColFrozenRef = useRef(false);
  /** Margin above and below the text. The bar above has its own room, so it is smaller than at the sides. */
  const [padY, setPadY] = useState(0);
  /** Paragraphs on the page (pages mode). */
  const [pageRange, setPageRange] = useState<[number, number]>([0, 0]);

  const scrolling = flow === "scroll";
  const columnGap = 48;
  const forceSingleCol = containerWidth > 0 && containerWidth < TWO_COLUMNS_FROM;
  const useSingleCol = scrolling || forceSingleCol || contentFitsSingleCol;
  // In single-col mode clamp column to at least 800px so CSS columns won't split
  const colWidth = useSingleCol
    ? Math.max(pageWidth, 800)
    : Math.max(1, Math.floor((pageWidth - columnGap) / 2));
  const stride = pageWidth + columnGap;
  /** A page key keeps two lines of the screen before, so the eye finds its place. */
  const scrollStride = Math.max(1, contentHeight - Math.round(fontSize * lineHeight * 2));
  const { letterSpacing, wordSpacing, textAlign, hyphenate, paraIndent } = typography;
  /** Everything that can move text without changing it. */
  const layoutKey = [
    fontFamily, fontSize, lineHeight, paraSpacing, letterSpacing, wordSpacing, textAlign, hyphenate, paraIndent,
    pageWidth, contentHeight, colWidth, extraParagraphs.length, simulateMode, simulateInputVisible, flow,
  ].join("|");
  const laidOut = pageWidth > 0 && contentHeight > 0;
  const pages = usePageAnchor({
    control: position, sliderRef, chapterId, currentPage, stride: laidOut && !scrolling ? stride : 0, layoutKey, content: shown,
  });
  const scroll = useScrollFlow({
    enabled: scrolling, control: position, scrollerRef: outerRef, sliderRef, chapterId, currentPage,
    viewHeight: laidOut ? contentHeight : 0, stride: scrollStride, layoutKey, content: shown, animated,
    onScrolled, onVisibleRange: onVisibleRangeChange, onPastEdge, covered, arrowKeys: !ruler,
  });
  const { scrollToY } = scroll;
  const relocate = scrolling ? scroll.relocate : pages.relocate;
  /** Scrolling: bring a paragraph into view, unless enough of it already is. */
  const followPara = useCallback((el: HTMLElement) => {
    const view = outerRef.current;
    if (!view) return;
    const top = el.offsetTop - view.scrollTop;
    if (top < 0 || top > contentHeight * 0.7) scrollToY(el.offsetTop - contentHeight * 0.2);
  }, [contentHeight, scrollToY]);
  /** Same for a line further down a long paragraph (`y` in slider space). */
  const followLine = useCallback((y: number) => {
    const view = outerRef.current;
    if (!view) return;
    const top = y - view.scrollTop;
    const line = fontSize * lineHeight;
    if (top > contentHeight - line * 2 && top < contentHeight + line * 3) scrollToY(y - contentHeight * 0.2);
  }, [contentHeight, fontSize, lineHeight, scrollToY]);
  useLitPara({
    enabled: lyrics && !ruler && !speedReaderActive, covered, scrolling, scrollerRef: outerRef, sliderRef,
    spoken: ttsStatus && ttsStatus !== "idle" ? ttsParagraphIndex : -1,
    range: pageRange, layoutKey, content: shown, onLit,
  });
  /** Distance between the left edges of adjacent layout columns. */
  const columnPitch = useSingleCol ? stride : stride / 2;

  // ── Layout measurement ──────────────────────────────

  const measure = useCallback(() => {
    const outer = outerRef.current;
    const slider = sliderRef.current;
    if (!outer || !slider) return;

    const outerW = outer.clientWidth;
    // Comment badges hang in the right margin: keep at least that much room beside the page.
    const sidePad = commentsEnabled ? Math.max(padding, BADGE_GUTTER + 4) : padding;
    const innerW = outerW - sidePad * 2;
    const edge = Math.min(padding, scrolling ? 24 : Math.round(outer.clientHeight * 0.06));
    const innerH = outer.clientHeight - edge * 2;
    // Measure: a column never exceeds maxTextWidth or 70ch. A single-column
    // page is one such column; a two-column spread is two plus the gap.
    const colMax = Math.min(maxTextWidth, Math.round(70 * (measureCh(fontFamily, fontSize) + letterSpacing * fontSize)));
    const singleCol = scrolling || outerW < TWO_COLUMNS_FROM || singleColFrozenRef.current;
    const pw = Math.max(1, Math.min(innerW, singleCol ? colMax : colMax * 2 + columnGap));

    setContainerWidth(outerW);
    setPageWidth(pw);
    setContentHeight(innerH);
    setPadY(edge);
  }, [padding, maxTextWidth, columnGap, fontFamily, fontSize, letterSpacing, commentsEnabled, scrolling]);

  // Count pages from the laid-out DOM. Runs after every commit that can change the layout, so the
  // count always matches the columns on screen (a count read before the new column width was
  // committed produced phantom pages — and a blank page when turning back to "the last" one).
  const countPages = useCallback(() => {
    const slider = sliderRef.current;
    if (!slider || pageWidth <= 0 || contentHeight <= 0) return;
    if (scrolling) {
      const view = outerRef.current;
      if (view) onMeasure(scrollPages({ max: view.scrollHeight - view.clientHeight, stride: scrollStride }));
      return;
    }
    const scrollW = slider.scrollWidth;
    const pages = Math.max(1, Math.ceil(scrollW / (pageWidth + columnGap)));
    onMeasure(pages);

    // Detect if all content fits in a single column (only evaluate once per chapter)
    if (!singleColFrozenRef.current && shown.length > 0) {
      const twoColW = Math.max(1, Math.floor((pageWidth - columnGap) / 2));
      if (pages === 1 && scrollW <= twoColW + 20) {
        singleColFrozenRef.current = true;
        setContentFitsSingleCol(true);
      }
    }
  }, [pageWidth, contentHeight, columnGap, onMeasure, shown.length, scrolling, scrollStride]);

  useLayoutEffect(() => {
    countPages();
  }, [countPages, layoutKey, colWidth, shown, extraParagraphs, streamText, fontFamily, fontSize, lineHeight, paraSpacing, simulateMode, simulateGenerating, simulateInputVisible]);

  // Late layout shifts: web fonts swapping in, images decoding.
  useEffect(() => {
    const slider = sliderRef.current;
    let alive = true;
    void document.fonts?.ready.then(() => { if (alive) { countPages(); relocate(); } });
    const onLoad = () => { countPages(); relocate(); };
    slider?.addEventListener("load", onLoad, true);
    return () => {
      alive = false;
      slider?.removeEventListener("load", onLoad, true);
    };
  }, [countPages, relocate]);


  useEffect(() => {
    measure();
  }, [measure, shown, extraParagraphs, streamText, fontFamily, fontSize, lineHeight, paraSpacing]);

  // Re-measure when column mode changes so page count is recalculated with correct CSS
  useEffect(() => {
    measure();
  }, [useSingleCol, measure]);

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(outer);
    return () => ro.disconnect();
  }, [measure]);

  // Report the paragraphs visible on the current page (bookmarks, frontier, "read from here").
  useEffect(() => {
    const slider = sliderRef.current;
    if (scrolling || !slider || stride <= 0 || !onVisibleRangeChange) return;
    const pageStart = currentPage * stride;
    const pageEnd = pageStart + pageWidth;
    let first = -1;
    let last = -1;
    for (const el of slider.querySelectorAll<HTMLElement>("[data-para-idx]")) {
      const left = el.offsetLeft;
      const right = left + el.offsetWidth;
      if (right > pageStart && left < pageEnd) {
        const idx = parseInt(el.getAttribute("data-para-idx") ?? "0", 10);
        if (first < 0) first = idx;
        last = idx;
      } else if (first >= 0) {
        break;
      }
    }
    onVisibleRangeChange(Math.max(0, first), Math.max(0, last));
    setPageRange((cur) => (cur[0] === first && cur[1] === last ? cur : [first, last]));
  }, [scrolling, currentPage, stride, pageWidth, onVisibleRangeChange, shown, totalPages, layoutKey]);

  // Reveal a paragraph (bookmark, citation, branch): turn to its page once laid out.
  useEffect(() => {
    // Before the first measure the column has no width, and everything seems to lie at the end.
    if (revealParaIndex === null || revealParaIndex < 0 || !laidOut) return;
    const slider = sliderRef.current;
    if (!slider) return;
    // The chapter title repeated as a paragraph isn't rendered: show the one after it.
    const el = slider.querySelector<HTMLElement>(`[data-para-idx="${revealParaIndex}"]`)
      ?? Array.from(slider.querySelectorAll<HTMLElement>("[data-para-idx]")).find((x) => Number(x.dataset.paraIdx) > revealParaIndex);
    if (!el) return;
    const mark = revealMark ? el.querySelector(`[data-hl-id="${CSS.escape(revealMark)}"]`) : null;
    const spot = (mark ?? revealLocate?.(el))?.getClientRects()[0];
    if (scrolling) {
      const y = spot ? spot.top - slider.getBoundingClientRect().top : el.offsetTop;
      scrollToY(y - contentHeight * 0.2, false);
      onRevealed?.();
      if (mark || !revealLocate) flashPassage(mark ?? el);
      return;
    }
    const left = spot ? spot.left - slider.getBoundingClientRect().left : el.offsetLeft;
    const page = Math.floor((Math.max(0, left) + 1) / stride);
    if (page >= 0 && page < totalPages) {
      onPageRequest?.(page);
      onRevealed?.();
      // A located spot (search match, link target) has its own marking.
      if (mark || !revealLocate) flashPassage(mark ?? el);
    }
  }, [revealParaIndex, revealMark, revealLocate, laidOut, stride, totalPages, onPageRequest, onRevealed, scrolling, scrollToY, contentHeight]);

  // The bar above takes a line once text has gone under it.
  useEffect(() => {
    const view = outerRef.current;
    if (!view || !onScrolledUnder) return;
    if (!scrolling) { onScrolledUnder(false); return; }
    const tell = () => onScrolledUnder(view.scrollTop > 8);
    tell();
    view.addEventListener("scroll", tell, { passive: true });
    return () => view.removeEventListener("scroll", tell);
  }, [scrolling, onScrolledUnder]);

  // Reset single-col detection on chapter change
  useEffect(() => {
    singleColFrozenRef.current = false;
    setContentFitsSingleCol(false);
  }, [chapterId]);

  // ── Content processing ──────────────────────────────

  const showTitle =
    chapterTitle && !/^chapter\s+\d+$/i.test(chapterTitle.trim());

  const firstTextIndex = useMemo(() => {
    for (const { i, p } of shown) {
      const h = p.html;
      if (h === "<p></p>" || h.trim() === "" || p.kind === "image") continue;
      if (h.includes("<img ") && !h.includes("<p")) continue;
      if (/<h[1-6][^>]*>/i.test(h)) continue;
      if (h.startsWith('<div class="ai-fmt-game ')) continue; // a card takes no drop cap
      const text = p.text.trim();
      if (text.length < 80 && /^(chapter|part|story|book|prologue|epilogue|volume)\s/i.test(text)) continue;
      return i;
    }
    return -1;
  }, [shown]);

  const buildFirstParagraph = useCallback((html: string) => {
    const text = stripTags(html);
    // Fewer than three lines would leave the letter hanging into what follows.
    if (text.length < 160) return html;
    // True drop cap: a float spanning exactly three lines, so line 1 keeps
    // its normal height and both columns share one baseline grid.
    const linePx = fontSize * lineHeight;
    const capSize = Math.round(linePx * 3);
    const capBox = Math.max(1, capSize - 2); // stay inside 3 lines — never indent line 4
    return html.replace(
      /(<p[^>]*>(?:\s*<[^/][^>]*>)*)([A-Za-zÀ-ɏ])/,
      `$1<span class="reader-drop-cap" style="float:left;font-size:${capSize}px;line-height:${capBox}px;height:${capBox}px;font-weight:600;margin:0 0.08em 0 0">${"$2"}</span>`,
    );
  }, [fontSize, lineHeight]);

  const canAddComment = !!onAddComment;
  const toggleComments = useCallback((i: number) => {
    setExpandedCommentPara((prev) => (prev === i ? null : i));
    setAddingCommentPara(null);
    setCommentInput("");
  }, []);
  const toggleAddComment = useCallback((i: number) => {
    setAddingCommentPara((prev) => (prev === i ? null : i));
    setExpandedCommentPara(null);
    setCommentInput("");
  }, []);

  const paragraphsJSX = useMemo(() => {
    const softHyphens = hyphenate && !hasNativeHyphens();
    const indentOf = (k: number) => (k > 0 && paraIndent === "indent" ? fontSize * 1.5 : undefined);
    const isRead = (idx: number) => ttsShowReadMark && ttsHighWaterMark >= 0 && (
      ttsParagraphIndex >= 0
        ? (idx < ttsParagraphIndex && idx <= ttsHighWaterMark)
        : idx <= ttsHighWaterMark
    );
    // Speed reader keeps the whole page in view and guides the eye with contrast: the paragraph
    // being read is full ink, what's ahead is legible context, what's done steps back.
    const srOpacity = (idx: number): number | undefined => {
      if (!speedReaderActive || speedReaderParaIndex < 0) return undefined;
      if (idx === speedReaderParaIndex) return 1;
      return idx < speedReaderParaIndex ? 0.6 : 0.75;
    };
    const opacityOf = (idx: number) => srOpacity(idx) ?? (isRead(idx) ? (lyrics ? 0.85 : 0.65) : undefined);
    const body = shown.map(({ i, p }, k) => {
      const html = p.html;
      const isEmpty = html === "<p></p>" || html.trim() === "";
      if (isEmpty) return <div key={p.id} data-para-idx={i} data-para-id={p.id} style={{ height: `${paraSpacing}px` }} />;

      if (p.kind === "image" || (html.includes("<img ") && !html.includes("<p"))) {
        return (
          <ImageParagraph key={p.id} index={i} paraId={p.id} html={html} marginBottom={paraSpacing} />
        );
      }

      const isFirst = i === firstTextIndex;
      const withBreaks = softHyphens ? hyphenateHtml(html) : html;
      const renderedHtml = isFirst ? buildFirstParagraph(withBreaks) : withBreaks;
      const paraComments = commentsByPara.get(i);
      const hasComments = commentsEnabled && !!paraComments && paraComments.length > 0;

      return (
        <Paragraph
          key={p.id}
          index={i}
          paraId={p.id}
          html={renderedHtml}
          marginBottom={paraSpacing}
          textIndent={isFirst ? undefined : indentOf(k)}
          opacity={opacityOf(i)}
          hasAiComment={hasComments && paraComments.some((c) => c.author === "ai")}
          hasUserComment={hasComments && paraComments.some((c) => c.author === "user")}
          canAddComment={commentsEnabled && !hasComments && canAddComment}
          onToggleComments={toggleComments}
          onToggleAdd={toggleAddComment}
        />
      );
    });
    // A "what if" branch: the generated continuation follows the branch point.
    const extra = extraParagraphs.map((html, k) => {
      const idx = paras.length + k;
      return (
        <Paragraph
          key={`branch-${k}`}
          index={idx}
          html={softHyphens ? hyphenateHtml(html) : html}
          className="reader-branch-para"
          marginBottom={paraSpacing}
          textIndent={indentOf(1)}
          opacity={opacityOf(idx)}
        />
      );
    });
    return [...body, ...extra];
  }, [
    lyrics,
    speedReaderActive,
    speedReaderParaIndex,
    shown,
    paras.length,
    extraParagraphs,
    firstTextIndex,
    fontSize,
    paraSpacing,
    paraIndent,
    hyphenate,
    ttsShowReadMark,
    ttsHighWaterMark,
    ttsParagraphIndex,
    commentsEnabled,
    commentsByPara,
    canAddComment,
    toggleComments,
    toggleAddComment,
    buildFirstParagraph,
  ]);

  // Parse chapter title into parts
  const titleParts = useMemo(() => {
    if (!chapterTitle) return null;
    const match = chapterTitle.match(
      /^((?:Chapter|Part|Story|Volume|Book)\s+\d+\s*[:\-–—.]\s*)([\s\S]+)$/i,
    );
    if (match) return { prefix: match[1].trim(), subtitle: match[2].trim() };
    const match2 = chapterTitle.match(
      /^((?:Chapter|Part|Story|Volume|Book)\s+\d+)\s*$/i,
    );
    if (match2) return { prefix: match2[1].trim(), subtitle: "" };
    return null;
  }, [chapterTitle]);

  const titleJSX = showTitle ? (
    <div
      style={{
        // In the flow, not `column-span: all`: a spanning title shortens every later page of the
        // chapter by its own height, not just the first.
        breakInside: "avoid",
        textAlign: "start",
        hyphens: "manual",
        marginBottom: `${Math.round(fontSize * 1.6)}px`,
        paddingTop: `${Math.round(fontSize * 1.2)}px`,
      }}
    >
      {titleParts ? (
        <>
          <div
            className="text-label-secondary"
            style={{
              fontSize: `${fontSize}px`,
              fontWeight: 500,
              fontFamily,
              marginBottom: "0.2em",
            }}
          >
            {titleParts.prefix.replace(/[:\-–—.]\s*$/, "")}
          </div>
          {titleParts.subtitle && (
            <h2
              className="text-label"
              style={{
                fontSize: `${Math.round(fontSize * 1.7)}px`,
                fontWeight: 700,
                fontFamily,
                lineHeight: 1.25,
                letterSpacing: "-0.01em",
              }}
            >
              {titleParts.subtitle}
            </h2>
          )}
        </>
      ) : (
        <h2
          className="text-label"
          style={{
            fontSize: `${Math.round(fontSize * 1.7)}px`,
            fontWeight: 700,
            fontFamily,
            lineHeight: 1.3,
            letterSpacing: "-0.01em",
          }}
        >
          {chapterTitle}
        </h2>
      )}
    </div>
  ) : null;

  // ── Entity highlights (pipeline-decorated `[data-wiki-id]`) → EntityCard / context menu ──
  useEffect(() => {
    const clipper = clipperRef.current;
    if (!clipper || (!onEntityClick && !onEntityContextMenu)) return;
    const entityAt = (e: MouseEvent) => (e.target as HTMLElement).closest<HTMLElement>("[data-wiki-id]");
    const handleClick = (e: MouseEvent) => {
      const target = entityAt(e);
      const id = target?.getAttribute("data-wiki-id");
      if (!target || !id || !onEntityClick) return;
      // A click that ends a text selection is a selection, not a lookup.
      if (!(window.getSelection()?.isCollapsed ?? true)) return;
      e.stopPropagation();
      const paraEl = target.closest<HTMLElement>("[data-para-idx]");
      // A name that wraps across lines has one rect per line: anchor to the fragment clicked.
      const rects = Array.from(target.getClientRects());
      const hit = rects.find((r) => e.clientX >= r.left - 1 && e.clientX <= r.right + 1 && e.clientY >= r.top - 1 && e.clientY <= r.bottom + 1);
      onEntityClick(id, hit ?? rects[0] ?? target.getBoundingClientRect(), paraEl ? parseInt(paraEl.getAttribute("data-para-idx") ?? "0", 10) : 0);
    };
    const handleContextMenu = (e: MouseEvent) => {
      const target = entityAt(e);
      const id = target?.getAttribute("data-wiki-id");
      if (!target || !id || !onEntityContextMenu) return;
      e.preventDefault();
      e.stopPropagation();
      const paraEl = target.closest<HTMLElement>("[data-para-idx]");
      onEntityContextMenu(id, e.clientX, e.clientY, paraEl ? parseInt(paraEl.getAttribute("data-para-idx") ?? "0", 10) : 0);
    };
    clipper.addEventListener("click", handleClick);
    clipper.addEventListener("contextmenu", handleContextMenu);
    return () => {
      clipper.removeEventListener("click", handleClick);
      clipper.removeEventListener("contextmenu", handleContextMenu);
    };
  }, [onEntityClick, onEntityContextMenu]);

  // ── TTS auto-navigate: scroll to the page containing the active paragraph ──

  useEffect(() => {
    const ttsPlaying = ttsStatus === "playing" || ttsStatus === "synthesizing";
    if (!ttsPlaying || ttsParagraphIndex < 0) return;

    const slider = sliderRef.current;
    if (!slider || stride <= 0) return;

    const paraEl = slider.querySelector(`[data-para-idx="${ttsParagraphIndex}"]`) as HTMLElement | null;
    if (!paraEl) return;

    if (scrolling) { followPara(paraEl); return; }

    // The paragraph's left offset relative to the slider tells us which page it's on
    const paraLeft = paraEl.offsetLeft;
    const targetPage = Math.floor(paraLeft / stride);
    if (targetPage !== currentPage && targetPage >= 0 && targetPage < totalPages) {
      onPageRequest?.(targetPage);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttsParagraphIndex, ttsStatus, stride, totalPages]);

  // ── TTS highlight overlays ──

  // Lit paragraphs already say which one is being read, so the band is for when they are off.
  const showWordHighlight = ttsHighlightMode === "word";
  const showParaHighlight = !lyrics && (ttsHighlightMode === "paragraph" || ttsHighlightMode === "both");
  const showWordBold = ttsHighlightMode === "both";

  const [wordRects, setWordRects] = useRects();
  const [paraRects, setParaRects] = useRects();

  // Rects of the spoken word: a filled highlight in "word" mode, an underline in "both" mode.
  useEffect(() => {
    if (!showWordHighlight && !showWordBold) { setWordRects([]); return; }

    const ttsPlaying = ttsStatus === "playing" || ttsStatus === "synthesizing";
    if (!ttsPlaying || ttsActiveWordIndex < 0 || ttsParagraphIndex < 0) {
      setWordRects([]);
      return;
    }

    const slider = sliderRef.current;
    const clipper = slider?.parentElement;
    if (!slider || !clipper) { setWordRects([]); return; }

    const paraEl = slider.querySelector(`[data-para-idx="${ttsParagraphIndex}"]`);
    if (!paraEl) { setWordRects([]); return; }

    try {
      const range = wordRange(paraEl.querySelector("[data-para-content]") ?? paraEl, ttsActiveWordIndex);
      if (!range) { setWordRects([]); return; }
      const clipperRect = clipper.getBoundingClientRect();
      // Use computed line-height for consistent rect height
      const computedLH = parseFloat(getComputedStyle(paraEl).lineHeight) || (fontSize * lineHeight);
      const rects = Array.from(range.getClientRects()).map(r => {
        const heightDiff = computedLH - r.height;
        return new DOMRect(
          r.x - clipperRect.x,
          r.y - clipperRect.y - heightDiff / 2,
          r.width,
          computedLH,
        );
      });
      setWordRects(rects);
    } catch {
      setWordRects([]);
    }
  }, [showWordHighlight, showWordBold, ttsStatus, ttsParagraphIndex, ttsActiveWordIndex, fontSize, lineHeight, shown, setWordRects]);

  // Paragraph highlight rects (for "paragraph" and "both" modes)
  // Uses Range over all text nodes to get accurate column-aware rects
  useEffect(() => {
    if (!showParaHighlight) { setParaRects([]); return; }

    const ttsPlaying = ttsStatus === "playing" || ttsStatus === "synthesizing";
    if (!ttsPlaying || ttsParagraphIndex < 0) {
      setParaRects([]);
      return;
    }

    const slider = sliderRef.current;
    const clipper = slider?.parentElement;
    if (!slider || !clipper) { setParaRects([]); return; }

    const paraEl = slider.querySelector(`[data-para-idx="${ttsParagraphIndex}"]`);
    if (!paraEl) { setParaRects([]); return; }

    try {
      // Create a range spanning all content in the paragraph
      const range = new Range();
      range.selectNodeContents(paraEl);
      const clipperRect = clipper.getBoundingClientRect();
      // getClientRects returns one rect per line/column fragment
      const clientRects = Array.from(range.getClientRects());
      if (clientRects.length === 0) { setParaRects([]); return; }

      // Group rects by the layout column they sit in. Columns repeat every `columnPitch` px from
      // the clipper's left edge; comparing fragment centres to each other instead splits one
      // column in two when a short fragment (an entity name, an indented first word) sits at
      // the opposite edge from another.
      const translated = clientRects
        .filter(r => r.width > 0 && r.height > 0)
        .map(r => new DOMRect(r.x - clipperRect.x, r.y - clipperRect.y, r.width, r.height));
      const byColumn = new Map<number, DOMRect[]>();
      for (const rect of translated) {
        const col = Math.floor((rect.x + rect.width / 2 + columnGap / 2) / columnPitch);
        const group = byColumn.get(col);
        if (group) group.push(rect);
        else byColumn.set(col, [rect]);
      }

      // Merge each group into a single bounding rect
      const pad = 6;
      const merged = Array.from(byColumn.values()).map(group => {
        const minX = Math.min(...group.map(r => r.x));
        const minY = Math.min(...group.map(r => r.y));
        const maxX = Math.max(...group.map(r => r.x + r.width));
        const maxY = Math.max(...group.map(r => r.y + r.height));
        // Apply padding then clamp to clipper bounds
        const x = Math.max(0, minX - pad);
        const y = Math.max(0, minY - pad / 2);
        const right = Math.min(pageWidth, maxX + pad);
        const bottom = scrolling ? maxY + pad / 2 : Math.min(contentHeight, maxY + pad / 2);
        return new DOMRect(x, y, right - x, bottom - y);
      });

      setParaRects(merged);
    } catch {
      setParaRects([]);
    }
  }, [showParaHighlight, ttsStatus, ttsParagraphIndex, ttsActiveWordIndex, columnPitch, pageWidth, contentHeight, scrolling, setParaRects]);

  // ── Speed Reader: auto-navigate + highlight ──

  // Scrolling, `currentPage` changes under the reader's hand: only a new paragraph is followed.
  const followedPage = scrolling ? 0 : currentPage;
  // Auto-navigate to page containing the speed reader paragraph
  useEffect(() => {
    if (!speedReaderActive || speedReaderParaIndex < 0) return;
    const slider = sliderRef.current;
    if (!slider || stride <= 0) return;

    const paraEl = slider.querySelector(`[data-para-idx="${speedReaderParaIndex}"]`) as HTMLElement | null;
    if (!paraEl) return;

    if (scrolling) { followPara(paraEl); return; }
    const paraLeft = paraEl.offsetLeft;
    const targetPage = Math.floor(paraLeft / stride);
    if (targetPage !== followedPage && targetPage >= 0 && targetPage < totalPages) {
      onPageRequest?.(targetPage);
    }
  }, [speedReaderActive, speedReaderParaIndex, stride, followedPage, totalPages, onPageRequest, scrolling, followPara]);

  // Speed reader chunk underline: find the chunk text within the paragraph and underline it
  const [srChunkRects, setSrChunkRects] = useRects();

  useEffect(() => {
    if (!speedReaderActive || speedReaderParaIndex < 0 || !speedReaderChunkText) {
      setSrChunkRects([]);
      return;
    }

    const slider = sliderRef.current;
    const clipper = slider?.parentElement;
    if (!slider || !clipper) { setSrChunkRects([]); return; }

    const paraEl = slider.querySelector(`[data-para-idx="${speedReaderParaIndex}"]`);
    if (!paraEl) { setSrChunkRects([]); return; }

    // Walk text nodes to find the chunk text
    const walker = document.createTreeWalker(paraEl, NodeFilter.SHOW_TEXT);
    const fullText: { node: Text; start: number }[] = [];
    let accumulated = "";

    while (walker.nextNode()) {
      const textNode = walker.currentNode as Text;
      const text = textNode.textContent ?? "";
      fullText.push({ node: textNode, start: accumulated.length });
      accumulated += text;
    }

    // Find the chunk text in the accumulated plain text, starting from the character offset
    const searchText = speedReaderChunkText.toLowerCase();
    const lowerAcc = accumulated.toLowerCase();
    const matchIdx = lowerAcc.indexOf(searchText, Math.max(0, speedReaderChunkOffset - 5));
    if (matchIdx === -1) { setSrChunkRects([]); return; }

    const matchEnd = matchIdx + speedReaderChunkText.length;

    // Find the text nodes and offsets for the match range
    let startNode: Text | null = null;
    let startOffset = 0;
    let endNode: Text | null = null;
    let endOffset = 0;

    for (let i = 0; i < fullText.length; i++) {
      const { node, start } = fullText[i];
      const nodeEnd = start + (node.textContent?.length ?? 0);

      if (!startNode && matchIdx >= start && matchIdx < nodeEnd) {
        startNode = node;
        startOffset = matchIdx - start;
      }
      if (matchEnd > start && matchEnd <= nodeEnd) {
        endNode = node;
        endOffset = matchEnd - start;
        break;
      }
    }

    if (!startNode || !endNode) { setSrChunkRects([]); return; }

    try {
      const range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      const clipperRect = clipper.getBoundingClientRect();
      const computedLH = parseFloat(getComputedStyle(paraEl).lineHeight) || (fontSize * lineHeight);
      const rects = Array.from(range.getClientRects()).map(r => {
        const heightDiff = computedLH - r.height;
        return new DOMRect(
          r.x - clipperRect.x,
          r.y - clipperRect.y - heightDiff / 2,
          r.width,
          computedLH,
        );
      });
      setSrChunkRects(rects);
    } catch {
      setSrChunkRects([]);
    }
  }, [speedReaderActive, speedReaderParaIndex, speedReaderChunkText, speedReaderChunkOffset, currentPage, fontSize, lineHeight, setSrChunkRects]);

  // Scrolling: keep up with the voice and the pacer down a paragraph taller than the screen.
  const lineY = scrolling ? (speedReaderActive ? srChunkRects : wordRects)[0]?.y : undefined;
  useEffect(() => {
    if (lineY !== undefined) followLine(lineY);
  // Only a new line is followed, never a new layout.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineY]);

  // ── Render ──────────────────────────────────────────

  const translateX = currentPage * stride;

  return (
    <div
      ref={outerRef}
      className="reader-content h-full select-text"
      style={{
        padding: `${padY}px ${padding}px`,
        ...(scrolling ? { overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain" } : { overflow: "hidden" }),
        position: "relative",
      }}
    >
      {/* Clipper: shows exactly one page (1 or 2 columns depending on viewport/content) */}
      <div
        ref={clipperRef}
        className={`mx-auto${lyrics && !ruler && !speedReaderActive ? " reader-lyrics" : ""}`}
        data-reading-theme={paperBase(paper)}
        style={{
          width: `${pageWidth}px`,
          height: scrolling ? undefined : `${contentHeight}px`,
          // Clip to the page, but let the right column's comment badges sit in the margin beside
          // it (they live in the gutter, never on glyphs). The next page starts a 48px gap away.
          clipPath: scrolling ? undefined : `inset(0 -${BADGE_GUTTER}px 0 0)`,
          position: "relative",
        }}
      >
        {hasAiFormatting && <style>{AI_FORMATTING_STYLES}</style>}
        {hasAiFormatting && <style>{GAME_ELEMENT_STYLES + GAME_CARD_PLANES}</style>}
        {/* Slider: absolutely positioned, CSS transition handles page animation */}
        <div
          ref={sliderRef}
          className="text-label"
          style={{
            ...(scrolling ? { position: "relative" as const } : {
              position: "absolute" as const,
              top: 0,
              left: 0,
              // Said outright: a chapter of short lines would shrink the box and lose the second column.
              width: `${pageWidth}px`,
              height: `${contentHeight}px`,
              columnWidth: `${colWidth}px`,
              columnGap: `${columnGap}px`,
              columnFill: "auto" as const,
              transform: `translateX(-${translateX}px)`,
              transition: animated
                ? "transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)"
                : "none",
            }),
            fontFamily,
            fontSize: `${fontSize}px`,
            lineHeight,
            letterSpacing: letterSpacing ? `${letterSpacing}em` : undefined,
            wordSpacing: wordSpacing ? `${wordSpacing}em` : undefined,
            textAlign,
            hyphens: hyphenate ? "auto" : "manual",
          }}
        >
          {titleJSX}
          {paragraphsJSX}

          {/* Simulate: loading indicator */}
          {simulateMode && simulateGenerating && (
            <div
              style={{
                padding: `${paraSpacing}px 0`,
                display: "flex",
                alignItems: "center",
                gap: "10px",
                opacity: 0.7,
                fontFamily,
                fontSize: `${fontSize}px`,
              }}
            >
              <TypingDots className="text-brand" />
              <span className="text-label-secondary" style={{ fontSize: `${fontSize * 0.85}px` }}>
                Writing…
              </span>
            </div>
          )}

          {/* Simulate: choices + input */}
          {simulateMode && simulateInputVisible && (
            <div
              style={{
                padding: `${paraSpacing * 1.5}px 0`,
                breakInside: "avoid",
              }}
            >
              <h3 className="text-title border-t border-separator pt-4 pb-3 font-display text-label">What happens next</h3>

              {/* Choice buttons (from AI) */}
              {simulateChoices.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: `${paraSpacing * 0.75}px` }}>
                  {simulateChoices.map((choice, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        if (onSimulateSubmit) {
                          onSimulateSubmit(choice.description);
                        }
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="group/choice focus-ring flex items-start gap-3 rounded-lg bg-fill-tertiary px-3.5 py-3 text-left transition-colors duration-150 hover:bg-fill-secondary"
                      style={{ fontFamily }}
                    >
                      <span className="w-4 shrink-0 text-sm font-semibold text-brand">
                        {String.fromCharCode(65 + i)}
                      </span>
                      <div style={{ minWidth: 0 }} className="flex-1">
                        <div
                          className="text-label"
                          style={{
                            fontSize: `${fontSize * 0.85}px`,
                            fontWeight: 500,
                            lineHeight: 1.3,
                          }}
                        >
                          {choice.label}
                        </div>
                        <div
                          className="text-label-secondary"
                          style={{
                            fontSize: `${fontSize * 0.75}px`,
                            lineHeight: 1.4,
                            marginTop: "2px",
                          }}
                        >
                          {choice.description}
                        </div>
                      </div>
                      <ArrowRight className="mt-0.5 size-4 shrink-0 -translate-x-1 text-brand opacity-0 transition-[opacity,transform] duration-200 group-hover/choice:translate-x-0 group-hover/choice:opacity-100" strokeWidth={1.75} />
                    </button>
                  ))}

                  {/* Continue Story button */}
                  <button
                    onClick={() => {
                      if (onSimulateSubmit) {
                        onSimulateSubmit("Continue the story naturally from where you left off.");
                      }
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="focus-ring flex items-center gap-2 self-start rounded-md px-3.5 py-2 text-label transition-colors duration-150 hover:bg-fill-secondary"
                    style={{
                      fontFamily,
                      fontSize: `${fontSize * 0.8}px`,
                      fontWeight: 500,
                    }}
                  >
                    Continue story
                    <ArrowRight className="size-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              )}

              {/* Custom direction input */}
              <div
                className="flex items-center gap-2 rounded-lg bg-fill-tertiary px-3.5 py-2 transition-shadow duration-150 focus-within:shadow-[inset_0_0_0_2px_var(--accent-brand)]"
              >
                <input
                  ref={simInputRef}
                  type="text"
                  value={simInputValue}
                  onChange={(e) => setSimInputValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && simInputValue.trim() && onSimulateSubmit) {
                      onSimulateSubmit(simInputValue.trim());
                      setSimInputValue("");
                    }
                    // Prevent space from triggering TTS
                    e.stopPropagation();
                  }}
                  placeholder={branchEntityName ? `Or say what ${branchEntityName} does` : "Or say what happens"}
                  className="text-label"
                  style={{
                    flex: 1,
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    fontFamily,
                    fontSize: `${fontSize * 0.85}px`,
                    lineHeight: 1.5,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* TTS paragraph highlight overlay ("paragraph" and "both" modes) */}
        {showParaHighlight && paraRects.map((r, i) => (
          <div
            key={`para-${i}`}
            style={{
              position: "absolute",
              left: `${r.x}px`,
              top: `${r.y}px`,
              width: `${r.width}px`,
              height: `${r.height}px`,
              borderRadius: "6px",
              backgroundColor: "color-mix(in srgb, var(--accent-brand) 12%, transparent)",
              pointerEvents: "none",
              transition: "top 0.15s ease, height 0.15s ease",
              zIndex: 0,
            }}
          />
        ))}

        {/* TTS active word highlight overlay ("word" mode only) */}
        {showWordHighlight && wordRects.map((r, i) => (
          <div
            key={`word-${i}`}
            style={{
              position: "absolute",
              left: `${r.x - 2}px`,
              top: `${r.y}px`,
              width: `${r.width + 4}px`,
              height: `${r.height}px`,
              borderRadius: "4px",
              backgroundColor: "color-mix(in srgb, var(--accent-brand) 32%, transparent)",
              pointerEvents: "none",
              transition: "left 0.05s ease, top 0.05s ease, width 0.05s ease",
              zIndex: 1,
            }}
          />
        ))}

        {/* TTS current word underline ("both" mode only) */}
        {showWordBold && wordRects.map((r, i) => (
          <div
            key={`both-${i}`}
            style={{
              position: "absolute",
              left: `${r.x - 2}px`,
              top: `${r.y + r.height - 2}px`,
              width: `${r.width + 4}px`,
              height: "2px",
              borderRadius: "1px",
              backgroundColor: "var(--accent-brand)",
              pointerEvents: "none",
              transition: "left 0.05s ease, top 0.05s ease, width 0.05s ease",
              zIndex: 1,
            }}
          />
        ))}

        {/* Speed reader pacer — a soft highlighter band that glides phrase to phrase. One band
            per line box; keyed by line so a phrase that moves within a line slides, and one that
            wraps to the next line travels down to it. */}
        {speedReaderActive && srChunkRects.map((r, i) => (
          <div
            key={`sr-chunk-${i}`}
            aria-hidden
            style={{
              position: "absolute",
              left: `${r.x - 3}px`,
              top: `${r.y}px`,
              width: `${r.width + 6}px`,
              height: `${r.height}px`,
              borderRadius: "5px",
              backgroundColor: "color-mix(in srgb, var(--accent-brand) 20%, transparent)",
              boxShadow: "inset 0 -2px 0 0 color-mix(in srgb, var(--accent-brand) 65%, transparent)",
              pointerEvents: "none",
              transition: "left 0.18s cubic-bezier(0.32, 0.72, 0, 1), top 0.18s cubic-bezier(0.32, 0.72, 0, 1), width 0.18s cubic-bezier(0.32, 0.72, 0, 1)",
              zIndex: 0,
            }}
          />
        ))}

        {ruler && !speedReaderActive && (
          <ReadingRuler
            {...ruler}
            sliderRef={sliderRef} pageRef={clipperRef}
            // Scrolling, the whole chapter is one page and the band scrolls with it.
            currentPage={scrolling ? 0 : currentPage} stride={stride} pageWidth={pageWidth}
            onBand={scrolling ? (y) => { if (y < (outerRef.current?.scrollTop ?? 0) || y > (outerRef.current?.scrollTop ?? 0) + contentHeight - fontSize * lineHeight * 2) scrollToY(y - contentHeight * 0.3); } : undefined}
            columnPitch={columnPitch} columnGap={columnGap}
            linePx={fontSize * lineHeight} fontSize={fontSize}
            layoutKey={layoutKey} content={shown}
          />
        )}

        {/* Text selection toolbar */}
        <SelectionToolbar
          containerRef={clipperRef}
          filePath={filePath}
          chapterId={chapterId}
          chapterIndex={chapterIndex}
          actions={selectionActions}
          onPlayFromParagraph={onPlayFromParagraph}
        />

        {scrolling && !simulateMode && (
          <ChapterEnd next={nextChapterTitle} onNext={() => onPastEdge?.("next")} />
        )}
      </div>

      {/* Comment popover — rendered outside the paginated slider, fixed to viewport */}
      {commentsEnabled && expandedCommentPara !== null && commentsByPara.get(expandedCommentPara) && (() => {
        const paraEl = outerRef.current?.querySelector(`[data-para-idx="${expandedCommentPara}"]`) as HTMLElement | null;
        const comments = commentsByPara.get(expandedCommentPara)!;
        if (!paraEl) return null;
        const rect = paraEl.getBoundingClientRect();
        return (
          <div
            className="glass-menu flex w-72 animate-pop-in flex-col overflow-hidden rounded-xl text-label"
            style={{
              position: "fixed", zIndex: 100,
              top: `${Math.min(rect.top, window.innerHeight - 260)}px`,
              left: `${Math.min(rect.right + 12, window.innerWidth - 320)}px`,
              maxHeight: "240px",
              transformOrigin: "0 0",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-9 shrink-0 items-center gap-2 px-3">
              <span className="flex-1 text-section">Margin notes</span>
              <span className="text-xs tabular-nums text-label-secondary">{comments.length}</span>
            </div>
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5">
              {comments.map((c) => (
                <div key={c.key} className="group/note flex items-start gap-2.5 rounded-md px-1.5 py-1.5 transition-colors hover:bg-fill-quaternary">
                  <CommentAvatar author={c.author} className="mt-px" />
                  <p className="flex-1 text-sm text-label">
                    {c.text}
                  </p>
                  {c.author === "user" && onDeleteComment && (
                    <button
                      type="button"
                      aria-label="Delete note"
                      onClick={() => onDeleteComment(c)}
                      className="focus-ring pressable inline-flex size-5 shrink-0 items-center justify-center rounded-xs text-label-secondary opacity-0 transition-[opacity,background-color,color] group-hover/note:opacity-100 hover:bg-danger/15 hover:text-danger focus-visible:opacity-100"
                    ><X className="size-3.5" strokeWidth={2} /></button>
                  )}
                </div>
              ))}
            </div>
            {/* User input */}
            <div className="shrink-0 border-t border-separator p-1.5">
              <CommentInput
                value={commentInput}
                onChange={setCommentInput}
                onSubmit={() => {
                  if (onAddComment) {
                    onAddComment(expandedCommentPara, commentInput.trim());
                    setCommentInput("");
                  }
                }}
                onCancel={() => { setExpandedCommentPara(null); setCommentInput(""); }}
              />
            </div>
          </div>
        );
      })()}

      {/* Add comment popover — for paragraphs with no existing comments */}
      {commentsEnabled && addingCommentPara !== null && !commentsByPara.get(addingCommentPara) && (() => {
        const paraEl = outerRef.current?.querySelector(`[data-para-idx="${addingCommentPara}"]`) as HTMLElement | null;
        if (!paraEl) return null;
        const rect = paraEl.getBoundingClientRect();
        return (
          <div
            className="glass-menu flex w-72 animate-pop-in items-center rounded-xl p-1.5"
            style={{
              position: "fixed", zIndex: 100,
              top: `${Math.min(rect.top, window.innerHeight - 60)}px`,
              left: `${Math.min(rect.right + 12, window.innerWidth - 300)}px`,
              transformOrigin: "0 50%",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <CommentInput
              value={commentInput}
              onChange={setCommentInput}
              onSubmit={() => {
                if (onAddComment) {
                  onAddComment(addingCommentPara, commentInput.trim());
                  setCommentInput("");
                  setAddingCommentPara(null);
                }
              }}
              onCancel={() => { setAddingCommentPara(null); setCommentInput(""); }}
            />
          </div>
        );
      })()}

      {/* Click-away overlay to close comment popovers */}
      {commentsEnabled && (expandedCommentPara !== null || addingCommentPara !== null) && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 99 }}
          onClick={() => { setExpandedCommentPara(null); setAddingCommentPara(null); setCommentInput(""); }}
        />
      )}

      <style>{`
        .comment-para-wrap:hover .comment-add-btn {
          opacity: 0.5 !important;
        }
        .comment-para-wrap:hover .comment-add-btn:hover {
          opacity: 0.8 !important;
        }
        .comment-badge:hover {
          opacity: 1 !important;
        }
        /* Lit paragraph (useLitPara): the rest steps back to the secondary text level, never fainter. */
        .reader-lyrics [data-para-idx] { color: var(--label-secondary); }
        .reader-lyrics [data-para-idx][data-lit], .reader-lyrics .ai-fmt-game, .reader-lyrics :is(h1, h2, h3, h4) { color: var(--label); }
        @media (prefers-reduced-motion: reduce) { [data-para-idx] { transition: none !important; } }
        /* Break marker of hyphenateHtml(): the soft hyphen is drawn, never part of the text. */
        .hy::before { content: "\\00AD"; }
        .reader-image img {
          max-width: 100%;
          height: auto;
          border-radius: 8px;
        }
        .reader-content ::selection {
          background-color: color-mix(in srgb, var(--accent-brand) 38%, transparent);
          color: var(--label);
        }
        .wiki-entity {
          cursor: var(--cursor-hand);
          border-radius: 0.2em;
          text-decoration-line: underline;
          text-decoration-style: dotted;
          text-decoration-thickness: 1.5px;
          text-underline-offset: 0.22em;
          transition: text-decoration-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
        }
        .wiki-entity:hover {
          text-decoration-style: solid;
          background: color-mix(in srgb, var(--wiki-c) 12%, transparent);
          box-shadow: 0 0 0 0.12em color-mix(in srgb, var(--wiki-c) 12%, transparent);
        }
        .wiki-entity-blue, .wiki-entity-amber, .wiki-entity-emerald, .wiki-entity-rose, .wiki-entity-violet {
          /* The words stay the author's: only the line under a name says what kind it is. */
          text-decoration-color: color-mix(in srgb, var(--wiki-c) 70%, transparent);
        }
        .wiki-entity-blue { --wiki-c: var(--system-blue); }
        .wiki-entity-amber { --wiki-c: var(--system-orange); }
        .wiki-entity-emerald { --wiki-c: var(--system-green); }
        .wiki-entity-rose { --wiki-c: var(--system-pink); }
        .wiki-entity-violet { --wiki-c: var(--system-purple); }
        /* Saved quotes (pipeline "highlight" annotations): a quiet accent underline wash. */
        .codex-hl-quote {
          background: color-mix(in srgb, var(--accent-brand) 10%, transparent);
          color: inherit;
          border-radius: 0.15em;
          box-shadow: inset 0 -0.12em 0 color-mix(in srgb, var(--accent-brand) 35%, transparent);
        }
        .codex-hl-vocab {
          background: transparent;
          color: inherit;
          text-decoration: underline dotted color-mix(in srgb, var(--accent-brand) 50%, transparent);
          text-underline-offset: 0.22em;
        }
        .codex-search { background: color-mix(in srgb, var(--system-yellow, var(--accent-brand)) 30%, transparent); color: inherit; }
        /* "What if" continuation: set off from the book's own text by a hairline in the margin. */
        .reader-branch-para { box-shadow: inset 2px 0 0 color-mix(in srgb, var(--accent-brand) 35%, transparent); padding-inline-start: 0.75em; }
      `}</style>
    </div>
  );
}

/** Below the last line when scrolling: what comes next. */
function ChapterEnd({ next, onNext }: { next?: string | null; onNext: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2.5 pt-14 pb-16 select-none">
      {next ? (
        <>
          <p className="text-sm text-label-secondary">Next chapter. Click it, or keep scrolling.</p>
          <Button variant="secondary" size="lg" onClick={onNext} className="max-w-full">
            <span className="truncate">{next}</span>
            <ArrowRight strokeWidth={1.75} />
          </Button>
        </>
      ) : (
        <p className="text-title text-label">The end</p>
      )}
    </div>
  );
}

/** The parser often repeats the chapter title as the first paragraph. */
function isTitleParagraph(html: string, title: string): boolean {
  if (!title) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, "").replace(/\s+/g, " ").trim();
  const normFirst = norm(stripTags(html));
  const normTitle = norm(title);
  if (!normFirst) return false;
  if (normFirst === normTitle || normTitle.includes(normFirst) || normFirst.includes(normTitle)) return true;
  const stripped = (s: string) => s.replace(/^(chapter|part|story)\s+(\d+|[ivxlcdm]+)\s*[:\-–—]?\s*/i, "").trim();
  return stripped(normFirst) === stripped(normTitle);
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, "").replace(/&[^;]+;/g, " ").trim();
}

/**
 * Overlay rects that keep their identity while the geometry is unchanged. The highlight effects run
 * on every spoken word, and a fresh array each time would re-render the page for nothing.
 */
function useRects(): [DOMRect[], (next: DOMRect[]) => void] {
  const [rects, setRects] = useState<DOMRect[]>([]);
  const set = useCallback((next: DOMRect[]) => {
    setRects((prev) => (sameRects(prev, next) ? prev : next));
  }, []);
  return [rects, set];
}

function sameRects(a: DOMRect[], b: DOMRect[]): boolean {
  return a.length === b.length
    && a.every((r, i) => r.x === b[i].x && r.y === b[i].y && r.width === b[i].width && r.height === b[i].height);
}

/** Width of the "0" glyph (CSS `ch`) for a font, in px. Falls back to 0.5em. */
let chCanvas: CanvasRenderingContext2D | null = null;
function measureCh(fontFamily: string, fontSize: number): number {
  try {
    if (!chCanvas && typeof document !== "undefined") chCanvas = document.createElement("canvas").getContext("2d");
    if (chCanvas) {
      chCanvas.font = `${fontSize}px ${fontFamily}`;
      const w = chCanvas.measureText("0").width;
      if (w > 0) return w;
    }
  } catch { /* fall through */ }
  return fontSize * 0.5;
}
