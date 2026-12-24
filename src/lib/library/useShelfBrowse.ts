"use client";

/** Sort, filters and "Continue Reading" for the shelf on screen, remembered per shelf. */

import * as React from "react";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import type { LibraryOverview } from "@shared/library/types";
import {
  continueReading, DEFAULT_PREFS, filterItems, isFiltered, NO_FILTERS, parseShelfPrefs, SHELF_PREFS_KEY, shelfFacets, shelfKey,
  sortItems, type BrowseContext, type ShelfFilters, type ShelfPrefs, type ShelfPrefsMap, type SortDir, type SortField,
} from "@shared/library/browse";
import { defaultView } from "@shared/library/shelves";
import { bookProgress } from "@/lib/reading-progress";
import type { ReadingProgressMap } from "./useReadingProgress";

const NONE: readonly string[] = [];

export function useBrowseContext(progress: ReadingProgressMap, overview: LibraryOverview): BrowseContext {
  return React.useMemo<BrowseContext>(() => ({
    progress: (i) => {
      const p = progress[i.filePath];
      return p ? bookProgress({ chapterIndex: p.chapter, totalChapters: p.totalChapters, page: p.page, totalPages: p.totalPages, finished: p.finished }) : null;
    },
    lastRead: (i) => progress[i.filePath]?.lastReadAt,
    finished: (i) => !!progress[i.filePath]?.finished,
    genres: (i) => overview[i.filePath]?.genres ?? NONE,
    series: (i) => overview[i.filePath]?.series,
  }), [progress, overview]);
}

export function useShelfBrowse({ section, view, data, ctx, collection }: {
  section: string;
  view: string;
  data: LibraryData;
  ctx: BrowseContext;
  /** A list that isn't one shelf (all books, a kind, a collection), and the key its sort and filters are saved under. */
  collection?: { id: number | string; items: MockItem[] };
}) {
  const [saved, setSaved] = React.useState<ShelfPrefsMap>({});
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = React.useRef(false);

  React.useEffect(() => {
    window.electronAPI?.getSetting?.(SHELF_PREFS_KEY).then((raw) => setSaved((prev) => ({ ...parseShelfPrefs(raw), ...prev })));
  }, []);
  React.useEffect(() => {
    if (!dirty.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => window.electronAPI?.setSetting(SHELF_PREFS_KEY, JSON.stringify(saved)), 300);
  }, [saved]);

  const key = collection ? `collection:${collection.id}` : shelfKey(section, view);
  const prefs = saved[key] ?? DEFAULT_PREFS;
  const update = React.useCallback((patch: Partial<ShelfPrefs>) => {
    dirty.current = true;
    setSaved((prev) => ({ ...prev, [key]: { ...(prev[key] ?? DEFAULT_PREFS), ...patch } }));
  }, [key]);

  const onSortChange = React.useCallback((sortField: SortField, sortDir: SortDir) => update({ sortField, sortDir }), [update]);
  const onFiltersChange = React.useCallback((filters: ShelfFilters) => update({ filters }), [update]);
  const clearFilters = React.useCallback(() => update({ filters: NO_FILTERS }), [update]);

  const members = collection?.items;
  const rawItems = React.useMemo<MockItem[]>(() => members ?? data[view as keyof LibraryData] ?? [], [members, data, view]);
  const facets = React.useMemo(() => shelfFacets(rawItems, ctx), [rawItems, ctx]);
  const items = React.useMemo(
    () => sortItems(filterItems(rawItems, prefs.filters, ctx), prefs.sortField, prefs.sortDir, ctx),
    [rawItems, prefs, ctx],
  );
  const filtered = isFiltered(prefs.filters);
  // The section's main shelf continues any book of the section (opening one moves it to Reading).
  const continueItems = React.useMemo(() => {
    const pool = view === defaultView(section) && !filtered ? Object.values(data).flatMap((l) => l ?? []) : items;
    return continueReading(pool.filter((i) => (i.view as string) !== "dropped" || view === "dropped"), ctx);
  }, [data, items, view, section, filtered, ctx]);

  return { rawItems, items, facets, prefs, filtered, continueItems, onSortChange, onFiltersChange, clearFilters };
}
