"use client";

import * as React from "react";
import {
  Download, FilePlus, HelpChat, Library, NotebookPen, Pencil, Plus, Search, Settings, ChartColumn, Trash2, Network, Compass,
} from "@/components/icons";
import type { Icon } from "@/components/icons";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLibrary } from "@/components/shell/library-context";
import { BOOK_SHELVES, isLibraryView, navigate, useRoute, type NavView, type Route } from "@/lib/shell/nav";
import { useShelvesContext } from "@/lib/library/useShelves";
import { useUpdateAvailable } from "@/lib/library/update-check";
import { cn } from "@/lib/utils";

const MAX_KINDS = 8;

function Row({ route, label, icon: Glyph, count, active, small }: {
  route: Route; label: string; icon?: Icon; count?: number; active: boolean; small?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => navigate(route)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-ring flex w-full shrink-0 items-center gap-3 rounded-md px-3 text-left text-base transition-colors duration-150",
        small ? "h-8.25" : "h-9",
        active ? "bg-fill-secondary font-semibold text-label" : "font-medium text-label-secondary hover:text-label",
      )}
    >
      {Glyph && <Glyph className={cn("size-5 shrink-0", active && "text-brand")} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="shrink-0 tabular-nums">{count}</span>}
    </button>
  );
}

function Heading({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex h-9.5 items-end justify-between px-3 pb-1.5">
      <h2 className="text-base font-bold text-label">{children}</h2>
      {action}
    </div>
  );
}

export function Sidebar({ isDev }: { isDev: boolean }) {
  const { items, overview } = useLibrary();
  const shelves = useShelvesContext();
  const route = useRoute();
  const update = useUpdateAvailable();

  const counts = React.useMemo(() => {
    const out = new Map<string, number>();
    for (const i of items) out.set(i.view, (out.get(i.view) ?? 0) + 1);
    return out;
  }, [items]);
  const kinds = React.useMemo(() => {
    const out = new Map<string, number>();
    for (const i of items) for (const g of overview[i.filePath]?.genres ?? []) out.set(g, (out.get(g) ?? 0) + 1);
    return [...out].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_KINDS);
  }, [items, overview]);

  const main: { view: NavView; label: string; icon: Icon; on: boolean }[] = [
    { view: "home", label: "Library", icon: Library, on: isLibraryView(route.view) || route.view === "book" },
    { view: "text-search", label: "Search", icon: Search, on: route.view === "text-search" },
    { view: "buddy", label: "Buddy", icon: HelpChat, on: route.view === "buddy" },
    { view: "wiki", label: "Story wiki", icon: Network, on: route.view === "wiki" },
    { view: "notebook", label: "Notebook", icon: NotebookPen, on: route.view === "notebook" },
    { view: "stats", label: "Statistics", icon: ChartColumn, on: route.view === "stats" },
  ];
  const foot: { view: NavView; label: string; icon: Icon }[] = [
    { view: "organise", label: "Organise", icon: FilePlus },
    ...(isDev ? [{ view: "installer" as const, label: "Discover", icon: Compass }] : []),
    { view: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <aside className="flex w-57 shrink-0 flex-col bg-surface px-3 pt-2 pb-2">
      <nav aria-label="Main" className="shrink-0">
        {main.map((m) => <Row key={m.view} route={{ view: m.view }} label={m.label} icon={m.icon} active={m.on} />)}
      </nav>

      <ScrollArea className="mt-2 min-h-0 flex-1">
        <nav aria-label="Shelves" className="pb-3">
          <Heading>Shelves</Heading>
          <Row small route={{ view: "home" }} label="All books" count={items.length} active={route.view === "home"} />
          {BOOK_SHELVES.map((s) => (
            <Row key={s.id} small route={{ view: s.id }} label={s.label} count={counts.get(s.id) ?? 0} active={route.view === s.id} />
          ))}
          <Heading
            action={
              <button
                type="button"
                aria-label="New collection"
                title="New collection"
                onClick={() => shelves?.openEditor({})}
                className="focus-ring -mr-1.5 -mb-1 grid size-7 place-items-center rounded-sm text-label-secondary hover:bg-fill-secondary hover:text-label"
              >
                <Plus className="size-4" />
              </button>
            }
          >
            Collections
          </Heading>
          {shelves?.collections.map((c) => (
            <ContextMenu key={c.id}>
              <ContextMenuTrigger asChild>
                <div>
                  <Row small route={{ view: "collection", collectionId: c.id }} label={c.name} count={shelves.itemsOf(c.id).length} active={route.view === "collection" && route.collectionId === c.id} />
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onClick={() => shelves.openEditor({ collection: c })}>
                  <Pencil className="size-4" />
                  {c.kind === "smart" ? "Edit rules…" : "Rename…"}
                </ContextMenuItem>
                <ContextMenuItem variant="destructive" onClick={() => shelves.askDelete(c)}>
                  <Trash2 className="size-4" />
                  Delete collection…
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
          {kinds.length > 0 && (
            <>
              <Heading>Kinds</Heading>
              {kinds.map(([k, n]) => <Row key={k} small route={{ view: "kind", kind: k }} label={k} count={n} active={route.view === "kind" && route.kind === k} />)}
            </>
          )}
        </nav>
      </ScrollArea>

      <nav aria-label="App" className="shrink-0 border-t border-separator pt-2">
        {update && (
          <button
            type="button"
            onClick={() => navigate({ view: "changelog" })}
            className="focus-ring mb-1 flex h-9 w-full items-center gap-3 rounded-md px-3 text-left text-base font-semibold text-brand hover:bg-fill-secondary"
          >
            <Download className="size-5 shrink-0" />
            <span className="truncate">Update to {update}</span>
          </button>
        )}
        {foot.map((f) => <Row key={f.view} route={{ view: f.view }} label={f.label} icon={f.icon} active={route.view === f.view} />)}
      </nav>
    </aside>
  );
}
