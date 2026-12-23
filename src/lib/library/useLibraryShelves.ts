"use client";

/**
 * The main window's in-memory library: both sections in one state, so moving a book between them is
 * a single update and it can't go missing in between.
 */

import * as React from "react";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import { patchShelves, type ItemPatch } from "@shared/library/shelves";

interface LibraryState {
  books: LibraryData;
  comic: LibraryData;
}

type Update = LibraryData | ((prev: LibraryData) => LibraryData);

const apply = (prev: LibraryData, u: Update) => (typeof u === "function" ? u(prev) : u);

export function useLibraryShelves() {
  const [library, setLibrary] = React.useState<LibraryState>({ books: {}, comic: {} });

  const setBookData = React.useCallback((u: Update) => {
    setLibrary((prev) => {
      const books = apply(prev.books, u);
      return books === prev.books ? prev : { ...prev, books };
    });
  }, []);
  const setComicData = React.useCallback((u: Update) => {
    setLibrary((prev) => {
      const comic = apply(prev.comic, u);
      return comic === prev.comic ? prev : { ...prev, comic };
    });
  }, []);
  /** Move or edit items wherever they are. */
  const patchItems = React.useCallback((patches: readonly ItemPatch[]) => {
    setLibrary((prev) => patchShelves<MockItem>(prev, patches) as LibraryState);
  }, []);

  return { bookData: library.books, comicData: library.comic, setBookData, setComicData, patchItems };
}
