"use client";

/**
 * Everything the Ctrl+K palette can do besides opening a book. To add a command, append an entry:
 * `run` receives the typed text, and `anyQuery: true` lists it for whatever is typed.
 */

import * as React from "react";
import {
  BookOpen, ChartColumn, CheckCircle, Dices, Download, FilePlus, Folder, FolderOpen, FolderSearch, HelpChat, House, Info, Keyboard, LayoutGrid, Library, List, Moon, Network, PanelLeft,
  Pencil, Sparkles, Plus, Quote, Settings, Sun, TextSearch,
} from "@/components/icons";
import { BOOK_SHELVES, navigate, type NavView, type Route } from "@/lib/shell/nav";
import type { ViewMode } from "@/components/content/content-toolbar";
import type { LibraryToast } from "@/components/library/toasts";
import { ACCENT_OPTIONS } from "@/lib/accent";
import type { MockItem } from "@/lib/mock-data";
import { SHORTCUT_REGISTRY } from "@/lib/shortcuts";
import { APPEARANCE_OPTIONS, type ThemeConfig } from "@/lib/theme";
import { readState, type BrowseContext } from "@shared/library/browse";
import type { Collection } from "@shared/library/collections";
import { describeImport, libraryFiles } from "./files";
import type { PaletteAction } from "./palette-actions";
import { checkForUpdates } from "./update-check";

interface PaletteDeps {
  route: Route;
  viewMode: ViewMode;
  theme: ThemeConfig;
  items: readonly MockItem[];
  ctx: BrowseContext;
  collections: readonly Collection[];
  /** "Search inside books", with a query to run right away. */
  openTextSearch: (query?: string) => void;
  setViewMode: (m: ViewMode) => void;
  setTheme: (patch: Partial<ThemeConfig>) => void;
  toggleSidebar: () => void;
  openShortcuts: () => void;
  importHere: () => void;
  openItem: (item: MockItem) => void;
  viewDetails: (item: MockItem) => void;
  editDetails: (item: MockItem) => void;
  aiFind: (item: MockItem) => void;
  markFinished: (item: MockItem, finished: boolean) => void;
  moveItem: (item: MockItem, view: NavView, label: string) => void;
  toast: (t: LibraryToast) => void;
}

const pickRandom = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const keysOf = (id: string) => SHORTCUT_REGISTRY.find((s) => s.id === id)?.keys;
const APPEARANCE_ICON = { dark: Moon, light: Sun } as const;

