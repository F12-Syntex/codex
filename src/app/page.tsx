"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import type { Section, NavView } from "@/components/sidebar/app-sidebar";
import { ContentToolbar } from "@/components/content/content-toolbar";
import type { ViewMode } from "@/components/content/content-toolbar";
import { ContentGrid } from "@/components/content/content-grid";
import { TitleBar } from "@/components/title-bar";
import { Dock, type DockModal } from "@/components/dock";
import { SearchOverlay } from "@/components/search-overlay";
import { SettingsPage } from "@/components/pages/settings-page";
import { ChangelogPage } from "@/components/pages/changelog-page";
import { StatsPage } from "@/components/pages/stats-page";
import { InstallerPage } from "@/components/pages/installer-page";
import { LibrarySearchPage } from "@/components/pages/library-search-page";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InkCanvas } from "@/components/ui/ink-canvas";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { SHORTCUT_REGISTRY, parseKeys, matchesShortcut, shouldIgnoreShortcut } from "@/lib/shortcuts";
import { groupByView, libraryItemToMockItem, type LibraryData, type MockItem } from "@/lib/mock-data";
import { DEFAULT_THEME, FONT_FAMILY_CSS, type ThemeConfig } from "@/lib/theme";
import { BookDetailsModal } from "@/components/content/book-details-modal";
import { HomePage } from "@/components/content/home-page";
import { CollectionModals } from "@/components/content/collection-modals";
import { ShelvesProvider, useShelves } from "@/lib/library/useShelves";
import { shelfOf, viewOf } from "@shared/library/collections";
import { SeriesReviewModal } from "@/components/content/series-review-modal";
import { hasRpc, rpc } from "@/lib/ai/rpc";
import { useLibraryOverview, useLibraryTagRun } from "@/lib/library/useLibraryAI";
import { emitLibraryChanged } from "@/lib/library/bridge";
import { useLibraryShelves } from "@/lib/library/useLibraryShelves";
import { useReadingProgress } from "@/lib/library/useReadingProgress";
import { useBrowseContext, useShelfBrowse } from "@/lib/library/useShelfBrowse";
import { useGridNavigation, type GridDirection } from "@/lib/library/useGridNavigation";
import { usePaletteActions } from "@/lib/library/usePaletteActions";
import { FilterChips, filterSummary } from "@/components/library/browse-controls";
import { BulkEditModal } from "@/components/library/bulk-edit-modal";
import { QuickLook } from "@/components/library/quick-look";
import { LibraryToasts, useToasts } from "@/components/library/toasts";
import type { BulkEditRequest, LibraryEvent } from "@shared/library/types";
import { defaultView } from "@shared/library/shelves";

const viewLabelMap: Record<NavView, string> = {
  home: "Home",
  dropped: "Did Not Finish",
  collection: "Collection",
  bookshelf: "Bookshelf",
  "read-later": "Read Later",
  reading: "Reading",
  finished: "Finished",
  series: "Series",
  completed: "Finished",
  settings: "Settings",
  stats: "Stats",
  changelog: "What's New",
  installer: "Discover",
  "text-search": "Search inside books",
};

const countBooks = (n: number) => `${n} ${n === 1 ? "book" : "books"}`;

const noopSubscribe = () => () => {};

/** Full-page views that are not a library shelf (no import / filter there). */
const PAGE_VIEWS = new Set<NavView>(["settings", "stats", "changelog", "installer", "text-search"]);

