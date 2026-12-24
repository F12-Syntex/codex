"use client";

/**
 * Comics and manga: the page fills the window and the controls float over it, showing at the top
 * and bottom edges or on a click in the middle. Pages load one at a time over `codex-page://`
 * (electron/book/comic-store.ts). Layout, direction and fit are saved per series.
 *
 * Separate from the text reader: none of its text or speech layers apply to images. The AI can
 * translate the page on screen (`ComicTranslatePanel`).
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Loader2 } from "@/components/icons";
import { buildSpreads, initialComicView, sectionIndexOf, spreadIndexOf, STRIP_WIDTH } from "@shared/comic/layout";
import type { ComicManifest, ComicPageSize, ComicView } from "@shared/comic/types";
import { book } from "@/lib/book/bridge";
import { rpc } from "@/lib/ai/rpc";
import { useAppAppearance } from "@/lib/use-app-theme";
import { useReaderSettings } from "../hooks/useReaderSettings";
import { useReadingClock } from "../hooks/useReadingClock";
import { getThemeClasses } from "../lib/theme";
import { cn } from "@/lib/utils";
import type { ReadingTheme } from "../lib/types";
import { ComicFooter } from "./ComicFooter";
import { ComicHeader } from "./ComicHeader";
import { ComicPagesPanel } from "./ComicPagesPanel";
import { ComicTranslatePanel } from "./ComicTranslatePanel";
import { ComicViewPanel } from "./ComicViewPanel";
import { PagedView } from "./PagedView";
import { StripView } from "./StripView";
import type { ComicJump, ComicViewHandle } from "./types";
import { useComicBookmarks } from "./use-comic-bookmarks";

const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
/** How close to the top or bottom edge the pointer brings the controls up. */
const EDGE = 84;
const NO_SECTIONS: ComicManifest["sections"] = [];
const NO_PAGES: ComicManifest["pages"] = [];

const FADE = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.18 } } as const;

function reasonOf(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, "");
}

interface ComicReaderProps {
  filePath: string;
  title: string;
  author: string;
}

