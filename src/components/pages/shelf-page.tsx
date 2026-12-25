"use client";

/** All books, one shelf, a kind or a collection: browsing, picking, changing several at once. */

import * as React from "react";
import { BookGrid } from "@/components/content/book-grid";
import { BookGroups } from "@/components/content/book-groups";
import { BookDetailList, BookList } from "@/components/content/book-list";
import { BrowseTools, LibraryActions, TagRunNote, type ViewMode } from "@/components/content/content-toolbar";
import { EmptyNote } from "@/components/content/empty-note";
import { HomeIntro } from "@/components/content/home/home-intro";
import { AddBooksRow } from "@/components/content/organise/add-books-row";
import { SELECTION_BAR_HEIGHT, SelectionBar } from "@/components/content/selection-bar";
import { BulkEditModal } from "@/components/library/bulk-edit-modal";
import { FilterChips, filterSummary } from "@/components/library/browse-controls";
import { QuickLook } from "@/components/library/quick-look";
import { Welcome } from "@/components/library/welcome";
import { useLibrary } from "@/components/shell/library-context";
import { Page, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { hasRpc } from "@/lib/ai/rpc";
import { useGridNavigation } from "@/lib/library/useGridNavigation";
import { useLibraryTagRun } from "@/lib/library/useLibraryAI";
import { useSelection } from "@/lib/library/useSelection";
import { useShelfBrowse } from "@/lib/library/useShelfBrowse";
import { useShelvesContext } from "@/lib/library/useShelves";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import { placeLabel } from "@/lib/reading-progress";
import { BOOK_SHELVES, navigate, type NavView, type Route } from "@/lib/shell/nav";
import { useReaderSession } from "@/lib/shell/reader-session";
import { plural } from "@/lib/stats/format";
import { useTheme } from "@/lib/use-app-theme";
import { readState } from "@shared/library/browse";

const noopSubscribe = () => () => {};
const shelfLabel = (view: NavView) => BOOK_SHELVES.find((s) => s.id === view)?.label;

const EMPTY: Partial<Record<NavView, { title: string; text: string }>> = {
  reading: { title: "Nothing on the go", text: "Open a book and it waits for you here until you finish it." },
  "read-later": { title: "Nothing saved for later", text: "Right-click a book and choose Shelf, then Read later." },
  bookshelf: { title: "This shelf is empty", text: "New books land here. Opening one moves it to Reading." },
  finished: { title: "No finished books yet", text: "Books you read to the end are kept here, with the day you finished them." },
  dropped: { title: "Nothing set aside", text: "Move a book here when you decide not to finish it." },
  collection: { title: "Nothing in this collection yet", text: "Right-click a book and choose Collections. A collection with rules fills itself." },
  kind: { title: "No books of this kind", text: "Kinds come from the tags on your books." },
};

export interface ShelfPageProps {
  route: Route;
  data: LibraryData;
  viewMode: ViewMode;
  onViewModeChange: (m: ViewMode) => void;
}

export function ShelfPage({ route, data, viewMode, onViewModeChange }: ShelfPageProps) {
  const lib = useLibrary();
  const { items: all, overview, progress, ctx } = lib;
  const shelves = useShelvesContext();
  const theme = useTheme();
  const readerOpen = useReaderSession()?.shown ?? false;
  const libraryAI = React.useSyncExternalStore(noopSubscribe, hasRpc, () => false);
  const home = route.view === "home";

  const collection = route.view === "collection" ? shelves?.collections.find((c) => c.id === route.collectionId) : undefined;
  const itemsOf = shelves?.itemsOf;
  const list = React.useMemo(() => {
    if (route.view === "home") return { id: "all", items: all };
    if (route.view === "kind") return { id: `kind:${route.kind}`, items: all.filter((i) => overview[i.filePath]?.genres?.includes(route.kind ?? "")) };
    if (route.view === "collection") return { id: route.collectionId ?? 0, items: itemsOf?.(route.collectionId ?? 0) ?? [] };
    return undefined;
  }, [route, all, overview, itemsOf]);
  const title = collection?.name ?? (route.view === "kind" ? route.kind : shelfLabel(route.view)) ?? "All books";

  const { rawItems, items, facets, prefs, filtered, onSortChange, onFiltersChange, clearFilters } =
    useShelfBrowse({ section: "books", view: route.view, data, ctx, collection: list });
  const selection = useSelection(items);
  const picked = React.useMemo(() => items.filter((i) => selection.ids.has(i.id)), [items, selection.ids]);

  // The bar takes its height from the page: scroll by the same amount, so the covers stay under the pointer.
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const barShown = React.useRef(false);
  React.useLayoutEffect(() => {
    if (barShown.current === selection.active) return;
    barShown.current = selection.active;
    const viewport = scrollRef.current?.querySelector('[data-slot="scroll-area-viewport"]');
    if (viewport) viewport.scrollTop += selection.active ? SELECTION_BAR_HEIGHT : -SELECTION_BAR_HEIGHT;
  }, [selection.active]);

  const [bulk, setBulk] = React.useState<{ items: MockItem[]; open: boolean }>({ items: [], open: false });
  const [look, setLook] = React.useState<{ id: number | null; open: boolean }>({ id: null, open: false });
  const itemById = (id: number | null) => (id === null ? null : all.find((i) => i.id === id) ?? null);
  const nav = useGridNavigation({
    enabled: !readerOpen,
    selectedId: selection.ids.size === 1 ? [...selection.ids][0] : null,
    onOpen: (id) => {
      const item = itemById(id);
      if (item) lib.read(item);
    },
    onQuickLook: (id) => setLook({ id, open: true }),
  });
  const lookItem = itemById(look.id);
  const lookPlace = lookItem ? progress[lookItem.filePath] : undefined;
  const closeLook = () => {
    setLook((l) => ({ ...l, open: false }));
    // After the dialog handed focus back to where it was opened.
    setTimeout(nav.focusCurrent, 50);
  };

  const tagRun = useLibraryTagRun();
  const run = tagRun.run;
  const tagProgress = tagRun.running && run ? { done: run.done + run.failed, total: run.total } : null;
  const tagError = tagRun.error ?? (run?.state === "done" && run.failed > 0 ? run.error ?? null : null);
  const findSeries = libraryAI ? () => navigate({ view: "organise", tab: "collections" }) : undefined;

  const percentOf = React.useCallback((i: MockItem) => (readState(i, ctx) === "finished" ? 100 : ctx.progress(i)), [ctx]);

  if (home && all.length === 0) {
    return (
      <Page>
        <PageHeader title="Add your first book" note="Codex keeps your books in one place and remembers where you are in each of them." />
        <div className="max-w-215"><AddBooksRow /></div>
        <p className="mt-4 max-w-xl text-base text-label-secondary">
          Keep your books in a folder? <button type="button" onClick={() => navigate({ view: "organise" })} className="focus-ring rounded-sm font-semibold text-brand hover:underline">Watch it</button>, and new files come in by themselves.
        </p>
        <Welcome onImport={lib.importFiles} />
      </Page>
    );
  }

  const shared = { items, selection, percentOf, format: theme.showFormatBadge };
  const empty = filtered
    ? <EmptyNote title="No matches" action={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>}>Nothing here is {filterSummary(prefs.filters)}.</EmptyNote>
    : <EmptyNote title={EMPTY[route.view]?.title ?? "Nothing here yet"}>{EMPTY[route.view]?.text}</EmptyNote>;
  const tools = (
    <BrowseTools
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      sortField={prefs.sortField}
      sortDir={prefs.sortDir}
      onSortChange={onSortChange}
      filters={prefs.filters}
      facets={facets}
      onFiltersChange={onFiltersChange}
      onSelect={selection.start}
      onSuggestTags={libraryAI ? () => void tagRun.start({ filePaths: rawItems.map((i) => i.filePath) }) : undefined}
      tagProgress={tagProgress}
      onCancelTagging={tagRun.cancel}
      onDetectSeries={findSeries}
      collection={collection && { smart: collection.kind === "smart", onEdit: () => shelves?.openEditor({ collection }), onDelete: () => shelves?.askDelete(collection) }}
    />
  );

  return (
    <Page
      scrollRef={scrollRef}
      bar={selection.active && (
        <SelectionBar
          count={picked.length}
          filePaths={picked.map((i) => i.filePath)}
          onSelectAll={selection.selectAll}
          onMove={(view) => {
            void lib.applyBulk({ ids: picked.map((i) => i.id), view }, `Moved ${plural(picked.length, "book")} to ${shelfLabel(view) ?? view}`);
            selection.clear();
          }}
          onEdit={() => setBulk({ items: picked, open: true })}
          onRemove={() => lib.askRemove(picked, selection.clear)}
          onClear={selection.clear}
        />
      )}
    >
      <PageHeader title={title} note={plural(rawItems.length, "book")}>
        <LibraryActions viewMode={viewMode} onViewModeChange={onViewModeChange} onAdd={lib.importFiles} />
      </PageHeader>
      {home && <HomeIntro />}
      {rawItems.length > 0 && (
        <div className="mb-3 flex min-h-8.5 flex-wrap items-center justify-between gap-2">
          {home && <h2 className="text-title text-label">Everything</h2>}
          <div className={home ? "-mr-2" : "-ml-3.5"}>{tools}</div>
        </div>
      )}
      <TagRunNote progress={tagProgress} error={tagError} onCancel={tagRun.cancel} />
      <FilterChips filters={prefs.filters} onChange={onFiltersChange} shown={items.length} total={rawItems.length} />
      {items.length === 0 ? empty
        : viewMode === "list" ? <BookList {...shared} />
        : viewMode === "detail" ? <BookDetailList {...shared} />
        : viewMode === "group" ? <BookGroups key="author" by="author" {...shared} />
        : viewMode === "series" ? <BookGroups key="series" by="series" onDetectSeries={findSeries} {...shared} />
        : <BookGrid large={!home} {...shared} />}

      <QuickLook
        item={lookItem}
        open={look.open}
        ctx={ctx}
        chapterLabel={lookPlace ? placeLabel(lookPlace) : null}
        onClose={closeLook}
        onStep={(dir) => {
          const next = look.id === null ? null : nav.step(dir, look.id);
          if (next !== null) setLook({ id: next, open: true });
        }}
        onOpenItem={(item) => { closeLook(); lib.read(item); }}
        onViewDetails={(item) => { setLook((l) => ({ ...l, open: false })); lib.showBook(item); }}
      />
      <BulkEditModal
        open={bulk.open}
        onClose={() => setBulk((b) => ({ ...b, open: false }))}
        items={bulk.items}
        overview={overview}
        onApply={(req) => {
          void lib.applyBulk(req, `Changed ${plural(req.ids.length, "book")}`);
          selection.clear();
        }}
      />
    </Page>
  );
}
