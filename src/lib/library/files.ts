/** Renderer side of importing, watched folders, duplicates and backups (`library:*` file channels). */

import type { ImportPlace, ImportResult, LibraryFilesEvent, RestoreMode } from "@shared/library/files";
import { rpc } from "@/lib/ai/rpc";

export const libraryFiles = {
  importDialog: (place: ImportPlace) => rpc("library:import:dialog", place),
  importPaths: (paths: string[], place: ImportPlace) => rpc("library:import:paths", paths, place),
  watch: {
    get: () => rpc("library:watch:get"),
    add: () => rpc("library:watch:add"),
    remove: (path: string) => rpc("library:watch:remove", path),
    enable: (on: boolean) => rpc("library:watch:enable", on),
    scan: () => rpc("library:watch:scan"),
  },
  duplicates: {
    find: () => rpc("library:duplicates:find"),
    merge: (keepId: number, removeIds: number[]) => rpc("library:duplicates:merge", keepId, removeIds),
    dismiss: (ids: number[]) => rpc("library:duplicates:dismiss", ids),
  },
  backup: {
    create: (includeBooks: boolean) => rpc("library:backup:create", { includeBooks }),
    pick: () => rpc("library:backup:pick"),
    restore: (mode: RestoreMode) => rpc("library:backup:restore", mode),
    showCopies: () => rpc("library:backup:show-copies"),
  },
} as const;

export function onLibraryEvent(fn: (e: LibraryFilesEvent) => void): () => void {
  return window.electronAPI?.on?.("library:event", (e) => {
    if (e.type === "import" || e.type === "watched" || e.type === "backup") fn(e);
  }) ?? (() => {});
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** One sentence for what an import did. */
export function describeImport(r: ImportResult): { text: string; ok: boolean } {
  const parts: string[] = [];
  const added = r.added ? plural(r.added, "book") : "";
  if (added) parts.push(`Added ${added}`);
  if (r.moved) parts.push(`${added ? "found" : "Found"} ${plural(r.moved, "moved file")}`);
  const failed = r.failed ? `${plural(r.failed, "file")} couldn’t be read` : "";
  const skipped = r.unsupported ? `${plural(r.unsupported, "file")} ${r.unsupported === 1 ? "isn’t a type" : "aren’t types"} Codex can open` : "";
  const pictures = r.comicsSkipped ? `${plural(r.comicsSkipped, "file")} left out, because Codex can’t open picture books yet` : "";
  const problem = [failed, skipped, pictures].filter(Boolean).join(", ");
  if (parts.length) return { text: `${parts.join(", ")}${problem ? `. ${problem}` : ""}`, ok: true };
  if (problem) return { text: problem, ok: false };
  return { text: r.existing ? "Already in your library" : "No new books found", ok: true };
}

/** The message meant for the reader, without Electron's prefix. */
export function errorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "");
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
