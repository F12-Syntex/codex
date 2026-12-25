"use client";

/** The one window: title strip, sidebar, page, side panel and player bar, with the open book over them. */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DropOverlay, useImport } from "@/components/content/import-drop";
import { CollectionModals } from "@/components/content/collection-modals";
import { AIFindDialog } from "@/components/content/ai-find-dialog";
import { EditDetailsDialog, type DetailFields } from "@/components/content/edit-details-dialog";
import { RemoveBooksDialog } from "@/components/content/remove-books-dialog";
import type { ViewMode } from "@/components/content/content-toolbar";
import { LibraryToasts, useToasts } from "@/components/library/toasts";
import { SearchOverlay } from "@/components/search-overlay";
import { LibraryProvider, type LibraryModel } from "@/components/shell/library-context";
import { Pages } from "@/components/shell/pages";
import { PlayerBar } from "@/components/shell/player-bar";
import { ReaderHost } from "@/components/shell/reader-host";
import { ShortcutsModal } from "@/components/shell/shortcuts-modal";
import { Sidebar } from "@/components/shell/sidebar";
import { WindowBar } from "@/components/shell/window-bar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { hasRpc, rpc } from "@/lib/ai/rpc";
import { emitLibraryChanged } from "@/lib/library/bridge";
import { useLibraryOverview } from "@/lib/library/useLibraryAI";
import { useLibraryShelves } from "@/lib/library/useLibraryShelves";
import { usePaletteActions } from "@/lib/library/usePaletteActions";
import { useReadingProgress } from "@/lib/library/useReadingProgress";
import { useBrowseContext } from "@/lib/library/useShelfBrowse";
import { ShelvesProvider, useShelves } from "@/lib/library/useShelves";
import { groupByView, type LibraryData, type MockItem } from "@/lib/mock-data";
import { BOOK_SHELVES, currentRoute, goBack, navigate, useRoute, type NavView } from "@/lib/shell/nav";
import { closeBook, currentSession, openBook, readerShown, useReaderSession } from "@/lib/shell/reader-session";
import { toggleShellFlag, useShellFlag } from "@/lib/shell/ui-state";
import { SHORTCUT_REGISTRY, matchesShortcut, modalOpen, parseKeys, shouldIgnoreShortcut } from "@/lib/shortcuts";
import { setTheme, startTheme, useTheme } from "@/lib/use-app-theme";
import type { ImportResult } from "@shared/library/files";
import type { BulkEditRequest, LibraryEvent } from "@shared/library/types";

const noopSubscribe = () => () => {};
const shelfLabel = (view: string) => BOOK_SHELVES.find((s) => s.id === view)?.label ?? "Bookshelf";

