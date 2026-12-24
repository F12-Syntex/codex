"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import {
  LayoutGrid,
  List,
  LayoutList,
  Layers,
  Plus,
  Library,
  MoreHorizontal,
  Sparkles,
  X,
} from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { FilterMenu, SortMenu } from "@/components/library/browse-controls";
import type { ShelfFacets, ShelfFilters, SortDir, SortField } from "@shared/library/browse";
import { cn } from "@/lib/utils";
import { EdgeBlur } from "./edge-blur";

export type ViewMode = "list" | "grid" | "detail" | "group" | "series";

interface ContentToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  viewLabel: string;
  /** Kept for API stability. Counts are said once — in the sidebar (no eyebrow). */
  itemCount?: number;
  sortField: SortField;
  sortDir: SortDir;
  onSortChange: (field: SortField, dir: SortDir) => void;
  filters: ShelfFilters;
  /** What this shelf can be filtered by, with counts. */
  facets: ShelfFacets;
  onFiltersChange: (f: ShelfFilters) => void;
  onImport: () => void;
  /** Library AI (F5): suggest tags for the shelf, and its progress. */
  onSuggestTags?: () => void;
  tagProgress?: { done: number; total: number } | null;
  onCancelTagging?: () => void;
  /** Why the last tagging run failed (e.g. no API key). */
  tagError?: string | null;
  onDetectSeries?: () => void;
}

/**
 * Provided by `ContentGrid` when the toolbar is passed in as its `header`
 * prop and rendered inside the scroll area: the title then scrolls away and
 * the control cluster stays pinned on an Edge Blur strip.
 */
export const ToolbarScrollContext = createContext<{ scrolled: boolean } | null>(null);

const viewModes: { id: ViewMode; icon: typeof List; tip: string }[] = [
  { id: "grid", icon: LayoutGrid, tip: "Grid" },
  { id: "list", icon: List, tip: "List" },
  { id: "detail", icon: LayoutList, tip: "Detail" },
  { id: "group", icon: Layers, tip: "Group by author" },
  { id: "series", icon: Library, tip: "Group by series" },
];

export function ContentToolbar({
  viewMode,
  onViewModeChange,
  viewLabel,
  sortField,
  sortDir,
  onSortChange,
  filters,
  facets,
  onFiltersChange,
  onImport,
  onSuggestTags,
  tagProgress,
  onCancelTagging,
  tagError,
  onDetectSeries,
}: ContentToolbarProps) {
  const scroll = useContext(ToolbarScrollContext);
  const clusterRef = useRef<HTMLDivElement>(null);
  const [clusterWidth, setClusterWidth] = useState(0);
  // One menu at a time. The cluster is `pointer-events-auto`, so a second trigger stays clickable
  // while a (modal) menu is open, and Radix then leaves the first one open underneath.
  const [openMenu, setOpenMenu] = useState<"filter" | "sort" | "organize" | null>(null);
  const menuProps = (id: "filter" | "sort" | "organize") => ({
    open: openMenu === id,
    onOpenChange: (open: boolean) => setOpenMenu((cur) => (open ? id : cur === id ? null : cur)),
  });

  // Embedded: reserve the pinned cluster's width so a long title truncates
  // before it slides under the controls.
  useLayoutEffect(() => {
    if (!scroll || !clusterRef.current) return;
    const el = clusterRef.current;
    const ro = new ResizeObserver(() => setClusterWidth(el.offsetWidth));
    ro.observe(el);
    setClusterWidth(el.offsetWidth);
    return () => ro.disconnect();
  }, [scroll]);

  const tagging = !!tagProgress && tagProgress.total > 0;
  const hasOrganize = !!(onSuggestTags || onDetectSeries);

  const title = (
    <h1 key={viewLabel} className="text-large-title min-w-0 animate-blur-in truncate text-label">
      {viewLabel}
    </h1>
  );

  const cluster = (
    <div ref={clusterRef} className="pointer-events-auto flex h-10 shrink-0 items-center gap-2">
      <FilterMenu filters={filters} facets={facets} onChange={onFiltersChange} menu={menuProps("filter")} />
      <SortMenu field={sortField} dir={sortDir} onChange={onSortChange} menu={menuProps("sort")} />

      <div aria-hidden className="mx-1 h-5 w-px bg-separator" />

      {/* View mode */}
      <SegmentedControl
        aria-label="View mode"
        value={viewMode}
        onValueChange={onViewModeChange}
        options={viewModes.map((v) => ({
          value: v.id,
          title: v.tip,
          icon: <v.icon strokeWidth={2} />,
        }))}
      />

      {/* Organize — library AI actions; a pulsing sparkle while tagging runs. */}
      {hasOrganize && (
        <DropdownMenu {...menuProps("organize")}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tagging ? `Organize: tagging ${tagProgress!.done} of ${tagProgress!.total}` : "Organize"}
              title={tagging ? `Tagging ${tagProgress!.done}/${tagProgress!.total}` : "Organize"}
              className={cn(tagging && "text-brand hover:text-brand")}
            >
              {tagging ? <Sparkles className="animate-pulse" strokeWidth={2} /> : <MoreHorizontal strokeWidth={2} />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            {onSuggestTags && (tagging ? (
              <DropdownMenuItem onClick={() => onCancelTagging?.()}>
                <X className="size-4" strokeWidth={2} />
                <span className="flex-1">Stop tagging</span>
                <span className="text-2xs tabular-nums opacity-70">{tagProgress!.done}/{tagProgress!.total}</span>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={onSuggestTags}>
                <Sparkles className="size-4" strokeWidth={1.75} />
                Suggest genres &amp; tags
              </DropdownMenuItem>
            ))}
            {tagError && !tagging && (
              <p role="status" className="max-w-56 px-2.5 pb-1 text-2xs leading-snug text-danger">{tagError}</p>
            )}
            {onDetectSeries && (
              <DropdownMenuItem onClick={onDetectSeries}>
                <Library className="size-4" strokeWidth={1.75} />
                Detect series…
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* Primary action */}
      <Button size="sm" onClick={onImport} className="ml-1">
        <Plus strokeWidth={2.25} />
        Import
      </Button>
    </div>
  );

  /* Standalone — one row: serif title, centred on the control cluster. */
  if (!scroll) {
    return (
      <header className="flex shrink-0 items-center gap-6 px-8 pt-6 pb-4">
        <div className="flex h-10 min-w-0 flex-1 items-center">{title}</div>
        {cluster}
      </header>
    );
  }

  /* Embedded in the scroll area — the title scrolls away, the cluster stays
     pinned at the same spot on an Edge Blur strip that appears on scroll. */
  return (
    <>
      <div className="sticky top-0 z-20 h-0">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24">
          <EdgeBlur visible={scroll.scrolled} className="h-full" />
          <div className="relative flex justify-end px-8 pt-6">{cluster}</div>
        </div>
      </div>
      <header
        className="flex h-20 items-start px-8 pt-6"
        style={{ paddingRight: clusterWidth ? clusterWidth + 56 : undefined }}
      >
        <div className="flex h-10 min-w-0 flex-1 items-center">{title}</div>
      </header>
    </>
  );
}
