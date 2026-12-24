"use client";

/** The library toolbar's Filter and Sort menus, and the chips that show what is filtered. */

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowUp, Check, ListFilter, X } from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_DIR, isFiltered, NO_FILTERS, SORT_FIELDS, type Facet, type ReadState, type ShelfFacets, type ShelfFilters, type SortDir, type SortField,
} from "@shared/library/browse";

interface MenuState {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const STATE_LABEL: Record<ReadState, string> = { unread: "Unread", started: "Started", finished: "Finished" };

type FilterKey = keyof ShelfFilters;

function toggled(filters: ShelfFilters, key: FilterKey, value: string): ShelfFilters {
  const list: string[] = filters[key];
  const has = list.some((x) => x.toLowerCase() === value.toLowerCase());
  return { ...filters, [key]: has ? list.filter((x) => x.toLowerCase() !== value.toLowerCase()) : [...list, value] };
}

/* ── Filter ─────────────────────────────────────────────── */

export function FilterMenu({ filters, facets, onChange, menu }: {
  filters: ShelfFilters;
  facets: ShelfFacets;
  onChange: (f: ShelfFilters) => void;
  menu: MenuState;
}) {
  const active = isFiltered(filters);

  const check = (key: FilterKey, f: Facet, label = f.value) => {
    const checked = (filters[key] as string[]).some((x) => x.toLowerCase() === f.value.toLowerCase());
    return (
      <DropdownMenuCheckboxItem
        key={f.value}
        checked={checked}
        // Stay open: filters are usually picked a few at a time.
        onSelect={(e) => e.preventDefault()}
        onCheckedChange={() => onChange(toggled(filters, key, f.value))}
        disabled={f.count === 0 && !checked}
      >
        <span className="max-w-56 min-w-0 flex-1 truncate">{label}</span>
        <span className="pl-4 text-2xs tabular-nums opacity-60">{f.count}</span>
      </DropdownMenuCheckboxItem>
    );
  };

  const sub = (key: FilterKey, label: string, list: Facet[]) =>
    list.length > 0 && (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <span className="flex-1">{label}</span>
          {filters[key].length > 0 && <span className="pl-4 text-2xs tabular-nums opacity-60">{filters[key].length}</span>}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-[60vh] min-w-52 overflow-y-auto">
          {list.map((f) => check(key, f))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );

  return (
    <DropdownMenu {...menu}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          shape="pill"
          aria-label={active ? "Filter, active" : "Filter"}
          className={cn(
            "h-8",
            active && "bg-brand/15 text-brand hover:bg-brand/20 hover:text-brand data-[state=open]:bg-brand/20 data-[state=open]:text-brand",
          )}
        >
          <ListFilter strokeWidth={2} />
          Filter
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] min-w-52 overflow-y-auto">
        <DropdownMenuLabel>Status</DropdownMenuLabel>
        {facets.states.map((f) => check("states", f, STATE_LABEL[f.value as ReadState]))}
        {facets.formats.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Format</DropdownMenuLabel>
            {facets.formats.map((f) => check("formats", f))}
          </>
        )}
        {(facets.genres.length > 0 || facets.authors.length > 0) && <DropdownMenuSeparator />}
        {sub("genres", "Genre", facets.genres)}
        {sub("authors", "Author", facets.authors)}
        {active && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onChange(NO_FILTERS)}>
              <X className="size-4" strokeWidth={2} />
              Clear filters
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ── Sort ───────────────────────────────────────────────── */

const SORT_LABEL: Record<SortField, string> = {
  title: "Title", author: "Author", added: "Date Added", lastRead: "Last Read", progress: "Progress", size: "Size", series: "Series", format: "Format",
};

function directionLabel(field: SortField, dir: SortDir): string {
  const asc = dir === "asc";
  switch (field) {
    case "added":
    case "lastRead":
      return asc ? "Oldest First" : "Newest First";
    case "progress":
      return asc ? "Least Read First" : "Most Read First";
    case "size":
      return asc ? "Smallest First" : "Largest First";
    default:
      return asc ? "A to Z" : "Z to A";
  }
}

export function SortMenu({ field, dir, onChange, menu }: {
  field: SortField;
  dir: SortDir;
  onChange: (field: SortField, dir: SortDir) => void;
  menu: MenuState;
}) {
  const DirIcon = dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <DropdownMenu {...menu}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" shape="pill" aria-label={`Sort by ${SORT_LABEL[field]}, ${directionLabel(field, dir)}`} className="h-8">
          <DirIcon strokeWidth={2} />
          {SORT_LABEL[field]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        {SORT_FIELDS.map((f) => (
          <DropdownMenuItem key={f} onClick={() => f !== field && onChange(f, DEFAULT_DIR[f])}>
            <Check className={cn("size-4", f === field ? "opacity-100" : "opacity-0")} strokeWidth={2} />
            {SORT_LABEL[f]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {(["asc", "desc"] as const).map((d) => (
          <DropdownMenuItem key={d} onClick={() => onChange(field, d)}>
            <Check className={cn("size-4", d === dir ? "opacity-100" : "opacity-0")} strokeWidth={2} />
            {directionLabel(field, d)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ── Active filters ─────────────────────────────────────── */

export function filterSummary(filters: ShelfFilters): string {
  return [...filters.states.map((s) => STATE_LABEL[s]), ...filters.formats, ...filters.genres, ...filters.authors].join(", ");
}

/** One removable chip per active filter, under the page title. */
export function FilterChips({ filters, onChange, shown, total }: {
  filters: ShelfFilters;
  onChange: (f: ShelfFilters) => void;
  shown: number;
  total: number;
}) {
  const reduce = useReducedMotion();
  if (!isFiltered(filters)) return null;
  const chips: { key: FilterKey; value: string; label: string }[] = [
    ...filters.states.map((v) => ({ key: "states" as const, value: v, label: STATE_LABEL[v] })),
    ...filters.formats.map((v) => ({ key: "formats" as const, value: v, label: v })),
    ...filters.genres.map((v) => ({ key: "genres" as const, value: v, label: v })),
    ...filters.authors.map((v) => ({ key: "authors" as const, value: v, label: v })),
  ];
  return (
    <div role="group" aria-label="Active filters" className="flex flex-wrap items-center gap-1.5 px-8 pb-4">
      {chips.map((c) => (
        <motion.button
          key={`${c.key}:${c.value}`}
          type="button"
          initial={reduce ? false : { opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 460, damping: 32 }}
          onClick={() => onChange(toggled(filters, c.key, c.value))}
          title={`Remove filter: ${c.label}`}
          className="focus-ring inline-flex h-7 max-w-64 items-center gap-1 rounded-full bg-brand/15 pr-2 pl-3 text-xs font-medium text-brand transition-colors duration-150 hover:bg-brand/20"
        >
          <span className="truncate">{c.label}</span>
          <X className="size-3.5 shrink-0" strokeWidth={2} />
        </motion.button>
      ))}
      <button
        type="button"
        onClick={() => onChange(NO_FILTERS)}
        className="focus-ring h-7 rounded-full px-2.5 text-xs font-medium text-label-secondary transition-colors duration-150 hover:bg-fill-tertiary hover:text-label"
      >
        Clear all
      </button>
      <span className="pl-1 text-xs text-label-secondary tabular-nums">{shown} of {total}</span>
    </div>
  );
}