export default function Home() {
  useLayoutEffect(startTheme, []);
  const theme = useTheme();
  const route = useRoute();
  const session = useReaderSession();
  const sidebarOpen = useShellFlag("sidebar");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Kept here so they survive a visit to another page.
  const [textQuery, setTextQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const { overview } = useLibraryOverview();
  const { bookData, setBookData, patchItems } = useLibraryShelves();
  const { toasts, show: toast, dismiss: dismissToast } = useToasts();
  // Static for the window's lifetime; `false` on the server render.
  const isDev = useSyncExternalStore(noopSubscribe, () => window.electronAPI?.isDev ?? false, () => false);

  // A book Codex re-shelved because it was opened or finished.
  const progress = useReadingProgress(useCallback((e: Extract<LibraryEvent, { type: "shelved" }>) => {
    patchItems([e.move]);
    toast({
      id: `shelved:${e.move.filePath}`,
      message: `“${e.title}” moved to ${e.reason === "opened" ? "Reading" : "Finished"}`,
      action: {
        label: "Undo",
        run: () => void rpc("library:reading:undo", e.undoId).then((move) => move && patchItems([move])).catch(() => {}),
      },
    });
  }, [patchItems, toast]));
  const shelves = useShelves({ bookData, overview, progress });
  const ctx = useBrowseContext(progress, overview);

  const refresh = useCallback(() => {
    void window.electronAPI?.getItems?.("books").then((books) => setBookData(groupByView(books)));
  }, [setBookData]);
  useEffect(() => {
    refresh();
    return window.electronAPI?.onLibraryChanged?.(refresh);
  }, [refresh]);

  const items = useMemo(() => Object.values(bookData).flatMap((l) => l ?? []), [bookData]);
  const byPath = useMemo(() => new Map(items.map((i) => [i.filePath, i])), [items]);
  const { lastRead } = ctx;
  const current = useMemo(() => {
    const open = session && byPath.get(session.book.filePath);
    if (open) return open;
    let best: MockItem | null = null;
    for (const i of items) if ((lastRead(i) ?? 0) > (best ? lastRead(best) ?? 0 : 0)) best = i;
    return best;
  }, [session, byPath, items, lastRead]);

  // ── Changes to books ──
  const move = useCallback((id: number, view: NavView) => {
    void window.electronAPI?.moveItem(id, view);
    patchItems([{ id, view }]);
  }, [patchItems]);
  const remove = useCallback((id: number) => {
    void window.electronAPI?.deleteItem(id);
    const open = currentSession();
    if (open?.book.id === id) closeBook();
    setBookData((prev) => Object.fromEntries(Object.entries(prev).map(([view, list]) => [view, list?.filter((i) => i.id !== id)])) as LibraryData);
  }, [setBookData]);
  // Kept while the question closes, so its exit still names the books.
  const [removing, setRemoving] = useState<{ items: MockItem[]; open: boolean; done?: () => void }>({ items: [], open: false });
  const askRemove = useCallback((list: MockItem[], done?: () => void) => {
    if (list.length > 0) setRemoving({ items: list, open: true, done });
  }, []);
  /** Change several books at once, with Undo. */
  const applyBulk = useCallback(async (req: BulkEditRequest, message: string) => {
    if (req.ids.length === 0) return;
    try {
      const { undoId, items: changed } = await rpc("library:bulk:apply", req);
      patchItems(changed);
      emitLibraryChanged();
      toast({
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
      toast({ id: "bulk", message: "Couldn’t save the change. Nothing was edited.", tone: "danger" });
    }
  }, [patchItems, toast]);

  /** The Finished shelf is what "read" means everywhere. Taken off it, a started book goes back to Reading. */
  const markFinished = useCallback((item: MockItem, finished: boolean) => {
    const view = finished ? "finished" : progress[item.filePath] ? "reading" : "bookshelf";
    void applyBulk({ ids: [item.id], view }, finished ? `“${item.title}” marked as finished` : `“${item.title}” moved to ${shelfLabel(view)}`);
  }, [applyBulk, progress]);

  // The form keeps its book while it closes, so its exit shows.
  const [editing, setEditing] = useState<{ item: MockItem; open: boolean } | null>(null);
  const [finding, setFinding] = useState<{ item: MockItem; open: boolean } | null>(null);
  const saveDetails = useCallback((id: number, fields: DetailFields) => {
    void window.electronAPI?.updateItemMeta(id, fields);
    patchItems([{ id, ...fields }]);
  }, [patchItems]);

  // ── Reading ──
  const read = useCallback<LibraryModel["read"]>((item, opts) => {
    const { id, title, author, filePath, cover, format } = item;
    openBook({ id, title, author, filePath, cover, format }, opts);
  }, []);
  const showBook = useCallback((item: MockItem) => navigate({ view: "book", book: item.filePath }), []);
  useEffect(() => {
    // The book that was open when Codex closed.
    void window.electronAPI?.readerRestored?.().then((b) => { if (b && !currentSession()) openBook(b); }).catch(() => {});
    return window.electronAPI?.onReaderShow?.((b, reveal) => openBook(b, { reveal }));
  }, []);

  // ── Import: files land on the shelf in view, or join the open collection ──
  const shelf = BOOK_SHELVES.some((s) => s.id === route.view) ? route.view : "bookshelf";
  const importer = useImport({ section: "books", view: shelf }, toast);
  const { choose, add } = importer;
  const list = route.view === "collection" ? shelves.collections.find((c) => c.id === route.collectionId && c.kind === "manual") : undefined;
  const { setMembers } = shelves;
  const join = useCallback((r: ImportResult | null) => {
    if (list && r?.paths.length) void setMembers(list.id, r.paths, true).catch((e) => console.error("[collections] import", e));
  }, [list, setMembers]);
  const importPaths = useCallback((paths: string[]) => void add(paths).then(join), [add, join]);
  const importFiles = useCallback(() => {
    if (hasRpc()) void choose().then(join);
  }, [choose, join]);

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const editDetails = useCallback((item: MockItem) => setEditing({ item, open: true }), []);
  const aiFind = useCallback((item: MockItem) => setFinding({ item, open: true }), []);
  const library = useMemo<LibraryModel>(() => ({
    items, byPath, overview, progress, ctx, current, read, showBook, editDetails, aiFind, move, markFinished, askRemove, applyBulk, importFiles, importPaths, refresh, toast, openPalette, openShortcuts,
  }), [items, byPath, overview, progress, ctx, current, read, showBook, editDetails, aiFind, move, markFinished, askRemove, applyBulk, importFiles, importPaths, refresh, toast, openPalette, openShortcuts]);

  const openTextSearch = useCallback((query?: string) => {
    if (query !== undefined) setTextQuery(query);
    navigate({ view: "text-search" });
  }, []);

  // ── Keys ──
  const latest = useRef({ importFiles, openTextSearch });
  useLayoutEffect(() => { latest.current = { importFiles, openTextSearch }; });
  useEffect(() => {
    const parsed = SHORTCUT_REGISTRY.filter((s) => !s.grid && s.scope !== "reader").map((s) => ({ id: s.id, keys: parseKeys(s.keys) }));
    const run: Record<string, () => void> = {
      search: () => setPaletteOpen(true),
      "text-search": () => latest.current.openTextSearch(),
      import: () => latest.current.importFiles(),
      "toggle-sidebar": () => toggleShellFlag("sidebar"),
      "switch-books": () => navigate({ view: "home" }),
      "grid-view": () => setViewMode("grid"),
      "list-view": () => setViewMode("list"),
    };
    const onKey = (e: KeyboardEvent) => {
      // Not behind a dialog or over an open book: those own the keyboard. In a text field only the
      // Ctrl shortcuts work: search and Buddy put the caret in theirs when they open.
      if (readerShown() || (shouldIgnoreShortcut(e) && (!e.ctrlKey || modalOpen()))) return;
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      const hit = parsed.find((s) => run[s.id] && matchesShortcut(e, s.keys));
      if (!hit) return;
      e.preventDefault();
      run[hit.id]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { actions, bookActions } = usePaletteActions({
    route, viewMode, theme, items, ctx,
    collections: shelves.collections,
    openTextSearch,
    setViewMode,
    setTheme,
    toggleSidebar: () => toggleShellFlag("sidebar"),
    openShortcuts,
    importHere: importFiles,
    openItem: read,
    viewDetails: showBook,
    editDetails,
    aiFind,
    markFinished,
    moveItem: (item, view, label) => void applyBulk({ ids: [item.id], view }, `“${item.title}” moved to ${label}`),
    toast,
  });

  const bookShown = session?.shown ?? false;
  return (
    <TooltipProvider>
      <ShelvesProvider value={shelves}>
        <LibraryProvider value={library}>
          <div className="flex h-full flex-col overflow-hidden bg-canvas">
            <WindowBar />
            <div className="relative min-h-0 flex-1">
              <div inert={bookShown} className="flex h-full">
                {sidebarOpen && <Sidebar isDev={isDev} />}
                <Pages route={route} data={bookData} viewMode={viewMode} onViewModeChange={setViewMode} textQuery={textQuery} onTextQueryChange={setTextQuery} />
              </div>
              {session && <ReaderHost session={session} />}
              <LibraryToasts toasts={toasts} onDismiss={dismissToast} />
            </div>
            <PlayerBar />
          </div>
          <DropOverlay onDrop={importPaths} target={list?.name ?? shelfLabel(shelf)} />
          <SearchOverlay open={paletteOpen} onClose={() => setPaletteOpen(false)} books={items} onOpenItem={read} actions={actions} bookActions={bookActions} lastRead={ctx.lastRead} />
          <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
          {editing && (
            <EditDetailsDialog key={editing.item.id} item={editing.item} open={editing.open} onClose={() => setEditing((e) => e && { ...e, open: false })} onSave={saveDetails} />
          )}
          {finding && (
            <AIFindDialog key={`find:${finding.item.id}`} item={finding.item} open={finding.open} onClose={() => setFinding((f) => f && { ...f, open: false })} onSave={saveDetails} />
          )}
          {removing.items.length > 0 && (
            <RemoveBooksDialog
              items={removing.items}
              open={removing.open}
              onClose={() => setRemoving((r) => ({ ...r, open: false }))}
              onConfirm={() => {
                removing.items.forEach((i) => remove(i.id));
                removing.done?.();
              }}
            />
          )}
          <CollectionModals
            shelves={shelves}
            onSaved={(c, created) => { if (created && !shelves.editor?.addPaths) navigate({ view: "collection", collectionId: c.id }); }}
            onDeleted={(id) => {
              const r = currentRoute();
              if (r.view === "collection" && r.collectionId === id) navigate({ view: "home" }, { replace: true });
            }}
          />
        </LibraryProvider>
      </ShelvesProvider>
    </TooltipProvider>
  );
}