export function usePaletteActions(deps: PaletteDeps): { actions: PaletteAction[]; bookActions: (item: MockItem) => PaletteAction[] } {
  const ref = React.useRef(deps);
  React.useLayoutEffect(() => {
    ref.current = deps;
  });
  const { route, viewMode, theme, collections } = deps;
  const view = route.view;

  const actions = React.useMemo<PaletteAction[]>(() => {
    const d = () => ref.current;

    const scan = async () => {
      try {
        const { folders } = await libraryFiles.watch.get();
        if (folders.length === 0) {
          navigate({ view: "organise" });
          d().toast({ id: "scan", message: "Choose a folder to watch first, then look for new files" });
          return;
        }
        d().toast({ id: "scan", message: "Looking through your watched folders…" });
        d().toast({ id: "scan", message: describeImport(await libraryFiles.watch.scan()).text });
      } catch {
        d().toast({ id: "scan", message: "Couldn’t look through your watched folders", tone: "danger" });
      }
    };

    const random = () => {
      const unread = d().items.filter((i) => readState(i, d().ctx) === "unread");
      if (unread.length === 0) return d().toast({ id: "random", message: "Nothing unread here" });
      d().openItem(pickRandom(unread));
    };

    return [
      { id: "import", title: "Import files…", group: "Actions", icon: Plus, keywords: "add open epub pdf mobi kindle txt", shortcut: keysOf("import"), suggested: true, run: () => d().importHere() },
      { id: "scan", title: "Look for new files", group: "Actions", icon: FolderSearch, keywords: "scan library folder watched refresh rescan import find", run: () => void scan() },
      {
        id: "text-search", title: (q) => (q.trim() ? `Search inside books for “${q.trim()}”` : "Search inside books"), group: "Actions", icon: TextSearch,
        shortcut: keysOf("text-search"), suggested: true, anyQuery: true, run: (q) => d().openTextSearch(q.trim() || undefined),
      },
      { id: "random", title: "Open a random unread book", group: "Actions", icon: Dices, keywords: "surprise shuffle pick", suggested: true, run: random },
      { id: "quotes", title: "Notebook", group: "Actions", icon: Quote, keywords: "highlights quotes words saved", suggested: true, run: () => navigate({ view: "notebook" }) },
      { id: "shortcuts", title: "Keyboard shortcuts", group: "Actions", icon: Keyboard, keywords: "keys help", suggested: true, run: () => d().openShortcuts() },
      { id: "updates", title: "Check for updates", group: "Actions", icon: Download, keywords: "version upgrade", run: () => void checkForUpdates((message, failed) => d().toast({ id: "updates", message, tone: failed ? "danger" : "default" })) },

      { id: "go:home", title: "All books", group: "Go to", icon: House, keywords: "start home library continue recent", shortcut: keysOf("switch-books"), active: view === "home", run: () => navigate({ view: "home" }) },
      ...collections.map((c): PaletteAction => ({
        id: `go:collection:${c.id}`, title: `Collection: ${c.name}`, group: "Go to", icon: Folder, keywords: "go open show list",
        active: view === "collection" && c.id === route.collectionId, run: () => navigate({ view: "collection", collectionId: c.id }),
      })),
      ...BOOK_SHELVES.map((n): PaletteAction => ({
        id: `go:${n.id}`, title: n.label, group: "Go to", icon: n.icon, keywords: "go open shelf show switch", active: n.id === view, run: () => navigate({ view: n.id }),
      })),
      { id: "go:buddy", title: "Buddy", group: "Go to", icon: HelpChat, keywords: "ask ai assistant chat recap", active: view === "buddy", suggested: true, run: () => navigate({ view: "buddy" }) },
      { id: "go:wiki", title: "Story wiki", group: "Go to", icon: Network, keywords: "characters places people relationships", active: view === "wiki", run: () => navigate({ view: "wiki" }) },
      { id: "go:organise", title: "Organise", group: "Go to", icon: FilePlus, keywords: "import copies duplicates backup restore folders ratings", active: view === "organise", run: () => navigate({ view: "organise" }) },
      { id: "go:settings", title: "Settings", group: "Go to", icon: Settings, keywords: "preferences options open", active: view === "settings", suggested: true, run: () => navigate({ view: "settings" }) },
      { id: "go:stats", title: "Statistics", group: "Go to", icon: ChartColumn, keywords: "time streak goal year review minutes", active: view === "stats", run: () => navigate({ view: "stats" }) },
      { id: "go:changelog", title: "What’s new", group: "Go to", icon: Info, keywords: "changelog release notes", active: view === "changelog", run: () => navigate({ view: "changelog" }) },

      { id: "view:grid", title: "Covers", group: "Appearance", icon: LayoutGrid, keywords: "covers layout", shortcut: keysOf("grid-view"), active: viewMode === "grid", run: () => d().setViewMode("grid") },
      { id: "view:list", title: "List", group: "Appearance", icon: List, keywords: "rows table layout", shortcut: keysOf("list-view"), active: viewMode === "list", run: () => d().setViewMode("list") },
      { id: "sidebar", title: "Show or hide the sidebar", group: "Appearance", icon: PanelLeft, keywords: "toggle", shortcut: keysOf("toggle-sidebar"), run: () => d().toggleSidebar() },
      ...APPEARANCE_OPTIONS.map((o): PaletteAction => ({
        id: `appearance:${o.id}`, title: `${o.label} appearance`, group: "Appearance", icon: APPEARANCE_ICON[o.id],
        keywords: `theme mode ${o.id === "light" ? "day white" : "night black"}`, active: theme.appearance === o.id, run: () => d().setTheme({ appearance: o.id }),
      })),
      ...ACCENT_OPTIONS.map((o): PaletteAction => ({
        id: `accent:${o.id}`, title: `${o.label} accent`, group: "Appearance", icon: Library, swatch: o.swatch,
        keywords: "theme colour color", active: theme.accent === o.id, run: () => d().setTheme({ accent: o.id }),
      })),
    ];
  }, [route, view, viewMode, theme.appearance, theme.accent, collections]);

  const bookActions = React.useCallback((item: MockItem): PaletteAction[] => {
    const d = () => ref.current;
    return [
      { id: "open", title: readState(item, d().ctx) === "started" ? "Resume reading" : "Open", group: "Actions", icon: BookOpen, run: () => d().openItem(item) },
      { id: "details", title: "Go to the book’s page", group: "Actions", icon: Info, keywords: "details chapters rating", run: () => d().viewDetails(item) },
      { id: "edit", title: "Edit details…", group: "Actions", icon: Pencil, keywords: "rename cover author tags description", run: () => d().editDetails(item) },
      { id: "ai-find", title: "AI find…", group: "Actions", icon: Sparkles, keywords: "search web details tags rating series cover description metadata", run: () => d().aiFind(item) },
      { id: "folder", title: "Show in folder", group: "Actions", icon: FolderOpen, keywords: "file reveal explorer finder", run: () => void window.electronAPI?.showItemInFolder(item.filePath) },
      ...(item.view === "finished" ? [] : [{
        id: "mark-finished", title: "Mark as finished", group: "Actions", icon: CheckCircle, keywords: "read done complete completed shelf move", run: () => d().markFinished(item, true),
      } satisfies PaletteAction]),
      ...BOOK_SHELVES.filter((n) => n.id !== item.view && n.id !== "finished").map((n): PaletteAction => ({
        id: `move:${n.id}`, title: `Move to ${n.label}`, group: "Actions", icon: n.icon, keywords: "shelf", run: () => d().moveItem(item, n.id, n.label),
      })),
    ];
  }, []);

  return { actions, bookActions };
}
