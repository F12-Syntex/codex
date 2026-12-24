"use client";

/** All books, one shelf, a kind or a collection: browsing, selecting, editing several at once. */

import * as React from "react";
import { BulkEditModal } from "@/components/library/bulk-edit-modal";
import { FilterChips, filterSummary } from "@/components/library/browse-controls";
import { QuickLook } from "@/components/library/quick-look";
import { ContentGrid } from "@/components/content/content-grid";
import { ContentToolbar, type ViewMode } from "@/components/content/content-toolbar";
import { SeriesReviewModal } from "@/components/content/series-review-modal";
import { useLibrary } from "@/components/shell/library-context";
import { hasRpc } from "@/lib/ai/rpc";
import { useGridNavigation, type GridDirection } from "@/lib/library/useGridNavigation";
import { useLibraryTagRun } from "@/lib/library/useLibraryAI";
import { useShelfBrowse } from "@/lib/library/useShelfBrowse";
import { useShelvesContext } from "@/lib/library/useShelves";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import { placeLabel } from "@/lib/reading-progress";
import { shouldIgnoreShortcut } from "@/lib/shortcuts";
import { BOOK_SHELVES, type NavView, type Route } from "@/lib/shell/nav";
import { readerShown, useReaderSession } from "@/lib/shell/reader-session";
import { useTheme } from "@/lib/use-app-theme";
import { plural } from "@/lib/stats/format";

const noopSubscribe = () => () => {};
const shelfLabel = (view: NavView) => BOOK_SHELVES.find((s) => s.id === view)?.label;

export interface ShelfPageProps {
  route: Route;
  data: LibraryData;
  viewMode: ViewMode;
  onViewModeChange: (m: ViewMode) => void;
  /** Shown above the books (Home). */
  intro?: React.ReactNode;
}

