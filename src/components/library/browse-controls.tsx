"use client";

/** The Filter and Sort menus above a list of books, and the chips that show what is filtered. */

import * as React from "react";
import { ArrowDown, ArrowUp, ListFilter, X } from "@/components/icons";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_DIR, isFiltered, NO_FILTERS, SORT_FIELDS, type Facet, type ReadState, type ShelfFacets, type ShelfFilters, type SortDir, type SortField,
} from "@shared/library/browse";

const STATE_LABEL: Record<ReadState, string> = { unread: "Not started", started: "Started", finished: "Finished" };

type FilterKey = keyof ShelfFilters;

const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function toggled(filters: ShelfFilters, key: FilterKey, value: string): ShelfFilters {
  const list: string[] = filters[key];
  return { ...filters, [key]: list.some((x) => sameText(x, value)) ? list.filter((x) => !sameText(x, value)) : [...list, value] };
}

const Count = ({ children }: { children: number }) => <span className="ml-auto pl-4 text-xs text-label-secondary tabular-nums">{children}</span>;

export function FilterMenu({ filters, facets, onChange }: { filters: ShelfFilters; facets: ShelfFacets; onChange: (f: ShelfFilters) => void }) {
  const active = isFiltered(filters);

  const check = (key: FilterKey, f: Facet, label = f.value) => {
    const checked = (filters[key] as string[]).some((x) => sameText(x, f.value));
    return (
      <DropdownMenuCheckboxItem
        key={f.value}
        checked={checked}
        // Stay open: filters are usually picked a few at a time.
        onSelect={(e) => e.preventDefault()}
        onCheckedChange={() => onChange(toggled(filters, key, f.value))}
        disabled={f.count === 0 && !checked}
      >
        <span className="max-w-56 min-w-0 truncate">{label}</span>
        <Count>{f.count}</Count>
      </DropdownMenuCheckboxItem>
    );
  };

  const sub = (key: FilterKey, label: string, list: Facet[]) =>
    list.length > 0 && (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          {label}
          {filters[key].length > 0 && <Count>{filters[key].length}</Count>}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-[60vh] min-w-52 overflow-y-auto">{list.map((f) => check(key, f))}</DropdownMenuSubContent>
      </DropdownMenuSub>
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={active ? "Filter, on" : "Filter"} className={active ? "text-brand hover:text-brand data-[state=open]:text-brand" : undefined}>
          <ListFilter />
          Filter
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] min-w-56">
        <DropdownMenuLabel>Status</DropdownMenuLabel>
        {facets.states.map((f) => check("states", f, STATE_LABEL[f.value as ReadState]))}
        {facets.formats.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>File type</DropdownMenuLabel>
            {facets.formats.map((f) => check("formats", f))}
          </>
        )}
        {(facets.genres.length > 0 || facets.authors.length > 0) && <DropdownMenuSeparator />}
        {sub("genres", "Kind", facets.genres)}
        {sub("authors", "Author", facets.authors)}
        {active && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onChange(NO_FILTERS)}><X />Clear filters</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SORT_LABEL: Record<SortField, string> = {
  title: "Title", author: "Author", added: "Date added", lastRead: "Last read", progress: "Progress", size: "Size", series: "Series", format: "File type",
};

function directionLabel(field: SortField, dir: SortDir): string {
  const asc = dir === "asc";
  switch (field) {
    case "added":
    case "lastRead":
      return asc ? "Oldest first" : "Newest first";
    case "progress":
      return asc ? "Least read first" : "Most read first";
    case "size":
      return asc ? "Smallest first" : "Largest first";
    default:
      return asc ? "A to Z" : "Z to A";
  }
}

export function SortMenu({ field, dir, onChange }: { field: SortField; dir: SortDir; onChange: (field: SortField, dir: SortDir) => void }) {
  const DirIcon = dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Sort by ${SORT_LABEL[field]}, ${directionLabel(field, dir)}`}>
          <DirIcon />
          {SORT_LABEL[field]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={field} onValueChange={(f) => onChange(f as SortField, DEFAULT_DIR[f as SortField])}>
          {SORT_FIELDS.map((f) => <DropdownMenuRadioItem key={f} value={f}>{SORT_LABEL[f]}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={dir} onValueChange={(d) => onChange(field, d as SortDir)}>
          {(["asc", "desc"] as const).map((d) => <DropdownMenuRadioItem key={d} value={d}>{directionLabel(field, d)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function filterSummary(filters: ShelfFilters): string {
  return [...filters.states.map((s) => STATE_LABEL[s]), ...filters.formats, ...filters.genres, ...filters.authors].join(", ");
}

/** One removable chip per active filter. */
export function FilterChips({ filters, onChange, shown, total }: {
  filters: ShelfFilters;
  onChange: (f: ShelfFilters) => void;
  shown: number;
  total: number;
}) {
  if (!isFiltered(filters)) return null;
  const chips: { key: FilterKey; value: string; label: string }[] = [
    ...filters.states.map((v) => ({ key: "states" as const, value: v, label: STATE_LABEL[v] })),
    ...filters.formats.map((v) => ({ key: "formats" as const, value: v, label: v })),
    ...filters.genres.map((v) => ({ key: "genres" as const, value: v, label: v })),
    ...filters.authors.map((v) => ({ key: "authors" as const, value: v, label: v })),
  ];
  return (
    <div role="group" aria-label="Active filters" className="flex flex-wrap items-center gap-2 pb-4">
      {chips.map((c) => (
        <button
          key={`${c.key}:${c.value}`}
          type="button"
          onClick={() => onChange(toggled(filters, c.key, c.value))}
          title={`Remove filter: ${c.label}`}
          className="focus-ring inline-flex h-8 max-w-64 items-center gap-1.5 rounded-full bg-fill-secondary pr-2.5 pl-3.5 text-sm font-medium text-label transition-colors duration-150 hover:bg-fill"
        >
          <span className="truncate">{c.label}</span>
          <X className="size-3.5 shrink-0" />
        </button>
      ))}
      <span className="px-1 text-sm text-label-secondary tabular-nums">{shown} of {total}</span>
      {chips.length > 1 && <button type="button" onClick={() => onChange(NO_FILTERS)} className="focus-ring rounded-sm text-sm font-semibold text-brand hover:underline">Clear all</button>}
    </div>
  );
}
