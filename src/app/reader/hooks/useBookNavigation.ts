"use client";

/**
 * Finding and moving around inside the open book: the Find panel, Go to, footnotes and links in
 * the text, the image viewer, and Back/Forward. The reader wires this hook once and renders
 * `<NavigationLayer nav={…}>`; everything here moves the page through the reader's own
 * `navigate`/`openChapter`, which report jumps as jumps, so none of it advances the spoiler frontier.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { paraAtFraction, type GoToTarget, type Place } from "@shared/find/navigation";
import type { BookContentV2, Lexicon, ParaId, ParaLink, SourceChapter } from "@shared/pipeline/types";
import { applyLexicon } from "@shared/pipeline/lexicon";
import { linkByRef, noteHtml } from "@shared/pipeline/links";
import type { NoteView } from "../components/navigate/NotePopover";
import type { ViewerImage } from "../components/navigate/ImageViewer";
import { contentOf, domText, rangeAtUnit } from "../lib/dom-text";
import { useFindHighlights, useFindInBook, type FoundAt } from "./useFindInBook";
import type { NavHistoryApi } from "./useNavHistory";

/** Finds the exact spot inside the revealed paragraph (it may start pages earlier). */
export type LocateInPara = (paraEl: HTMLElement) => Range | null;

export interface JumpExtra {
  locate?: LocateInPara;
  /** Return to exactly this page if the chapter is still laid out the same. */
  place?: Place;
  /** Jumps of one group are one step in Back. */
  group?: string;
  /** Don't add the current page to Back (Back itself, opening the book). */
  quiet?: boolean;
  /** The reader chose to read from here (Go to), so it becomes the saved place. */
  reading?: boolean;
}

interface Options {
  filePath: string;
  contentRef: React.RefObject<HTMLDivElement | null>;
  book: BookContentV2 | null;
  /** Source of the chapter on screen (null while it loads). */
  source: SourceChapter | null;
  lexicon: Lexicon;
  history: NavHistoryApi;
  currentChapter: number;
  currentPage: number;
  visibleRange: [number, number];
  titleOf: (chapterIndex: number) => string;
  numberOf: (chapterIndex: number) => number | null;
  /** A jump is still waiting for its page to be laid out. */
  revealing: boolean;
  navigate: (ref: { chapterId: string; paraId: ParaId }, chapterIndex: number, extra?: JumpExtra) => void;
  openChapter: (chapterIndex: number, extra?: Pick<JumpExtra, "quiet">) => void;
  otherPanelOpen: boolean;
  closeOtherPanels: () => void;
  /** The speed reader owns the window. */
  suspended: boolean;
}

/** Page turns after which "Back to where you were" gives up. */
const TURNS_TO_SETTLE = 3;
const LANDING_MS = 1600;
/** The page slide (300ms) has settled by then. */
const PAGE_TURN_MS = 340;

const modalOpen = () => document.querySelector('[role="dialog"][aria-modal="true"], [data-image-viewer]') !== null;

/** The line a link points at. A list of notes is one paragraph: only its own line, not the ones around it. */
function landingRange(root: HTMLElement, at: { paraId: ParaId; at: number }): Range | null {
  const el = root.querySelector(`[data-para-id="${CSS.escape(at.paraId)}"]`);
  if (!el) return null;
  const content = contentOf(el);
  const d = domText(content);
  const range = d.range(0, d.text.length);
  const from = rangeAtUnit(content, at.at);
  if (range && from) {
    range.setStart(from.startContainer, from.startOffset);
    const block = (from.startContainer.parentElement as Element).closest("li, dd, tr, p, div, aside, blockquote");
    if (block && content.contains(block) && block.lastChild) range.setEndAfter(block.lastChild);
  }
  return range;
}

