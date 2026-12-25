/**
 * Parts of Codex that are built but not in the base version.
 *
 * Comics: the page reader, its shelves and CBZ/CBR import. While off, nothing in the interface
 * leads there. Comics already in someone's library stay in the database and on disk, untouched,
 * and come back when this is turned on again.
 */
export const COMICS_ENABLED: boolean = false;

/** SQL condition on `items` for what the library shows. `alias` is the table's name in the query. */
export const shownItems = (alias = "items"): string =>
  COMICS_ENABLED ? "1" : `(${alias}.section != 'comic' AND UPPER(${alias}.format) NOT IN ('CBZ', 'CBR'))`;
