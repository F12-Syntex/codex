"use client";

import * as React from "react";
import type { LibraryData, MockItem } from "@/lib/mock-data";
import { patchShelves, type ItemPatch } from "@shared/library/shelves";

/** The main window's in-memory library, by shelf. */
export function useLibraryShelves() {
  const [bookData, setBookData] = React.useState<LibraryData>({});

  /** Move or edit items wherever they are, in one update, so a book can't go missing in between. */
  const patchItems = React.useCallback((patches: readonly ItemPatch[]) => {
    setBookData((books) => patchShelves<MockItem>({ books, comic: {} }, patches).books);
  }, []);

  return { bookData, setBookData, patchItems };
}
