/**
 * Finish dates across Undo. A trigger on `items.view` stamps `item_shelf.finished_at` whenever a book
 * lands on Finished, so undoing a move has to put the earlier date back (or none).
 */

import type { SqlDb } from "../db/sql";

export function finishDate(db: SqlDb, filePath: string): number | null {
  return db.get<{ finished_at: number | null }>("SELECT finished_at FROM item_shelf WHERE file_path = ?", [filePath])?.finished_at ?? null;
}

/** Runs `move` (the undo) and leaves `before` as the finish date, unless the user edited it since the move wrote `after`. */
export function undoKeepingFinishDate(db: SqlDb, filePath: string, before: number | null, after: number | null, move: () => void): void {
  const now = finishDate(db, filePath);
  move();
  const wanted = now === after ? before : now;
  if (finishDate(db, filePath) !== wanted) db.run("UPDATE item_shelf SET finished_at = ? WHERE file_path = ?", [wanted, filePath]);
}
