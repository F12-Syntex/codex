/** Contracts for importing, watched folders, duplicates and backups. PURE: types only. */

export interface ImportPlace { section: string; view: string }

export interface ImportResult {
  added: number;
  books: number;
  comics: number;
  /** Comic files left out while comics are switched off (shared/features.ts). */
  comicsSkipped: number;
  /** Already in the library. */
  existing: number;
  /** Books recognised at a new location; they kept their notes and place. */
  moved: number;
  unsupported: number;
  failed: number;
  /** Where each chosen file is in the library: added, moved and existing ones. */
  paths: string[];
}

export interface WatchedFolder {
  path: string;
  /** False while the folder can't be reached (e.g. an unplugged drive). */
  available: boolean;
}

export interface WatchState {
  enabled: boolean;
  folders: WatchedFolder[];
}

export interface DuplicateItem {
  id: number;
  title: string;
  author: string;
  cover: string;
  gradient: string;
  format: string;
  filePath: string;
  size: number;
  section: string;
  addedAt: string;
  /** The file is gone from disk. */
  missing: boolean;
  notes: number;
  chapter: number | null;
  totalChapters: number | null;
}

export interface DuplicateGroup {
  key: string;
  /** `same-file`: byte for byte identical. `same-book`: same title and author, different file. */
  kind: "same-file" | "same-book";
  items: DuplicateItem[];
  /** The copy with the most reading in it. */
  suggestedKeepId: number;
}

export interface BackupPreview {
  /** File name, for display. */
  name: string;
  createdAt: string | null;
  appVersion: string | null;
  items: number;
  /** Of those, not in this library yet. */
  newItems: number;
  /** Book files stored in the backup. */
  bookFiles: number;
}

export interface BackupResult { path: string; size: number; items: number; bookFiles: number; skippedFiles: number }

export type RestoreMode = "merge" | "replace";

export interface RestoreResult {
  items: number;
  rows: number;
  bookFiles: number;
  keptWikis: number;
  /** Items whose file isn't on this computer yet. */
  missingFiles: number;
  /** Replace only: Codex restarts to finish. */
  restarting: boolean;
}

/** Also broadcast on `library:event`, next to `LibraryEvent` in `./types.ts`. */
export type LibraryFilesEvent =
  | { type: "import"; done: number; total: number }
  /** A watched folder brought something in. */
  | { type: "watched"; result: ImportResult }
  | { type: "backup"; done: number; total: number };

export interface LibraryFilesRpcMap {
  "library:import:dialog": (place: ImportPlace) => ImportResult | null;
  "library:import:paths": (paths: string[], place: ImportPlace) => ImportResult;
  "library:watch:get": () => WatchState;
  /** Opens a folder picker; the folder is scanned right away. */
  "library:watch:add": () => { state: WatchState; result: ImportResult | null };
  "library:watch:remove": (path: string) => WatchState;
  "library:watch:enable": (on: boolean) => WatchState;
  "library:watch:scan": () => ImportResult;
  "library:duplicates:find": () => DuplicateGroup[];
  /** Keep one copy; the others leave the library. Files on disk are never deleted. */
  "library:duplicates:merge": (keepId: number, removeIds: number[]) => void;
  "library:duplicates:dismiss": (ids: number[]) => void;
  "library:backup:create": (opts: { includeBooks: boolean }) => BackupResult | null;
  /** Opens a file picker and looks inside the chosen backup. */
  "library:backup:pick": () => BackupPreview | null;
  /** Restores the backup last picked. */
  "library:backup:restore": (mode: RestoreMode) => RestoreResult;
  "library:backup:show-copies": () => void;
}
