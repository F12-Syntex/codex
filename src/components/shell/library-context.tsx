"use client";

/**
 * The library as the pages see it: the books, what is known about them and what can be done with
 * them. Provided once by `src/app/page.tsx`. Ratings, collections and finish dates are in
 * `useShelvesContext`.
 */

import * as React from "react";
import type { BulkEditRequest, LibraryOverview } from "@shared/library/types";
import type { BrowseContext } from "@shared/library/browse";
import type { NavView } from "@/lib/shell/nav";
import type { RevealTarget, ReaderMode } from "@/lib/shell/reader-session";
import type { MockItem } from "@/lib/mock-data";
import type { ReadingProgressMap } from "@/lib/library/useReadingProgress";
import type { LibraryToast } from "@/components/library/toasts";

export interface LibraryModel {
  /** Every book, all shelves. */
  items: MockItem[];
  byPath: ReadonlyMap<string, MockItem>;
  overview: LibraryOverview;
  progress: ReadingProgressMap;
  ctx: BrowseContext;
  /** The book open in the reader, else the one read last. */
  current: MockItem | null;
  /** Open in the reader. */
  read: (item: MockItem, opts?: { mode?: ReaderMode; autoplay?: boolean; reveal?: RevealTarget | null }) => void;
  /** Go to the book's page. */
  showBook: (item: MockItem) => void;
  /** The form for title, author, cover, description and tags. */
  editDetails: (item: MockItem) => void;
  /** Searches the web for the book and offers what it finds. */
  aiFind: (item: MockItem) => void;
  move: (id: number, view: NavView) => void;
  /** Put a book on the Finished shelf, or take it off again, with Undo. */
  markFinished: (item: MockItem, finished: boolean) => void;
  /** Asks first, then takes the books out of the library. `done` runs when it happened. */
  askRemove: (items: MockItem[], done?: () => void) => void;
  applyBulk: (req: BulkEditRequest, message: string) => Promise<void>;
  importFiles: () => void;
  importPaths: (paths: string[]) => void;
  refresh: () => void;
  toast: (t: LibraryToast) => void;
  openPalette: () => void;
  openShortcuts: () => void;
}

const Context = React.createContext<LibraryModel | null>(null);
export const LibraryProvider = Context.Provider;

export function useLibrary(): LibraryModel {
  const model = React.useContext(Context);
  if (!model) throw new Error("useLibrary needs the main window's LibraryProvider");
  return model;
}
