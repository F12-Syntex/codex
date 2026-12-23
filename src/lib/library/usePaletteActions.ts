"use client";

/**
 * Everything the Ctrl+K palette can do besides opening a book. To add a command, append an entry:
 * `run` receives the typed text, and `anyQuery: true` lists it for whatever is typed.
 */

import * as React from "react";
import {
  ArrowRightLeft, BookOpen, ChartColumn, Dices, Download, Folder, FolderOpen, FolderSearch, House, Info, Keyboard, LayoutGrid, Library, List, Moon, PanelLeft, Plus, Quote,
  Settings, Sun, SunDim, TextSearch,
} from "lucide-react";
import { sectionNavItems, type NavView, type Section } from "@/components/sidebar/app-sidebar";
import type { ViewMode } from "@/components/content/content-toolbar";
import type { LibraryToast } from "@/components/library/toasts";
import { ACCENT_OPTIONS } from "@/lib/accent";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import { SHORTCUT_REGISTRY } from "@/lib/shortcuts";
import { APPEARANCE_OPTIONS, type ThemeConfig } from "@/lib/theme";
import { readState, type BrowseContext } from "@shared/library/browse";
import type { Collection } from "@shared/library/collections";
import { defaultView } from "@shared/library/shelves";
import type { PaletteAction } from "./palette-actions";
import { checkForUpdates } from "./update-check";

interface PaletteDeps {
  section: Section;
  view: NavView;
  isShelf: boolean;
  viewMode: ViewMode;
  theme: ThemeConfig;
  bookData: LibraryData;
  comicData: LibraryData;
  ctx: BrowseContext;
  collections: readonly Collection[];
  /** The open collection, or null. */
  collectionId: number | null;
  openCollection: (id: number) => void;
  /** "Search inside books", with a query to run right away. */
  openTextSearch: (query?: string) => void;
  goTo: (section: Section, view: NavView) => void;
  setViewMode: (m: ViewMode) => void;
  setTheme: (patch: Partial<ThemeConfig>) => void;
  toggleSidebar: () => void;
  openShortcuts: () => void;
  importHere: () => void;
  refreshLibrary: () => void;
  openItem: (item: MockItem) => void;
  viewDetails: (item: MockItem) => void;
  moveItem: (item: MockItem, to: { section?: Section; view?: NavView }, label: string) => void;
  toast: (t: LibraryToast) => void;
}

const pickRandom = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const keysOf = (id: string) => SHORTCUT_REGISTRY.find((s) => s.id === id)?.keys;
const SECTION_LABEL: Record<Section, string> = { books: "Books", comic: "Comics" };
const APPEARANCE_ICON = { dark: Moon, dim: SunDim, light: Sun } as const;

