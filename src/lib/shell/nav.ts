"use client";

/**
 * Where the main window is. One route, one history: any component can `navigate` without props.
 * The reader is not a route; it opens over whatever is showing (`./reader-session`).
 */

import { useSyncExternalStore } from "react";
import type { Icon } from "@/components/icons";
import { BookOpen, CheckCircle, CircleSlash, Clock, Library } from "@/components/icons";

export type Section = "books" | "comic";

export type NavView =
  | "home"
  | "bookshelf"
  | "read-later"
  | "reading"
  | "finished"
  | "series"
  | "completed"
  | "dropped"
  /** A collection (`Route.collectionId`). */
  | "collection"
  /** One genre (`Route.kind`). */
  | "kind"
  /** One book's page (`Route.book`). */
  | "book"
  | "text-search"
  | "buddy"
  | "wiki"
  | "notebook"
  | "stats"
  | "organise"
  | "style-dictionary"
  | "settings"
  | "changelog"
  | "installer";

export interface Route {
  view: NavView;
  collectionId?: number;
  kind?: string;
  /** filePath of the book a page is about (book, buddy, wiki, notebook, style-dictionary). */
  book?: string;
  /** Wiki entry to show. */
  entryId?: string;
  /** Buddy conversation to continue. */
  threadId?: string;
  /** Tab within a page (Organise, Settings, Notebook). */
  tab?: string;
}

/** The shelves of the book library, in sidebar order. */
export const BOOK_SHELVES: { id: NavView; label: string; icon: Icon }[] = [
  { id: "reading", label: "Reading", icon: BookOpen },
  { id: "read-later", label: "Read later", icon: Clock },
  { id: "bookshelf", label: "Bookshelf", icon: Library },
  { id: "finished", label: "Finished", icon: CheckCircle },
  { id: "dropped", label: "Did not finish", icon: CircleSlash },
];

/** What a shelf is called; undefined for a page that is none. */
export const shelfLabel = (view: string) => BOOK_SHELVES.find((s) => s.id === view)?.label;

const LIBRARY_VIEWS = new Set<NavView>(["home", "bookshelf", "read-later", "reading", "finished", "series", "completed", "dropped", "collection", "kind"]);

/** A view that lists books, as opposed to a page. */
export const isLibraryView = (view: NavView) => LIBRARY_VIEWS.has(view);

const HOME: Route = { view: "home" };
const MAX_HISTORY = 50;

let past: Route[] = [];
let route: Route = HOME;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

const same = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b);

/** Go somewhere. `replace` leaves no step to come back to (tabs, picking another book). */
export function navigate(next: Route, opts: { replace?: boolean } = {}): void {
  if (same(route, next)) return;
  if (!opts.replace) past = [...past, route].slice(-MAX_HISTORY);
  route = next;
  emit();
}

/** Back to the page before, or to `fallback` when this was the first. */
export function goBack(fallback: Route = HOME): void {
  const prev = past.at(-1);
  past = past.slice(0, -1);
  route = prev ?? fallback;
  emit();
}

export const currentRoute = () => route;
export const useRoute = (): Route => useSyncExternalStore(subscribe, currentRoute, () => HOME);
