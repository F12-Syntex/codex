/**
 * Shelf names per section and the one way to change rows in the renderer's in-memory library.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

export type LibrarySection = "books" | "comic";

/** Where new items of a section land. */
export const defaultView = (section: string): string => (section === "comic" ? "series" : "bookshelf");
/** Comics keep finished items in "completed", books in "finished". */
export const finishedView = (section: string): string => (section === "comic" ? "completed" : "finished");
export const isFinishedView = (view: string): boolean => view === "finished" || view === "completed";

/** The same shelf in another section ("finished" ↔ "completed", "bookshelf" ↔ "series"). */
export function viewInSection(view: string, section: string): string {
  if (isFinishedView(view)) return finishedView(section);
  if (view === "bookshelf" || view === "series") return defaultView(section);
  return view;
}

/** Shelves keyed by view name, per section. */
export interface Shelves<T> {
  books: Partial<Record<string, T[]>>;
  comic: Partial<Record<string, T[]>>;
}

export interface ItemPatch {
  id: number;
  section?: LibrarySection;
  view?: string;
  title?: string;
  author?: string;
  cover?: string;
}

/**
 * Applies `patches` in one step: an item is taken off its shelf and put on the target one inside the
 * same update, so it can never be missing from both. Returns the input when nothing matched.
 */
export function patchShelves<T extends { id: number; view: string }>(lib: Shelves<T>, patches: readonly ItemPatch[]): Shelves<T> {
  if (patches.length === 0) return lib;
  const byId = new Map(patches.map((p) => [p.id, p]));
  const next: Shelves<T> = { books: { ...lib.books }, comic: { ...lib.comic } };
  const moved: { section: LibrarySection; view: string; item: T }[] = [];
  let changed = false;

  for (const section of ["books", "comic"] as const) {
    for (const [view, items] of Object.entries(lib[section])) {
      if (!items?.some((i) => byId.has(i.id))) continue;
      changed = true;
      const keep: T[] = [];
      for (const item of items) {
        const p = byId.get(item.id);
        if (!p) {
          keep.push(item);
          continue;
        }
        const toSection = p.section ?? section;
        const toView = p.view ?? (toSection === section ? view : viewInSection(view, toSection));
        const updated: T = {
          ...item,
          view: toView,
          ...(p.title !== undefined ? { title: p.title } : {}),
          ...(p.author !== undefined ? { author: p.author } : {}),
          ...(p.cover !== undefined ? { cover: p.cover } : {}),
        };
        if (toSection === section && toView === view) keep.push(updated);
        else moved.push({ section: toSection, view: toView, item: updated });
      }
      next[section][view] = keep;
    }
  }
  if (!changed) return lib;
  for (const m of moved) next[m.section][m.view] = [...(next[m.section][m.view] ?? []), m.item];
  return next;
}