export function useBookNavigation(o: Options) {
  const { filePath, contentRef, book, source, lexicon, history, currentChapter, currentPage, visibleRange, titleOf, numberOf, revealing, navigate, openChapter, otherPanelOpen, closeOtherPanels, suspended } = o;
  const searchable = !!book && !book.isImageBook;

  const [findOpen, setFindOpen] = useState(false);
  const [findFocus, setFindFocus] = useState(0);
  const [goToOpen, setGoToOpen] = useState(false);
  const [note, setNote] = useState<(NoteView & { link: ParaLink; chapter: SourceChapter }) | null>(null);
  const [externalUrl, setExternalUrl] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ images: ViewerImage[]; index: number } | null>(null);
  const [offerBack, setOfferBack] = useState(false);
  const turnsRef = useRef(0);

  // One panel at a time: whichever opened last wins. A note belongs to the page it was opened on.
  const page = `${currentChapter}:${currentPage}`;
  const [prev, setPrev] = useState({ otherPanelOpen, page });
  if (prev.otherPanelOpen !== otherPanelOpen || prev.page !== page) {
    setPrev({ otherPanelOpen, page });
    if (otherPanelOpen && !prev.otherPanelOpen) setFindOpen(false);
    if (prev.page !== page) setNote(null);
  }

  // ── Jumping ──
  const landing = useRef<{ paraId: ParaId; at: number } | null>(null);
  const jump = useCallback((ref: { chapterId: string; paraId: ParaId }, chapterIndex: number, extra?: JumpExtra) => {
    turnsRef.current = 0;
    setNote(null);
    navigate(ref, chapterIndex, extra);
    setOfferBack(true);
  }, [navigate]);

  const openPlace = useCallback((p: Place) => {
    setOfferBack(false);
    setNote(null);
    const ch = book?.chapters[p.chapterIndex];
    if (ch && p.paraId) navigate({ chapterId: ch.id, paraId: p.paraId }, p.chapterIndex, { quiet: true, place: p });
    else openChapter(p.chapterIndex, { quiet: true });
  }, [book, navigate, openChapter]);

  const { move, endGroup } = history;
  const back = useCallback(() => { const p = move("back"); if (p) openPlace(p); }, [move, openPlace]);
  const forward = useCallback(() => { const p = move("forward"); if (p) openPlace(p); }, [move, openPlace]);

  /** The reader turned a page: they are reading here now. */
  const onPageTurn = useCallback(() => {
    endGroup();
    if (++turnsRef.current >= TURNS_TO_SETTLE) setOfferBack(false);
  }, [endGroup]);

  // Point out where a link landed for a moment.
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    const at = landing.current;
    const root = contentRef.current;
    if (revealing || !at || !root || typeof CSS === "undefined" || !CSS.highlights) return;
    landing.current = null;
    unmark.current?.();
    const paint = () => {
      const range = landingRange(root, at);
      if (range) CSS.highlights.set("codex-landing", new Highlight(range));
    };
    paint();
    // A chapter that just opened may render once more, which empties the range.
    const mo = new MutationObserver(paint);
    mo.observe(root, { childList: true, subtree: true });
    const stop = () => {
      clearTimeout(timer);
      mo.disconnect();
      CSS.highlights.delete("codex-landing");
      unmark.current = null;
    };
    const timer = setTimeout(stop, LANDING_MS);
    unmark.current = stop;
  }, [revealing, contentRef]);
  useEffect(() => () => unmark.current?.(), []);

  // ── Find ──
  const matcherRef = useRef<ReturnType<typeof useFindInBook>["matcher"]>(null);
  const onFindJump = useCallback(({ group, hit }: FoundAt) => {
    jump({ chapterId: group.chapterId, paraId: hit.paraId }, group.chapterIndex, {
      group: "find",
      locate: (el) => {
        const d = domText(contentOf(el));
        const all = matcherRef.current?.all(d.text) ?? [];
        const r = all[Math.min(hit.nth, all.length - 1)];
        return r ? d.range(r.start, r.end) : null;
      },
    });
  }, [jump]);
  const find = useFindInBook({
    filePath,
    open: findOpen,
    here: { chapterIndex: currentChapter, first: visibleRange[0], last: visibleRange[1] },
    onJump: onFindJump,
  });
  useEffect(() => { matcherRef.current = find.matcher; });
  useFindHighlights(contentRef, find.matcher, find.activeHit);

  // In a narrow window the panel floats over part of the text (it never moves, §13.6). If the match
  // just reached is underneath, dock the panel to the other edge.
  const [findSide, setFindSide] = useState<"left" | "right">("left");
  const activeHit = find.activeHit;
  useEffect(() => {
    if (!findOpen || !activeHit || revealing) return;
    const t = setTimeout(() => {
      const range = Array.from(CSS.highlights?.get("codex-find-current") ?? [])[0] as Range | undefined;
      const r = range?.getClientRects()[0];
      if (!r) return;
      const under = (panel: DOMRect | undefined) => !!panel && r.right > panel.left && r.left < panel.right && r.bottom > panel.top && r.top < panel.bottom;
      if (under(document.querySelector("[data-find-panel]")?.getBoundingClientRect())) setFindSide((s) => (s === "left" ? "right" : "left"));
    }, PAGE_TURN_MS);
    return () => clearTimeout(t);
  }, [findOpen, activeHit, revealing, currentPage, currentChapter]);

  const closeFind = useCallback(() => setFindOpen(false), []);
  const openFind = useCallback(() => {
    if (!searchable) return;
    closeOtherPanels();
    endGroup();
    setNote(null);
    setFindSide("left");
    setFindOpen(true);
    setFindFocus((k) => k + 1);
  }, [searchable, closeOtherPanels, endGroup]);
  const toggleFind = useCallback(() => (findOpen ? closeFind() : openFind()), [findOpen, closeFind, openFind]);
  const step = find.step;

  // ── Go to ──
  const goToChapters = useMemo(
    () => (goToOpen ? (book?.chapters ?? []).map((_, i) => ({ title: titleOf(i), number: numberOf(i) })) : []),
    [goToOpen, book, titleOf, numberOf],
  );
  const goTo = useCallback((t: GoToTarget) => {
    setGoToOpen(false);
    const ch = book?.chapters[t.chapterIndex];
    if (!ch) return;
    const i = t.kind === "percent" ? paraAtFraction(ch.paras, t.within) : 0;
    if (i > 0) { jump({ chapterId: ch.id, paraId: ch.paras[i].id }, t.chapterIndex, { reading: true }); return; }
    openChapter(t.chapterIndex);
    turnsRef.current = 0;
    setOfferBack(true);
  }, [book, jump, openChapter]);

  // ── Links and pictures in the text ──
  const jumpToTarget = useCallback((target: { chapterId: string; paraId: ParaId; at: number }) => {
    const ci = book?.chapters.findIndex((c) => c.id === target.chapterId) ?? -1;
    if (ci < 0) return;
    landing.current = target;
    jump(target, ci, { locate: (el) => rangeAtUnit(contentOf(el), target.at) });
  }, [book, jump]);

  const followLink = useCallback((chapter: SourceChapter, el: HTMLElement) => {
    const link = linkByRef(chapter, el.getAttribute("data-link"));
    if (!link) return;
    if (link.kind === "external") { setNote(null); setExternalUrl(link.url); return; }
    if (link.kind === "note") {
      const at = book?.chapters.find((c) => c.id === link.target.chapterId);
      const html = at ? noteHtml(at, link).map((h) => applyLexicon(h, lexicon, "display")) : [];
      if (at && html.length > 0) {
        setNote({ link, chapter: at, html, label: link.label, rect: el.getClientRects()[0] ?? el.getBoundingClientRect() });
        return;
      }
    }
    jumpToTarget(link.target);
  }, [book, lexicon, jumpToTarget]);

  useEffect(() => {
    const root = contentRef.current;
    if (!root || !source || book?.isImageBook) return;
    // Capture phase: a marker sits inside text that has click handlers of its own.
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("[data-para-id]")) return;
      const link = t.closest<HTMLElement>("[data-link]");
      const img = t.closest("img");
      if ((!link && !img) || !(window.getSelection()?.isCollapsed ?? true)) return;
      e.preventDefault();
      e.stopPropagation();
      if (link) { followLink(source, link); return; }
      const all = Array.from(root.querySelectorAll<HTMLImageElement>("[data-para-id] img"));
      setViewer({
        images: all.map((x) => ({ src: x.src, alt: (x.closest("figure")?.querySelector("figcaption")?.textContent ?? x.alt).trim() })),
        index: Math.max(0, all.indexOf(img!)),
      });
    };
    root.addEventListener("click", onClick, true);
    return () => root.removeEventListener("click", onClick, true);
  }, [contentRef, source, book, followLink]);

  // ── Keys ──
  useEffect(() => {
    if (suspended) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || modalOpen()) return;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const key = e.key.toLowerCase();
      let act: (() => void) | null = null;
      if (mod && key === "f" && searchable) act = openFind;
      else if (mod && key === "g" && book) act = () => setGoToOpen(true);
      else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && key === "arrowleft") act = back;
      else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && key === "arrowright") act = forward;
      else if (key === "f3" && findOpen) act = () => step(e.shiftKey ? -1 : 1);
      if (!act) return;
      e.preventDefault(); // also keeps Alt+arrows from turning the page
      act();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [suspended, searchable, book, openFind, back, forward, findOpen, step]);

  return {
    find, findOpen, findFocus, findSide, toggleFind, closeFind,
    goToOpen, openGoTo: useCallback(() => setGoToOpen(true), []), closeGoTo: useCallback(() => setGoToOpen(false), []), goToChapters, goTo,
    note, closeNote: useCallback(() => setNote(null), []), followLink, jumpToTarget,
    externalUrl, closeExternal: useCallback(() => setExternalUrl(null), []),
    viewer, setViewer,
    offerBack: offerBack && history.canGoBack && !findOpen && !suspended,
    dismissBack: useCallback(() => setOfferBack(false), []),
    back, forward, onPageTurn, titleOf,
  };
}

export type BookNavigation = ReturnType<typeof useBookNavigation>;
