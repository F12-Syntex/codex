"use client";

/** What stands beside the title of a list of books, and the quieter tools above the books. */

import * as React from "react";
import { FilePlus, LayoutGrid, Library, ListChecks, Lines, Moon, MoreHorizontal, Pencil, Sparkles, Sun, Trash2, X } from "@/components/icons";
import { FilterMenu, SortMenu } from "@/components/library/browse-controls";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { setTheme, useTheme } from "@/lib/use-app-theme";
import type { ShelfFacets, ShelfFilters, SortDir, SortField } from "@shared/library/browse";

export type ViewMode = "list" | "grid" | "detail" | "group" | "series";

const isRows = (m: ViewMode) => m === "list" || m === "detail";

const LAYOUTS: { id: ViewMode; label: string }[] = [
  { id: "grid", label: "Covers" },
  { id: "list", label: "List" },
  { id: "detail", label: "Details" },
  { id: "group", label: "By author" },
  { id: "series", label: "By series" },
];

/** Add books, light or dark, covers or list. */
export function LibraryActions({ viewMode, onViewModeChange, onAdd }: { viewMode: ViewMode; onViewModeChange: (m: ViewMode) => void; onAdd: () => void }) {
  const dark = useTheme().appearance === "dark";
  const other = dark ? "Light appearance" : "Dark appearance";
  return (
    <>
      <Button variant="secondary" size="sm" onClick={onAdd}><FilePlus />Add books</Button>
      <Button variant="ghost" size="icon" aria-label={other} title={other} onClick={() => setTheme({ appearance: dark ? "light" : "dark" })}>
        {dark ? <Sun /> : <Moon />}
      </Button>
      <SegmentedControl
        aria-label="Show books as"
        value={isRows(viewMode) ? "list" : "grid"}
        onValueChange={onViewModeChange}
        options={[
          { value: "grid", label: "Covers", icon: <LayoutGrid /> },
          { value: "list", label: "List", icon: <Lines /> },
        ]}
      />
    </>
  );
}

export interface BrowseToolsProps {
  viewMode: ViewMode;
  onViewModeChange: (m: ViewMode) => void;
  sortField: SortField;
  sortDir: SortDir;
  onSortChange: (field: SortField, dir: SortDir) => void;
  filters: ShelfFilters;
  /** What this shelf can be filtered by, with counts. */
  facets: ShelfFacets;
  onFiltersChange: (f: ShelfFilters) => void;
  onSelect: () => void;
  /** Library AI: kinds and tags for these books, and how far it is. */
  onSuggestTags?: () => void;
  tagProgress?: { done: number; total: number } | null;
  onCancelTagging?: () => void;
  /** Why the last run failed, e.g. no API key. */
  tagError?: string | null;
  onDetectSeries?: () => void;
  /** The page is one collection. */
  collection?: { smart: boolean; onEdit: () => void; onDelete: () => void };
}

export function BrowseTools(p: BrowseToolsProps) {
  const running = p.tagProgress;
  return (
    <div className="flex items-center gap-1">
      <FilterMenu filters={p.filters} facets={p.facets} onChange={p.onFiltersChange} />
      <SortMenu field={p.sortField} dir={p.sortDir} onChange={p.onSortChange} />
      <Button variant="ghost" size="sm" onClick={p.onSelect}><ListChecks />Select</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Layout and more" title="Layout and more"><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuLabel>Layout</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={p.viewMode} onValueChange={(v) => p.onViewModeChange(v as ViewMode)}>
            {LAYOUTS.map((l) => <DropdownMenuRadioItem key={l.id} value={l.id}>{l.label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          {(p.onSuggestTags || p.onDetectSeries) && <DropdownMenuSeparator />}
          {p.onSuggestTags && (running ? (
            <DropdownMenuItem onClick={p.onCancelTagging}><X />Stop suggesting tags</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={p.onSuggestTags}><Sparkles />Suggest kinds and tags</DropdownMenuItem>
          ))}
          {p.onDetectSeries && <DropdownMenuItem onClick={p.onDetectSeries}><Library />Find series…</DropdownMenuItem>}
          {p.collection && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={p.collection.onEdit}><Pencil />{p.collection.smart ? "Edit rules…" : "Rename collection…"}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={p.collection.onDelete}><Trash2 />Delete collection…</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Tagging works in the background for a while: say so on the page, with a way to stop. */
export function TagRunNote({ progress, error, onCancel }: { progress: BrowseToolsProps["tagProgress"]; error?: string | null; onCancel?: () => void }) {
  if (!progress && !error) return null;
  return (
    <p role="status" className="flex items-center gap-2 pb-4 text-sm text-label-secondary">
      {progress ? (
        <>
          <span className="tabular-nums">Suggesting kinds and tags, {progress.done} of {progress.total} books</span>
          <button type="button" onClick={onCancel} className="focus-ring rounded-sm font-semibold text-brand hover:underline">Stop</button>
        </>
      ) : (
        <span className="text-danger">Couldn’t suggest tags. {error}</span>
      )}
    </p>
  );
}