export function ComicReader({ filePath, title, author }: ComicReaderProps) {
  const [manifest, setManifest] = useState<ComicManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ComicView | null>(null);
  /** The series has saved settings, so nothing is guessed any more. */
  const settled = useRef(false);

  const [position, setPosition] = useState({ page: 0, offset: 0 });
  const [jump, setJump] = useState<ComicJump>({ page: 0, edge: "start" });
  const [zoom, setZoom] = useState(1);
  const [panel, setPanel] = useState<"pages" | "view" | "translate" | null>(null);
  const [pinned, setPinned] = useState(true);
  const [nearEdge, setNearEdge] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const viewRef = useRef<ComicViewHandle>(null);
  /** The page on screen was reached by turning pages, not by a jump. */
  const turned = useRef(false);

  const { settings, updateSettings, isLoaded } = useReaderSettings();
  const appAppearance = useAppAppearance();
  const paper: ReadingTheme = settings.paperFollowsApp ? appAppearance : settings.readingTheme;
  const theme = getThemeClasses(paper);

  const pages = manifest?.pages ?? NO_PAGES;
  const sections = manifest?.sections ?? NO_SECTIONS;

  // ── Open: pages, saved view and saved place ─────────────────────────────────────
  const progressKey = `readProgress:${filePath}`;
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        // In this order: opening converts places saved by earlier versions.
        const opened = await book.comic(filePath);
        const saved = await Promise.resolve(window.electronAPI?.getSetting(progressKey)).catch(() => null);
        if (!live) return;
        const m = opened.manifest;
        settled.current = opened.view !== null;
        let start: ComicJump = { page: 0, edge: "start" };
        try {
          const p = JSON.parse(saved || "null") as { chapter?: number; page?: number; offset?: number } | null;
          const s = m.sections[p?.chapter ?? 0];
          if (p && s) start = { page: s.start + Math.min(Math.max(0, p.page ?? 0), s.count - 1), edge: "start", offset: p.offset };
        } catch { /* unreadable: start at the beginning */ }
        setView(opened.view ?? initialComicView(m, opened.lastDirection));
        setPosition({ page: start.page, offset: start.offset ?? 0 });
        setJump(start);
        setManifest(m);
        if (!m.sizesPending) return;
        const sizes = await book.comicSizes(filePath);
        if (!live) return;
        const measured = m.pages.map((p, i) => (sizes[i]?.width ? { ...p, ...sizes[i] } : p));
        setManifest({ ...m, pages: measured, sizesPending: false });
        if (!settled.current) setView(initialComicView({ ...m, pages: measured }, opened.lastDirection));
      } catch (err) {
        if (live) setError((prev) => prev ?? reasonOf(err));
      }
    })();
    return () => { live = false; };
  }, [filePath, progressKey]);

  /** A page whose header couldn't be read is measured when it loads. */
  const handleSize = useCallback((index: number, size: ComicPageSize) => {
    setManifest((m) => (!m || m.pages[index].width > 0 || !size.width ? m : { ...m, pages: m.pages.map((p, i) => (i === index ? { ...p, ...size } : p)) }));
  }, []);

  // ── Where we are ────────────────────────────────────────────────────────────────
  const strip = view?.layout === "strip";
  const rtl = view?.direction === "rtl" && !strip;
  const spreads = useMemo(
    () => buildSpreads(pages, { double: view?.layout === "double", coverAlone: view?.coverAlone ?? true }),
    [pages, view?.layout, view?.coverAlone],
  );
  const spreadIndex = spreadIndexOf(spreads, position.page);
  const current = useMemo(() => (strip ? [position.page] : spreads[spreadIndex] ?? [0]), [strip, position.page, spreads, spreadIndex]);
  const page = current[0];
  const sectionIndex = sectionIndexOf(sections, page);
  const section = sections[sectionIndex];
  const pageInSection = page - (section?.start ?? 0);

  const goTo = useCallback((target: number, edge: "start" | "end" = "start") => {
    const p = Math.max(0, Math.min(target, pages.length - 1));
    turned.current = false;
    setPosition({ page: p, offset: 0 });
    setJump({ page: p, edge });
  }, [pages.length]);

  const step = useCallback((dir: 1 | -1) => {
    const next = strip ? position.page + dir : spreads[spreadIndex + dir]?.[0];
    if (next === undefined) return;
    goTo(next, strip || dir > 0 ? "start" : "end");
    turned.current = true;
  }, [strip, position.page, spreads, spreadIndex, goTo]);

  const handlePosition = useCallback((p: number, offset: number) => setPosition((cur) => (cur.page === p && cur.offset === offset ? cur : { page: p, offset })), []);

  // ── View settings ───────────────────────────────────────────────────────────────
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeView = useCallback((patch: Partial<ComicView>) => {
    if (!view) return;
    const next = { ...view, ...patch };
    settled.current = true;
    setView(next);
    if (patch.layout && patch.layout !== view.layout) { setZoom(1); goTo(page); }
    if (patch.fit) setZoom(1);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void book.saveComicView(filePath, next).catch(() => undefined); }, 200);
  }, [view, page, goTo, filePath]);

  const changeZoom = useCallback((dir: 1 | -1 | 0) => {
    if (strip && view) {
      if (dir !== 0) changeView({ stripWidth: Math.min(STRIP_WIDTH.max, Math.max(STRIP_WIDTH.min, view.stripWidth + dir * STRIP_WIDTH.step)) });
      return;
    }
    setZoom((z) => (dir === 0 ? 1 : ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))]));
  }, [strip, view, changeView]);

  // ── Saved place and reading activity (same records as the text reader) ──────────
  const total = sections.length;
  const sectionCount = section?.count ?? 1;
  const sectionTitle = section?.title ?? "";
  useEffect(() => {
    if (!total) return;
    const t = setTimeout(() => {
      void window.electronAPI?.setSetting(progressKey, JSON.stringify({
        chapter: sectionIndex, page: pageInSection, totalChapters: total, totalPages: sectionCount, ...(strip ? { offset: Math.round(position.offset * 1000) / 1000 } : {}),
      }));
    }, 400);
    return () => clearTimeout(t);
  }, [progressKey, total, sectionIndex, sectionCount, pageInSection, strip, position.offset]);
  useEffect(() => {
    if (!total) return;
    const t = setTimeout(() => {
      void window.electronAPI?.recordPageView(filePath, title, sectionIndex, sectionTitle, pageInSection, sectionCount, total);
    }, 1000);
    return () => clearTimeout(t);
  }, [filePath, title, total, sectionIndex, sectionTitle, pageInSection, sectionCount]);

  // Reading time per day, for the Stats page.
  useReadingClock({ filePath, title, ready: total > 0, page: `${sectionIndex}:${pageInSection}`, listening: false, activity: "" });

  // Read to the last page: the library can mark it finished. Jumping there doesn't count.
  const atEnd = pages.length > 0 && (strip ? position.page === pages.length - 1 && position.offset >= 1 : current.includes(pages.length - 1));
  useEffect(() => {
    const onWheel = () => { turned.current = true; };
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);
  useEffect(() => {
    if (!atEnd) return;
    const t = setTimeout(() => {
      if (turned.current) void rpc("library:reading:end", filePath).catch(() => undefined);
    }, 2000);
    return () => clearTimeout(t);
  }, [atEnd, filePath]);

  const { bookmarks, toggle: toggleBookmark, remove: removeBookmark } = useComicBookmarks(filePath, sections);
  const isBookmarked = bookmarks.some((b) => current.includes(b.page));

  // ── Controls: shown on open, near the edges, or pinned with a click ─────────────
  const loaded = !!manifest;
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => setPinned(false), 3000);
    return () => clearTimeout(t);
  }, [loaded]);
  useEffect(() => {
    const onMove = (e: MouseEvent) => setNearEdge(e.clientY < EDGE || window.innerHeight - e.clientY < EDGE);
    const onLeave = () => setNearEdge(false);
    window.addEventListener("mousemove", onMove);
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
    };
  }, []);
  const showChrome = pinned || nearEdge || (panel !== null && panel !== "translate") || !manifest;
  const toggleChrome = useCallback(() => setPinned((v) => !v), []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  }, []);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Menus and tooltips render outside this tree: the paper's appearance goes on <html>.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (paper === "dark") root.removeAttribute("data-appearance");
    else root.setAttribute("data-appearance", "light");
    root.style.colorScheme = paper === "dark" ? "dark" : "light";
    return () => {
      root.removeAttribute("data-appearance");
      root.style.removeProperty("color-scheme");
    };
  }, [paper]);

  // ── Keyboard ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const run = (fn: () => void) => { e.preventDefault(); fn(); };
      if (mod && key === "w" && !e.shiftKey && !e.altKey) return run(() => window.electronAPI?.close());
      // Esc closes what is open; it never closes the window.
      if (key === "escape") { if (panel) setPanel(null); else if (document.fullscreenElement) void document.exitFullscreen(); return; }
      if (!view || !pages.length || e.altKey) return;
      if (mod) {
        if (key === "b") run(() => toggleBookmark(current));
        else if (key === "=" || key === "+") run(() => changeZoom(1));
        else if (key === "-") run(() => changeZoom(-1));
        else if (key === "0") run(() => changeZoom(0));
        return;
      }
      const onButton = (e.target as HTMLElement | null)?.closest?.("button, [role=switch], [role=slider]");
      switch (key) {
        // Arrows are physical: in right-to-left, ← is the next page.
        case "arrowright": return run(() => step(rtl ? -1 : 1));
        case "arrowleft": return run(() => step(rtl ? 1 : -1));
        case "arrowdown": return run(() => { turned.current = true; viewRef.current?.nudge(1); });
        case "arrowup": return run(() => viewRef.current?.nudge(-1));
        case "pagedown": return run(() => { turned.current = true; viewRef.current?.advance(1); });
        case "pageup": return run(() => viewRef.current?.advance(-1));
        case " ": if (!onButton) run(() => { turned.current = true; viewRef.current?.advance(e.shiftKey ? -1 : 1); }); return;
        case "home": return run(() => goTo(0));
        case "end": return run(() => goTo(pages.length - 1));
        case "1": return run(() => changeView({ layout: "single" }));
        case "2": return run(() => changeView({ layout: "double" }));
        case "3": return run(() => changeView({ layout: "strip" }));
        case "r": if (!strip) run(() => changeView({ direction: rtl ? "ltr" : "rtl" })); return;
        case "t": return run(() => setPanel((p) => (p === "translate" ? null : "translate")));
        case "f": return run(toggleFullscreen);
        case "b": return run(() => toggleBookmark(current));
        case "+": case "=": return run(() => changeZoom(1));
        case "-": return run(() => changeZoom(-1));
        case "0": return run(() => changeZoom(0));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, panel, current, step, rtl, strip, goTo, pages.length, changeView, changeZoom, toggleBookmark, toggleFullscreen]);

  if (!isLoaded) return null;

  return (
    <div className={`relative h-screen overflow-hidden ${theme.bg}`} data-appearance={paper === "dark" ? undefined : "light"}>
      {error && !manifest ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
          <AlertCircle className="size-5 text-label-secondary" strokeWidth={1.75} />
          <p className="text-base font-medium text-label">This comic couldn’t be opened</p>
          <p className="max-w-md text-sm text-label-secondary">{error}</p>
        </div>
      ) : !manifest || !view ? (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="size-5 animate-spin text-label-secondary" strokeWidth={1.75} />
        </div>
      ) : (
        // The translation is read beside the art, so the page makes room for it.
        <div className={cn("h-full", panel === "translate" && "pr-84")}>
          {strip ? (
            <StripView ref={viewRef} pages={pages} view={view} jump={jump} onPosition={handlePosition} onZoom={changeZoom} onToggleChrome={toggleChrome} onSize={handleSize} />
          ) : (
            <PagedView ref={viewRef} pages={pages} spreads={spreads} spreadIndex={spreadIndex} view={view} zoom={zoom} jump={jump} onStep={step} onZoom={changeZoom} onToggleChrome={toggleChrome} onSize={handleSize} />
          )}
        </div>
      )}

      <AnimatePresence>
        {showChrome && (
          <motion.header key="header" {...FADE} className="absolute inset-x-0 top-0 z-20">
            <ComicHeader
              title={title} subtitle={sectionTitle || author} ready={!!manifest} layout={view?.layout ?? "single"}
              isFullscreen={isFullscreen} isBookmarked={isBookmarked} showPages={panel === "pages"} showView={panel === "view"} showTranslate={panel === "translate"}
              onLayoutChange={(layout) => changeView({ layout })}
              onPagesToggle={() => setPanel((p) => (p === "pages" ? null : "pages"))}
              onViewToggle={() => setPanel((p) => (p === "view" ? null : "view"))}
              onTranslateToggle={() => setPanel((p) => (p === "translate" ? null : "translate"))}
              onBookmarkToggle={() => toggleBookmark(current)}
              onFullscreenToggle={toggleFullscreen}
            />
          </motion.header>
        )}
        {showChrome && manifest && (
          <motion.footer key="footer" {...FADE} className="absolute inset-x-0 bottom-0 z-20">
            <ComicFooter pages={pages} current={current} sectionTitle={sectionTitle} rtl={rtl} onStep={step} onSeek={goTo} />
          </motion.footer>
        )}
        {panel === "pages" && manifest && (
          <ComicPagesPanel key="pages" pages={pages} sections={sections} current={current} bookmarks={bookmarks} onSelect={goTo} onDeleteBookmark={removeBookmark} onClose={() => setPanel(null)} />
        )}
        {panel === "translate" && manifest && (
          <ComicTranslatePanel key="translate" filePath={filePath} bookTitle={title} direction={strip || !rtl ? "ltr" : "rtl"} pages={current.map((p) => ({ page: p, url: pages[p].url }))} onClose={() => setPanel(null)} />
        )}
        {panel === "view" && view && (
          <ComicViewPanel key="view" view={view} paper={paper} onChange={changeView}
            onPaperChange={(t) => updateSettings({ readingTheme: t, paperFollowsApp: false })} onClose={() => setPanel(null)} />
        )}
      </AnimatePresence>
    </div>
  );
}