export default function Home() {
  const [activeSection, setActiveSection] = useState<Section>("books");
  const [activeView, setActiveView] = useState<NavView>("home");
  const [collectionId, setCollectionId] = useState<number | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Kept here so the search survives a visit to another view.
  const [textQuery, setTextQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [theme, setTheme] = useState<ThemeConfig>(DEFAULT_THEME);
  const [dockPanel, setDockPanel] = useState<DockModal>(null);
  const [seriesOpen, setSeriesOpen] = useState(false);
  // Library AI (F5): accepted genres / series per book, and the library-wide tagging run.
  const { overview } = useLibraryOverview();
  const tagRun = useLibraryTagRun();
  const { bookData, comicData, setBookData, setComicData, patchItems } = useLibraryShelves();
  const { toasts, show: showToast, dismiss: dismissToast } = useToasts();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  // Static for the window's lifetime; `false` on the server render.
  const isDev = useSyncExternalStore(noopSubscribe, () => window.electronAPI?.isDev ?? false, () => false);
  // A book Codex re-shelved because it was opened or finished.
  const readingProgress = useReadingProgress(useCallback((e: Extract<LibraryEvent, { type: "shelved" }>) => {
    patchItems([e.move]);
    showToast({
      id: `shelved:${e.move.filePath}`,
      message: `“${e.title}” moved to ${e.reason === "opened" ? "Reading" : e.move.view === "completed" ? "Completed" : "Finished"}`,
      action: {
        label: "Undo",
        run: () => void rpc("library:reading:undo", e.undoId).then((move) => move && patchItems([move])).catch(() => {}),
      },
    });
  }, [patchItems, showToast]));
  // Ratings, finish dates and collections, over every book of both sections.
  const shelves = useShelves({ bookData, comicData, overview, progress: readingProgress });
  // The books being edited; kept while the sheet closes, when the selection is already gone.
  const [bulkItems, setBulkItems] = useState<MockItem[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [quickLookId, setQuickLookId] = useState<number | null>(null);
  const [quickLookOpen, setQuickLookOpen] = useState(false);
  const [detailsItem, setDetailsItem] = useState<MockItem | null>(null);
  // Kept separate from the item so the modal stays mounted and its exit
  // animation plays; the item is swapped (and the modal re-keyed) on open.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const lastSelectedIdRef = useRef<number | null>(null);
  const themeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);


  // ── Load data from database on mount ──────────────

  const refreshLibrary = useCallback(() => {
    if (!window.electronAPI?.getItems) return;
    Promise.all([
      window.electronAPI.getItems("books"),
      window.electronAPI.getItems("comic"),
    ]).then(([books, comics]) => {
      setBookData(groupByView(books));
      setComicData(groupByView(comics));
    });
  }, [setBookData, setComicData]);

  useEffect(() => {
    refreshLibrary();
  }, [refreshLibrary]);

  // Listen for library changes (e.g. download auto-import)
  useEffect(() => {
    window.electronAPI?.onLibraryChanged?.(() => refreshLibrary());
  }, [refreshLibrary]);

  // ── Load settings from database on mount ──────────

  // Only the theme is needed here: never pull every setting (AI blobs
  // included) over IPC at start-up (AI_AUDIT §7 #5).
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.getSetting) return;
    api.getSetting("theme").then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as Partial<ThemeConfig>;
        setTheme((prev) => ({ ...prev, ...saved }));
      } catch { /* ignore invalid JSON */ }
    });
  }, []);

  // ── Auto-scan on launch ───────────────────────────

  useEffect(() => {
    if (!window.electronAPI?.getSetting || !window.electronAPI?.scanFolder) return;
    Promise.all([
      window.electronAPI.getSetting("autoScan"),
      window.electronAPI.getSetting("libraryPath"),
    ]).then(([autoScan, libraryPath]) => {
      if (autoScan === "true" && libraryPath) {
        // Scan both sections
        Promise.all([
          window.electronAPI.scanFolder(libraryPath, "books", "bookshelf"),
          window.electronAPI.scanFolder(libraryPath, "comic", "series"),
        ]).then(([newBooks, newComics]) => {
          if (newBooks?.length) {
            setBookData((prev) => {
              const items = newBooks.map(libraryItemToMockItem);
              return { ...prev, bookshelf: [...(prev.bookshelf ?? []), ...items] };
            });
          }
          if (newComics?.length) {
            setComicData((prev) => {
              const items = newComics.map(libraryItemToMockItem);
              return { ...prev, series: [...(prev.series ?? []), ...items] };
            });
          }
        });
      }
    });
  }, [setBookData, setComicData]);

  // ── Save theme to database (debounced) ────────────

  const handleThemeChange = useCallback((patch: Partial<ThemeConfig>) => {
    setTheme((prev) => {
      const next = { ...prev, ...patch };
      // Debounce save to DB
      if (themeDebounceRef.current) clearTimeout(themeDebounceRef.current);
      themeDebounceRef.current = setTimeout(() => {
        window.electronAPI?.setSetting("theme", JSON.stringify(next));
      }, 500);
      return next;
    });
  }, []);

  const handleSectionChange = useCallback((section: Section) => {
    setActiveSection(section);
    setActiveView(section === "books" ? "bookshelf" : "series");
    setSelectedIds(new Set());
  }, []);

  /** Show "Search inside books", optionally with a query (e.g. from the command palette). */
  const openTextSearch = useCallback((query?: string) => {
    if (query !== undefined) setTextQuery(query);
    setActiveView("text-search");
    setSelectedIds(new Set());
  }, []);

  const handleOpenCollection = useCallback((id: number) => {
    setCollectionId(id);
    setActiveView("collection");
    setSelectedIds(new Set());
  }, []);

  /** Which section a book is in: Home and collections show both at once. */
  const sectionOf = useCallback(
    (id: number): Section => (Object.values(comicData).some((list) => list?.some((i) => i.id === id)) ? "comic" : "books"),
    [comicData],
  );

  /** Move an item to a different view within its section */
  const handleMoveItem = useCallback((id: number, view: NavView) => {
    const targetView = viewOf(shelfOf(view), sectionOf(id));
    window.electronAPI?.moveItem(id, targetView);
    patchItems([{ id, view: targetView }]);
  }, [patchItems, sectionOf]);

  /** Delete an item */
  const handleDeleteItem = useCallback((id: number) => {
    window.electronAPI?.deleteItem(id);
    const setter = sectionOf(id) === "books" ? setBookData : setComicData;
    setter((prev) => {
      const next = { ...prev };
      for (const [view, items] of Object.entries(next)) {
        const idx = items?.findIndex((i) => i.id === id) ?? -1;
        if (idx !== -1 && items) {
          next[view as NavView] = items.filter((_, i) => i !== idx);
          return next;
        }
      }
      return prev;
    });
  }, [sectionOf, setBookData, setComicData]);

  /** Transfer an item between books and comics */
  const handleTransferItem = useCallback((id: number, targetSection: Section) => {
    const view = defaultView(targetSection);
    window.electronAPI?.transferItem(id, targetSection, view);
    patchItems([{ id, section: targetSection, view }]);
  }, [patchItems]);

  /** Change several books at once (edit sheet, "Move to", palette), with Undo. */
  const applyBulk = useCallback(async (req: BulkEditRequest, message: string) => {
    if (req.ids.length === 0) return;
    try {
      const { undoId, items } = await rpc("library:bulk:apply", req);
      patchItems(items);
      emitLibraryChanged();
      showToast({
        id: "bulk",
        message,
        action: {
          label: "Undo",
          run: () => void rpc("library:bulk:undo", undoId).then((back) => {
            patchItems(back);
            emitLibraryChanged();
          }).catch(() => {}),
        },
      });
    } catch {
      showToast({ id: "bulk", message: "Couldn’t save the change. Nothing was edited.", tone: "danger" });
    }
  }, [patchItems, showToast]);

  /** Save details from book details modal */
  const handleSaveDetails = useCallback((id: number, fields: { title?: string; author?: string; cover?: string }, meta?: { description?: string; genres?: string[] }) => {
    // Update DB
    if (fields.title || fields.author || fields.cover) {
      window.electronAPI?.updateItemMeta(id, fields);
    }
    if (meta) {
      const item = [...Object.values(bookData), ...Object.values(comicData)]
        .flat()
        .find((i) => i?.id === id);
      if (item) {
        window.electronAPI?.setSetting(`bookMeta:${item.filePath}`, JSON.stringify(meta));
      }
    }

    // Update local state
    patchItems([{ id, ...(fields.title ? { title: fields.title } : {}), ...(fields.author ? { author: fields.author } : {}), ...(fields.cover ? { cover: fields.cover } : {}) }]);
  }, [bookData, comicData, patchItems]);

  /** Open the details modal for an item */
  const handleViewDetails = useCallback((item: MockItem) => {
    setDetailsItem(item);
    setDetailsOpen(true);
  }, []);

  /** Open a book in the reader window */
  const handleOpenItem = useCallback((item: MockItem) => {
    window.electronAPI?.openReader({
      id: item.id,
      title: item.title,
      author: item.author,
      filePath: item.filePath,
      cover: item.cover,
      format: item.format,
    });
  }, []);

  /** Import files via Electron file dialog */
  const handleImport = useCallback(async () => {
    if (!window.electronAPI?.importFiles) return;
    if (PAGE_VIEWS.has(activeView)) return;
    // Home and collections aren't shelves: new files land on the section's main one.
    const defaultView = activeView === "home" || activeView === "collection" ? viewOf("library", activeSection) : activeView;
    const items = await window.electronAPI.importFiles(activeSection, defaultView);
    if (!items || items.length === 0) return;
    const mockItems = items.map(libraryItemToMockItem);
    const setter = activeSection === "books" ? setBookData : setComicData;
    setter((prev) => ({
      ...prev,
      [defaultView]: [...(prev[defaultView] ?? []), ...mockItems],
    }));
    const target = activeView === "collection" ? shelves.collections.find((c) => c.id === collectionId) : undefined;
    if (target?.kind === "manual") {
      void shelves.setMembers(target.id, items.map((i) => i.filePath), true).catch((e) => console.error("[collections] import", e));
    }
  }, [activeSection, activeView, shelves, collectionId, setBookData, setComicData]);

  /** Import items from folder scan (called from Settings) */
  const handleImportItems = useCallback((items: LibraryItem[]) => {
    if (items.length === 0) return;
    const mockItems = items.map(libraryItemToMockItem);
    const setter = activeSection === "books" ? setBookData : setComicData;
    const defaultView = activeSection === "books" ? "bookshelf" : "series";
    setter((prev) => ({
      ...prev,
      [defaultView]: [...(prev[defaultView] ?? []), ...mockItems],
    }));
  }, [activeSection, setBookData, setComicData]);

  useEffect(() => {
    const parsed = SHORTCUT_REGISTRY.filter((s) => !s.grid && s.scope !== "reader").map((s) => ({
      ...s,
      parsed: parseKeys(s.keys),
    }));

    const handler = (e: KeyboardEvent) => {
      // Not while typing, and not behind a modal (it owns the keyboard).
      if (shouldIgnoreShortcut(e)) return;

      // Escape clears selection
      if (e.key === "Escape" && selectedIds.size > 0) {
        e.preventDefault();
        setSelectedIds(new Set());
        return;
      }

      for (const s of parsed) {
        if (matchesShortcut(e, s.parsed)) {
          e.preventDefault();
          switch (s.id) {
            case "search":
              setSearchOpen(true);
              break;
            case "text-search":
              openTextSearch();
              break;
            case "import":
              void handleImport();
              break;
            case "toggle-sidebar":
              setSidebarCollapsed((v) => !v);
              break;
            case "switch-books":
              handleSectionChange("books");
              break;
            case "switch-comic":
              handleSectionChange("comic");
              break;
            case "grid-view":
              setViewMode("grid");
              break;
            case "list-view":
              setViewMode("list");
              break;
          }
          return;
        }
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleSectionChange, handleImport, openTextSearch, selectedIds]);

  const activeCollection = activeView === "collection" ? shelves.collections.find((c) => c.id === collectionId) : undefined;
  const viewLabel = activeCollection?.name ?? viewLabelMap[activeView] ?? activeView;
  const data = activeSection === "books" ? bookData : comicData;
  const { itemsOf } = shelves;
  const openCollection = useMemo(
    () => (activeView === "collection" && collectionId !== null ? { id: collectionId, items: itemsOf(collectionId) } : undefined),
    [activeView, collectionId, itemsOf],
  );
  const browseCtx = useBrowseContext(readingProgress, overview);
  const { rawItems, items: processedItems, facets, prefs, filtered, continueItems, onSortChange, onFiltersChange, clearFilters } =
    useShelfBrowse({ section: activeSection, view: activeView, data, ctx: browseCtx, collection: openCollection });
  // Every shelf of both sections, so Detect series can show covers of volumes on other shelves.
  const libraryItems = useMemo(
    () => [...Object.values(bookData), ...Object.values(comicData)].flatMap((list) => list ?? []),
    [bookData, comicData],
  );

  const seriesOf = useCallback((filePath: string) => overview[filePath]?.series, [overview]);

  const tagProgress = tagRun.running && tagRun.run ? { done: tagRun.run.done + tagRun.run.failed, total: tagRun.run.total } : null;
  // No hydration branch (conventions §13.12): `false` on the server and the first client render.
  const libraryAIAvailable = useSyncExternalStore(noopSubscribe, hasRpc, () => false);

  /** Toggle selection of an item (ctrl+click / shift+click) */
  const handleToggleSelect = useCallback((id: number, shiftKey: boolean) => {
    if (shiftKey && lastSelectedIdRef.current !== null) {
      const lastIdx = processedItems.findIndex((i) => i.id === lastSelectedIdRef.current);
      const currIdx = processedItems.findIndex((i) => i.id === id);
      if (lastIdx !== -1 && currIdx !== -1) {
        const [start, end] = lastIdx < currIdx ? [lastIdx, currIdx] : [currIdx, lastIdx];
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (let i = start; i <= end; i++) next.add(processedItems[i].id);
          return next;
        });
        return;
      }
    }
    lastSelectedIdRef.current = id;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [processedItems]);

  /** Delete multiple items at once */
  const handleBatchDelete = useCallback((ids: Set<number>) => {
    for (const id of ids) window.electronAPI?.deleteItem(id);
    const remove = (prev: LibraryData) => {
      const next = { ...prev };
      for (const [view, items] of Object.entries(next)) {
        if (items) next[view as NavView] = items.filter((i) => !ids.has(i.id));
      }
      return next;
    };
    // A collection's selection can hold both sections.
    setBookData(remove);
    setComicData(remove);
    setSelectedIds(new Set());
  }, [setBookData, setComicData]);

  /** Move multiple items to a different view */
  const handleBatchMove = useCallback((ids: Set<number>, targetView: NavView) => {
    void applyBulk({ ids: [...ids], view: targetView }, `Moved ${countBooks(ids.size)} to ${viewLabelMap[targetView] ?? targetView}`);
    setSelectedIds(new Set());
  }, [applyBulk]);

  /** The selection in the order it is shown (volumes are numbered in that order). */
  const selectedItems = useMemo(() => {
    const shown = processedItems.filter((i) => selectedIds.has(i.id));
    const ids = new Set(shown.map((i) => i.id));
    return [...shown, ...continueItems.filter((i) => selectedIds.has(i.id) && !ids.has(i.id))];
  }, [processedItems, continueItems, selectedIds]);

  // ── Keyboard: arrows, Quick Look, open ─────────
  const itemById = useCallback((id: number | null) => (id === null ? null : libraryItems.find((i) => i.id === id) ?? null), [libraryItems]);
  const isShelf = !PAGE_VIEWS.has(activeView) && activeView !== "home";
  const nav = useGridNavigation({
    enabled: isShelf,
    selectedId: selectedIds.size === 1 ? [...selectedIds][0] : null,
    onOpen: (id) => {
      const item = itemById(id);
      if (item) handleOpenItem(item);
    },
    onQuickLook: (id) => {
      setQuickLookId(id);
      setQuickLookOpen(true);
    },
  });
  const quickLookItem = itemById(quickLookId);
  const closeQuickLook = () => {
    setQuickLookOpen(false);
    // After the modal handed focus back to where it was opened.
    setTimeout(nav.focusCurrent, 50);
  };
  const quickLookProgress = quickLookItem ? readingProgress[quickLookItem.filePath] : undefined;

  // ── Command palette ────────────────────────────
  const { actions, bookActions } = usePaletteActions({
    section: activeSection, view: activeView, isShelf, viewMode, theme, bookData, comicData, ctx: browseCtx,
    collections: shelves.collections, collectionId,
    openCollection: handleOpenCollection,
    openTextSearch,
    goTo: (section, view) => {
      setActiveSection(section);
      setActiveView(view);
      setSelectedIds(new Set());
    },
    setViewMode,
    setTheme: handleThemeChange,
    toggleSidebar: () => setSidebarCollapsed((v) => !v),
    openShortcuts: () => {
      setSelectedIds(new Set());
      setDockPanel("shortcuts");
    },
    importHere: () => void handleImport(),
    refreshLibrary,
    openItem: handleOpenItem,
    viewDetails: handleViewDetails,
    moveItem: (item, to, label) => void applyBulk({ ids: [item.id], ...to }, `“${item.title}” moved to ${label}`),
    toast: showToast,
  });

  // ── Theme lives on <html> ───────────────────────
  // Every portal (Spotlight, modals, menus, tooltips) renders outside the app
  // tree, so the theme attributes and vars must sit on the document root.
  // Layout effect: lands before children's passive effects (InkCanvas reads
  // its tokens from <html>) and before paint, so no frame shows a stale theme.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const attrs: Record<string, string | undefined> = {
      "data-accent": theme.accent,
      "data-appearance": theme.appearance,
      "data-tint": theme.tintSurfaces ? "true" : undefined,
      "data-cursor": theme.cursorStyle !== "default" ? theme.cursorStyle : undefined,
    };
    const fontFamily = FONT_FAMILY_CSS[theme.fontFamily] ?? FONT_FAMILY_CSS.system;
    const vars: Record<string, string> = {
      "--radius": `${theme.borderRadius / 16}rem`,
      // "Surface glass" (50–100%): globals.css multiplies every material's
      // alpha by this.
      "--surface-opacity": String(Math.min(100, Math.max(50, theme.surfaceOpacity ?? 100)) / 100),
      // `font-sans` (body, and so every portal) resolves to --font-ui.
      "--font-ui": fontFamily,
    };
    if (theme.accent === "custom" && theme.customAccentColor) {
      const hex = theme.customAccentColor;
      vars["--accent-brand"] = hex;
      vars["--accent-brand-dim"] = `${hex}26`;
      vars["--accent-brand-subtle"] = `${hex}14`;
      vars["--accent-brand-fg"] = "#fafafa";
    }

    for (const [name, value] of Object.entries(attrs)) {
      if (value === undefined) root.removeAttribute(name);
      else root.setAttribute(name, value);
    }
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    root.style.fontFamily = fontFamily;
    root.style.colorScheme = theme.appearance === "light" ? "light" : "dark";

    return () => {
      for (const name of Object.keys(attrs)) root.removeAttribute(name);
      for (const name of Object.keys(vars)) root.style.removeProperty(name);
      root.style.removeProperty("font-family");
      root.style.removeProperty("color-scheme");
    };
  }, [
    theme.accent,
    theme.appearance,
    theme.tintSurfaces,
    theme.cursorStyle,
    theme.fontFamily,
    theme.borderRadius,
    theme.customAccentColor,
    theme.surfaceOpacity,
  ]);

  const contentStyle = useMemo(() => {
    const s: React.CSSProperties = {};
    if (theme.backgroundImage) {
      s.backgroundImage = `url(${theme.backgroundImage})`;
      s.backgroundSize = "cover";
      s.backgroundPosition = "center";
    }
    return s;
  }, [theme.backgroundImage]);

  const overlayStyle = useMemo(() => {
    if (!theme.backgroundImage) return undefined;
    const s: React.CSSProperties = {
      backgroundColor: `color-mix(in srgb, var(--canvas) ${theme.backgroundOpacity}%, transparent)`,
      backdropFilter: theme.backgroundBlur > 0 ? `blur(${theme.backgroundBlur}px)` : undefined,
    };
    return s;
  }, [theme.backgroundImage, theme.backgroundOpacity, theme.backgroundBlur]);

  const showInk = !theme.backgroundImage && theme.ambientBackground !== false;

  return (
    <TooltipProvider>
    <ShelvesProvider value={shelves}>
      <div className="app-canvas relative flex h-full overflow-hidden">
        {/* ── Backdrop: wallpaper, or the living ink canvas ── */}
        {theme.backgroundImage ? (
          <div className="pointer-events-none absolute inset-0" style={contentStyle}>
            <div className="absolute inset-0" style={overlayStyle} />
          </div>
        ) : showInk ? (
          // Theme changes reach the canvas through <html> (it observes the
          // attributes / vars mirrored above) — no remount, no re-init.
          <InkCanvas className="absolute inset-0" />
        ) : null}

        {/* No z-index here: a stacking context would cut every glass surface inside off from the
            backdrop. Later positioned siblings already paint above the absolute canvas. */}
        <ResizablePanelGroup orientation="horizontal" className="relative h-full overflow-hidden">
          {!sidebarCollapsed && (
            <>
              <ResizablePanel
                defaultSize={`${theme.sidebarWidth}%`}
                minSize="200px"
                maxSize="400px"
              >
                {/* Floating source list, inset from the window edges */}
                <div className="h-full py-2 pl-2">
                  <AppSidebar
                    activeSection={activeSection}
                    onSectionChange={handleSectionChange}
                    activeView={activeView}
                    onViewChange={(v: NavView) => { setActiveView(v); setSelectedIds(new Set()); }}
                    data={data}
                    activeCollectionId={collectionId}
                    onOpenCollection={handleOpenCollection}
                    isDev={isDev}
                  />
                </div>
              </ResizablePanel>
              <ResizableHandle className="w-2 bg-transparent" />
            </>
          )}
          <ResizablePanel defaultSize={sidebarCollapsed ? "100%" : `${100 - theme.sidebarWidth}%`}>
            <div className="flex h-full min-w-0 flex-col">
              <TitleBar
                showIdentity={sidebarCollapsed}
                onSearchOpen={() => setSearchOpen(true)}
              />
              <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex h-full min-h-0 flex-col">
                  {activeView === "settings" ? (
                    <SettingsPage onImportItems={handleImportItems} onLibraryCleared={refreshLibrary} activeSection={activeSection} theme={theme} onThemeChange={handleThemeChange} />
                  ) : activeView === "stats" ? (
                    <StatsPage items={libraryItems} onOpenItem={handleOpenItem} />
                  ) : activeView === "changelog" ? (
                    <ChangelogPage />
                  ) : activeView === "installer" ? (
                    <InstallerPage />
                  ) : activeView === "home" ? (
                    <HomePage
                      coverStyle={theme.coverStyle}
                      showFormatBadge={theme.showFormatBadge}
                      readingProgress={readingProgress}
                      seriesOf={seriesOf}
                      onImport={handleImport}
                      onOpenItem={handleOpenItem}
                      onViewDetails={handleViewDetails}
                      onMoveItem={handleMoveItem}
                      onDeleteItem={handleDeleteItem}
                      onTransferItem={handleTransferItem}
                    />
                  ) : activeView === "text-search" ? (
                    <LibrarySearchPage query={textQuery} onQueryChange={setTextQuery} items={libraryItems} />
                  ) : (
                    <>
                      <ContentGrid
                        items={processedItems}
                        viewMode={viewMode}
                        coverStyle={theme.coverStyle}
                        showFormatBadge={theme.showFormatBadge}
                        onMoveItem={handleMoveItem}
                        onDeleteItem={handleDeleteItem}
                        onTransferItem={handleTransferItem}
                        onOpenItem={handleOpenItem}
                        onViewDetails={handleViewDetails}
                        activeView={activeView}
                        section={activeSection}
                        selectedIds={selectedIds}
                        onToggleSelect={handleToggleSelect}
                        onClearSelection={() => setSelectedIds(new Set())}
                        onBatchDelete={handleBatchDelete}
                        onBatchMove={handleBatchMove}
                        readingProgress={readingProgress}
                        continueItems={continueItems}
                        onBatchEdit={() => { setBulkItems(selectedItems); setBulkOpen(true); }}
                        onImport={handleImport}
                        filterLabel={filtered ? filterSummary(prefs.filters) : undefined}
                        onClearFilter={clearFilters}
                        seriesOf={seriesOf}
                        onDetectSeries={libraryAIAvailable ? () => setSeriesOpen(true) : undefined}
                        header={
                        <>
                        <ContentToolbar
                          viewMode={viewMode}
                          onViewModeChange={setViewMode}
                          viewLabel={viewLabel}
                          itemCount={processedItems.length}
                          sortField={prefs.sortField}
                          sortDir={prefs.sortDir}
                          onSortChange={onSortChange}
                          filters={prefs.filters}
                          facets={facets}
                          onFiltersChange={onFiltersChange}
                          onImport={handleImport}
                          onSuggestTags={libraryAIAvailable ? () => void tagRun.start({ filePaths: rawItems.map((i) => i.filePath) }) : undefined}
                          tagProgress={tagProgress}
                          onCancelTagging={tagRun.cancel}
                          tagError={tagRun.error ?? (tagRun.run?.state === "done" && tagRun.run.failed > 0 ? tagRun.run.error ?? null : null)}
                          onDetectSeries={libraryAIAvailable ? () => setSeriesOpen(true) : undefined}
                        />
                        <FilterChips filters={prefs.filters} onChange={onFiltersChange} shown={processedItems.length} total={rawItems.length} />
                        </>
                        }
                      />
                    </>
                  )}
                </div>
                <LibraryToasts toasts={toasts} onDismiss={dismissToast} />
                <Dock
                  activeModal={dockPanel}
                  onActiveModalChange={setDockPanel}
                  theme={theme}
                  onThemeChange={handleThemeChange}
                  hidden={selectedIds.size > 0}
                  sidebarVisible={!sidebarCollapsed}
                  onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
                />
              </main>
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
        <SearchOverlay
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          bookData={bookData}
          comicData={comicData}
          onOpenItem={handleOpenItem}
          actions={actions}
          bookActions={bookActions}
          lastRead={browseCtx.lastRead}
        />
        <QuickLook
          item={quickLookItem}
          open={quickLookOpen}
          ctx={browseCtx}
          chapterLabel={quickLookProgress ? `Chapter ${Math.min(quickLookProgress.chapter + 1, quickLookProgress.totalChapters)} of ${quickLookProgress.totalChapters}` : null}
          onClose={closeQuickLook}
          onStep={(dir: GridDirection) => {
            const next = quickLookId === null ? null : nav.step(dir, quickLookId);
            if (next !== null) setQuickLookId(next);
          }}
          onOpenItem={(item) => {
            closeQuickLook();
            handleOpenItem(item);
          }}
          onViewDetails={(item) => {
            setQuickLookOpen(false);
            handleViewDetails(item);
          }}
        />
        <BulkEditModal
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          items={bulkItems}
          section={activeSection}
          overview={overview}
          onApply={(req) => {
            void applyBulk(req, `Changed ${countBooks(req.ids.length)}`);
            setSelectedIds(new Set());
          }}
        />
        <SeriesReviewModal
          open={seriesOpen}
          onClose={() => setSeriesOpen(false)}
          items={rawItems}
          library={libraryItems}
          onApplied={(n) => { if (n > 0) setViewMode("series"); }}
        />
        {detailsItem && (
          <BookDetailsModal
            key={detailsItem.id}
            item={detailsItem}
            open={detailsOpen}
            onClose={() => setDetailsOpen(false)}
            onSave={handleSaveDetails}
            onMove={handleMoveItem}
          />
        )}
        <CollectionModals
          shelves={shelves}
          onSaved={(c, created) => { if (created && !shelves.editor?.addPaths) { setCollectionId(c.id); setActiveView("collection"); } }}
          onDeleted={(id) => { if (activeView === "collection" && collectionId === id) setActiveView("home"); }}
        />
      </div>
    </ShelvesProvider>
    </TooltipProvider>
  );
}