export function usePaletteActions(deps: PaletteDeps): { actions: PaletteAction[]; bookActions: (item: MockItem) => PaletteAction[] } {
  const ref = React.useRef(deps);
  React.useLayoutEffect(() => {
    ref.current = deps;
  });
  const { section, view, viewMode, theme, collections, collectionId } = deps;

  const actions = React.useMemo<PaletteAction[]>(() => {
    const d = () => ref.current;

    const importFiles = async () => {
      if (d().isShelf) return d().importHere();
      // From Settings or What's New: import to the section's main shelf and show it.
      const target = defaultView(d().section) as NavView;
      const items = await window.electronAPI?.importFiles?.(d().section, target);
      if (!items?.length) return;
      d().refreshLibrary();
      d().goTo(d().section, target);
    };

    const scan = async () => {
      const folder = await window.electronAPI?.getSetting?.("libraryPath");
      if (!folder) {
        d().goTo(d().section, "settings");
        d().toast({ id: "scan", message: "Choose a library folder first, then scan it" });
        return;
      }
      d().toast({ id: "scan", message: "Scanning your library folder…" });
      try {
        const found = await window.electronAPI.scanFolder(folder, d().section, defaultView(d().section));
        if (found?.length) d().refreshLibrary();
        const n = found?.length ?? 0;
        d().toast({ id: "scan", message: n ? `Added ${n} new ${n === 1 ? "file" : "files"}` : "No new files found" });
      } catch {
        d().toast({ id: "scan", message: "Couldn’t scan the library folder", tone: "danger" });
      }
    };

    const random = () => {
      const data = d().section === "books" ? d().bookData : d().comicData;
      const unread = Object.values(data).flatMap((l) => l ?? []).filter((i) => readState(i, d().ctx) === "unread");
      if (unread.length === 0) return d().toast({ id: "random", message: "Nothing unread here" });
      d().openItem(pickRandom(unread));
    };

    const noun = section === "books" ? "book" : "comic";
    return [
      { id: "import", title: "Import files…", group: "Actions", icon: Plus, keywords: "add open epub pdf cbz", shortcut: keysOf("import"), suggested: true, run: () => void importFiles() },
      { id: "scan", title: "Scan library folder", group: "Actions", icon: FolderSearch, keywords: "refresh rescan import find new", run: () => void scan() },
      {
        id: "text-search", title: (q) => (q.trim() ? `Search inside books for “${q.trim()}”` : "Search inside books"), group: "Actions", icon: TextSearch,
        shortcut: keysOf("text-search"), suggested: true, anyQuery: true, run: (q) => d().openTextSearch(q.trim() || undefined),
      },
      { id: "random", title: `Open a random unread ${noun}`, group: "Actions", icon: Dices, keywords: "surprise shuffle pick", suggested: true, run: random },
      { id: "quotes", title: "All quotes", group: "Actions", icon: Quote, keywords: "highlights saved", suggested: true, run: () => void window.electronAPI?.openQuotes?.({}) },
      { id: "shortcuts", title: "Keyboard shortcuts", group: "Actions", icon: Keyboard, keywords: "keys help", suggested: true, run: () => d().openShortcuts() },
      { id: "updates", title: "Check for updates", group: "Actions", icon: Download, keywords: "version upgrade", run: () => void checkForUpdates((message, failed) => d().toast({ id: "updates", message, tone: failed ? "danger" : "default" })) },

      { id: "go:home", title: "Home", group: "Go to", icon: House, keywords: "start continue recent", active: view === "home", run: () => d().goTo(d().section, "home") },
      ...collections.map((c): PaletteAction => ({
        id: `go:collection:${c.id}`, title: `Collection: ${c.name}`, group: "Go to", icon: Folder, keywords: "go open show list",
        active: view === "collection" && c.id === collectionId, run: () => d().openCollection(c.id),
      })),
      ...(["books", "comic"] as const).flatMap((s) => sectionNavItems[s].map((n): PaletteAction => ({
        id: `go:${s}:${n.id}`,
        title: `${SECTION_LABEL[s]}: ${n.label}`,
        group: "Go to",
        icon: n.icon,
        keywords: "go open shelf show switch",
        shortcut: n.id === defaultView(s) ? keysOf(s === "books" ? "switch-books" : "switch-comic") : undefined,
        active: s === section && n.id === view,
        run: () => d().goTo(s, n.id),
      }))),
      { id: "go:settings", title: "Settings", group: "Go to", icon: Settings, keywords: "preferences options open", active: view === "settings", suggested: true, run: () => d().goTo(d().section, "settings") },
      { id: "go:stats", title: "Reading stats", group: "Go to", icon: ChartColumn, keywords: "time streak goal year review minutes", active: view === "stats", run: () => d().goTo(d().section, "stats") },
      { id: "go:changelog", title: "What’s New", group: "Go to", icon: Info, keywords: "changelog release notes", active: view === "changelog", run: () => d().goTo(d().section, "changelog") },

      { id: "view:grid", title: "Grid view", group: "Appearance", icon: LayoutGrid, keywords: "covers layout", shortcut: keysOf("grid-view"), active: viewMode === "grid", run: () => d().setViewMode("grid") },
      { id: "view:list", title: "List view", group: "Appearance", icon: List, keywords: "rows table layout", shortcut: keysOf("list-view"), active: viewMode === "list", run: () => d().setViewMode("list") },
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
  }, [section, view, viewMode, theme.appearance, theme.accent, collections, collectionId]);

  const bookActions = React.useCallback((item: MockItem): PaletteAction[] => {
    const d = () => ref.current;
    const home: Section = Object.values(d().comicData).some((l) => l?.some((i) => i.id === item.id)) ? "comic" : "books";
    const other: Section = home === "books" ? "comic" : "books";
    return [
      { id: "open", title: readState(item, d().ctx) === "started" ? "Resume reading" : "Open", group: "Actions", icon: BookOpen, run: () => d().openItem(item) },
      { id: "details", title: "Details", group: "Actions", icon: Info, keywords: "edit rename cover tags", run: () => d().viewDetails(item) },
      { id: "folder", title: "Show in folder", group: "Actions", icon: FolderOpen, keywords: "file reveal explorer finder", run: () => void window.electronAPI?.showItemInFolder(item.filePath) },
      ...sectionNavItems[home].filter((n) => n.id !== item.view).map((n): PaletteAction => ({
        id: `move:${n.id}`, title: `Move to ${n.label}`, group: "Actions", icon: n.icon, keywords: "shelf", run: () => d().moveItem(item, { view: n.id }, n.label),
      })),
      { id: `move:${other}`, title: `Move to ${SECTION_LABEL[other]}`, group: "Actions", icon: ArrowRightLeft, keywords: "section transfer", run: () => d().moveItem(item, { section: other }, SECTION_LABEL[other]) },
    ];
  }, []);

  return { actions, bookActions };
}