export function ShelfPage({ route, data, viewMode, onViewModeChange }: ShelfPageProps) {
  const lib = useLibrary();
  const { items: all, overview, progress, ctx } = lib;
  const shelves = useShelvesContext();
  const theme = useTheme();
  const readerOpen = useReaderSession()?.shown ?? false;
  const tagRun = useLibraryTagRun();
  const libraryAI = React.useSyncExternalStore(noopSubscribe, hasRpc, () => false);

  const collection = route.view === "collection" ? shelves?.collections.find((c) => c.id === route.collectionId) : undefined;
  const itemsOf = shelves?.itemsOf;
  const list = React.useMemo(() => {
    if (route.view === "home") return { id: "all", items: all };
    if (route.view === "kind") return { id: `kind:${route.kind}`, items: all.filter((i) => overview[i.filePath]?.genres?.includes(route.kind ?? "")) };
    if (route.view === "collection") return { id: route.collectionId ?? 0, items: itemsOf?.(route.collectionId ?? 0) ?? [] };
    return undefined;
  }, [route, all, overview, itemsOf]);
  const title = collection?.name ?? (route.view === "kind" ? route.kind : shelfLabel(route.view)) ?? "All books";

  const { rawItems, items, facets, prefs, filtered, continueItems, onSortChange, onFiltersChange, clearFilters } =
    useShelfBrowse({ section: "books", view: route.view, data, ctx, collection: list });

  const [selectedIds, setSelectedIds] = React.useState<Set<number>>(new Set());
  const lastSelected = React.useRef<number | null>(null);
  const clear = React.useCallback(() => setSelectedIds(new Set()), []);
  const [bulkItems, setBulkItems] = React.useState<MockItem[]>([]);
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [seriesOpen, setSeriesOpen] = React.useState(false);
  const [quickLookId, setQuickLookId] = React.useState<number | null>(null);
  const [quickLookOpen, setQuickLookOpen] = React.useState(false);

  /** Ctrl-click toggles one book, Shift-click takes everything in between. */
  const toggleSelect = React.useCallback((id: number, shiftKey: boolean) => {
    const from = shiftKey && lastSelected.current !== null ? items.findIndex((i) => i.id === lastSelected.current) : -1;
    const to = items.findIndex((i) => i.id === id);
    if (from !== -1 && to !== -1) {
      const range = items.slice(Math.min(from, to), Math.max(from, to) + 1).map((i) => i.id);
      setSelectedIds((prev) => new Set([...prev, ...range]));
      return;
    }
    lastSelected.current = id;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, [items]);

  React.useEffect(() => {
    if (selectedIds.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || shouldIgnoreShortcut(e) || readerShown()) return;
      e.preventDefault();
      clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedIds.size, clear]);

  const itemById = (id: number | null) => (id === null ? null : all.find((i) => i.id === id) ?? null);
  const nav = useGridNavigation({
    enabled: !readerOpen,
    selectedId: selectedIds.size === 1 ? [...selectedIds][0] : null,
    onOpen: (id) => {
      const item = itemById(id);
      if (item) lib.read(item);
    },
    onQuickLook: (id) => {
      setQuickLookId(id);
      setQuickLookOpen(true);
    },
  });
  const quickLookItem = itemById(quickLookId);
  const closeQuickLook = () => {
    setQuickLookOpen(false);
    // After the dialog handed focus back to where it was opened.
    setTimeout(nav.focusCurrent, 50);
  };
  const place = quickLookItem ? progress[quickLookItem.filePath] : undefined;

  /** The selection in the order it is shown (volumes are numbered in that order). */
  const editSelected = () => {
    const shown = items.filter((i) => selectedIds.has(i.id));
    const ids = new Set(shown.map((i) => i.id));
    setBulkItems([...shown, ...continueItems.filter((i) => selectedIds.has(i.id) && !ids.has(i.id))]);
    setBulkOpen(true);
  };
  const detectSeries = libraryAI ? () => setSeriesOpen(true) : undefined;
  const run = tagRun.run;

  return (
    <>
      <ContentGrid
        items={items}
        viewMode={viewMode}
        coverStyle={theme.coverStyle}
        showFormatBadge={theme.showFormatBadge}
        onMoveItem={lib.move}
        onDeleteItem={lib.remove}
        onOpenItem={lib.read}
        onViewDetails={lib.showBook}
        activeView={route.view}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelect}
        onClearSelection={clear}
        onBatchDelete={(ids) => { ids.forEach(lib.remove); clear(); }}
        onBatchMove={(ids, view) => {
          void lib.applyBulk({ ids: [...ids], view }, `Moved ${plural(ids.size, "book")} to ${shelfLabel(view) ?? view}`);
          clear();
        }}
        readingProgress={progress}
        continueItems={continueItems}
        onBatchEdit={editSelected}
        onImport={lib.importFiles}
        filterLabel={filtered ? filterSummary(prefs.filters) : undefined}
        onClearFilter={clearFilters}
        seriesOf={(fp) => overview[fp]?.series}
        onDetectSeries={detectSeries}
        header={
          <>
            <ContentToolbar
              viewMode={viewMode}
              onViewModeChange={onViewModeChange}
              viewLabel={title}
              itemCount={items.length}
              sortField={prefs.sortField}
              sortDir={prefs.sortDir}
              onSortChange={onSortChange}
              filters={prefs.filters}
              facets={facets}
              onFiltersChange={onFiltersChange}
              onImport={lib.importFiles}
              onSuggestTags={libraryAI ? () => void tagRun.start({ filePaths: rawItems.map((i) => i.filePath) }) : undefined}
              tagProgress={tagRun.running && run ? { done: run.done + run.failed, total: run.total } : null}
              onCancelTagging={tagRun.cancel}
              tagError={tagRun.error ?? (run?.state === "done" && run.failed > 0 ? run.error ?? null : null)}
              onDetectSeries={detectSeries}
            />
            <FilterChips filters={prefs.filters} onChange={onFiltersChange} shown={items.length} total={rawItems.length} />
          </>
        }
      />
      <QuickLook
        item={quickLookItem}
        open={quickLookOpen}
        ctx={ctx}
        chapterLabel={place ? placeLabel(place) : null}
        onClose={closeQuickLook}
        onStep={(dir: GridDirection) => {
          const next = quickLookId === null ? null : nav.step(dir, quickLookId);
          if (next !== null) setQuickLookId(next);
        }}
        onOpenItem={(item) => { closeQuickLook(); lib.read(item); }}
        onViewDetails={(item) => { setQuickLookOpen(false); lib.showBook(item); }}
      />
      <BulkEditModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        items={bulkItems}
        section="books"
        overview={overview}
        onApply={(req) => { void lib.applyBulk(req, `Changed ${plural(req.ids.length, "book")}`); clear(); }}
      />
      <SeriesReviewModal
        open={seriesOpen}
        onClose={() => setSeriesOpen(false)}
        items={rawItems}
        library={all}
        onApplied={(n) => { if (n > 0) onViewModeChange("series"); }}
      />
    </>
  );
}
