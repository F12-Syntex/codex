"use client";

/**
 * Ratings, finish dates and collections for the main window. State lives in main
 * (`electron/library/shelf-store.ts`); smart collections are evaluated here, over the books the
 * window already holds, so they follow every move, rating and tag at once.
 */

import * as React from "react";
import {
  collectionPaths, parseDbTime, shelfOf,
  type Collection, type CollectionInput, type ShelfOverview, type ShelfPatch,
} from "@shared/library/collections";
import type { HomeBook } from "@shared/library/home";
import type { LibraryOverview, LibraryProgress } from "@shared/library/types";
import type { NavView, Section } from "@/components/sidebar/app-sidebar";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import { hasRpc, rpc } from "@/lib/ai/rpc";
import { bookProgress } from "@/lib/reading-progress";

export interface ShelfBook {
  item: MockItem;
  section: Section;
  view: NavView;
  facts: HomeBook;
}

/** What the collection editor is open on. */
export type CollectionEditorTarget = { collection?: Collection; kind?: Collection["kind"]; addPaths?: string[] };

export interface Shelves {
  /** Every book of both sections, by file path. */
  books: ReadonlyMap<string, ShelfBook>;
  facts: readonly HomeBook[];
  collections: readonly Collection[];
  /** Members of a collection that are in the library right now. */
  itemsOf: (id: number) => MockItem[];
  setShelf: (filePath: string, patch: ShelfPatch) => Promise<void>;
  saveCollection: (input: CollectionInput, addPaths?: string[]) => Promise<Collection>;
  removeCollection: (id: number) => Promise<void>;
  setMembers: (id: number, filePaths: string[], member: boolean) => Promise<void>;
  editor: CollectionEditorTarget | null;
  openEditor: (target: CollectionEditorTarget) => void;
  closeEditor: () => void;
  deleting: Collection | null;
  askDelete: (c: Collection | null) => void;
}

const ShelvesContext = React.createContext<Shelves | null>(null);
export const ShelvesProvider = ShelvesContext.Provider;
/** null outside the main window's provider. */
export const useShelvesContext = () => React.useContext(ShelvesContext);

export function useShelves(input: {
  bookData: LibraryData;
  comicData: LibraryData;
  overview: LibraryOverview;
  progress: Record<string, LibraryProgress>;
}): Shelves {
  const { bookData, comicData, overview, progress } = input;
  // `now` moves with every read, so "in the last 30 days" is fresh whenever the data is.
  const [state, setState] = React.useState<{ shelf: ShelfOverview; collections: Collection[]; now: number }>({
    shelf: {}, collections: [], now: 0,
  });
  const [editor, setEditor] = React.useState<CollectionEditorTarget | null>(null);
  const [deleting, setDeleting] = React.useState<Collection | null>(null);

  const refresh = React.useCallback(async () => {
    if (!hasRpc()) return;
    const [shelf, collections] = await Promise.all([rpc("library:shelf:overview"), rpc("library:collections:list")]);
    setState({ shelf, collections, now: Date.now() });
  }, []);

  // Re-read after any library change (a move may have written a finish date) and when the window
  // comes back from the reader.
  React.useEffect(() => {
    const read = () => void refresh().catch((e) => console.error("[shelves] could not read collections", e));
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [refresh, bookData, comicData]);

  const books = React.useMemo(() => {
    const out = new Map<string, ShelfBook>();
    const add = (data: LibraryData, section: Section) => {
      for (const [view, items] of Object.entries(data) as [NavView, MockItem[] | undefined][]) {
        const shelf = shelfOf(view);
        for (const item of items ?? []) {
          const p = progress[item.filePath];
          const mine = state.shelf[item.filePath];
          const ai = overview[item.filePath];
          out.set(item.filePath, {
            item, section, view,
            facts: {
              id: item.id, filePath: item.filePath, title: item.title, author: item.author, format: item.format, section, shelf,
              genres: ai?.genres ?? [],
              series: ai?.series?.name,
              rating: mine?.rating,
              finishedAt: mine?.finishedAt,
              lastReadAt: Math.max(mine?.lastReadAt ?? 0, p?.lastReadAt ?? 0) || undefined,
              addedAt: parseDbTime(item.addedAt),
              started: !!p,
              progress: p
                ? bookProgress({ chapterIndex: p.chapter, totalChapters: p.totalChapters, page: p.page, totalPages: p.totalPages, finished: shelf === "finished" || p.finished })
                : shelf === "finished" ? 100 : 0,
            },
          });
        }
      }
    };
    add(bookData, "books");
    add(comicData, "comic");
    return out;
  }, [bookData, comicData, overview, progress, state.shelf]);

  const facts = React.useMemo(() => [...books.values()].map((b) => b.facts), [books]);

  const members = React.useMemo(
    () => new Map(state.collections.map((c) => [
      c.id,
      collectionPaths(c, facts, state.now).flatMap((fp) => books.get(fp)?.item ?? []),
    ])),
    [state.collections, state.now, facts, books],
  );
  const itemsOf = React.useCallback((id: number) => members.get(id) ?? [], [members]);

  const setShelf = React.useCallback(async (filePath: string, patch: ShelfPatch) => {
    const info = await rpc("library:shelf:set", filePath, patch);
    setState((s) => ({
      ...s,
      shelf: { ...s.shelf, [filePath]: { ...info, lastReadAt: s.shelf[filePath]?.lastReadAt } },
    }));
  }, []);

  const saveCollection = React.useCallback(async (value: CollectionInput, addPaths: string[] = []) => {
    let saved = await rpc("library:collections:save", value);
    if (saved.kind === "manual" && addPaths.length > 0) saved = await rpc("library:collections:members", saved.id, addPaths, true);
    await refresh();
    return saved;
  }, [refresh]);

  const removeCollection = React.useCallback(async (id: number) => {
    await rpc("library:collections:delete", id);
    await refresh();
  }, [refresh]);

  const setMembers = React.useCallback(async (id: number, filePaths: string[], member: boolean) => {
    const next = await rpc("library:collections:members", id, filePaths, member);
    setState((s) => ({ ...s, collections: s.collections.map((c) => (c.id === id ? next : c)) }));
  }, []);

  const closeEditor = React.useCallback(() => setEditor(null), []);

  return React.useMemo(
    () => ({
      books, facts, collections: state.collections, itemsOf, setShelf, saveCollection, removeCollection, setMembers,
      editor, openEditor: setEditor, closeEditor, deleting, askDelete: setDeleting,
    }),
    [books, facts, state.collections, itemsOf, setShelf, saveCollection, removeCollection, setMembers, editor, closeEditor, deleting],
  );
}
