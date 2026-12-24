"use client";

/** Books that are in the library more than once. You pick the copy that stays; files on disk are never deleted. */

import * as React from "react";
import { Loader2 } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { hasRpc } from "@/lib/ai/rpc";
import { errorText, formatBytes, libraryFiles, plural } from "@/lib/library/files";
import { cn } from "@/lib/utils";
import type { DuplicateGroup, DuplicateItem } from "@shared/library/files";
import { EmptyNote } from "../empty-note";

function placeOf(i: DuplicateItem): string {
  const place = i.chapter === null ? "Not started" : i.totalChapters ? `Chapter ${i.chapter + 1} of ${i.totalChapters}` : `Chapter ${i.chapter + 1}`;
  return i.notes ? `${place}, ${plural(i.notes, "note")}` : place;
}

function Copy({ item, keep, onKeep }: { item: DuplicateItem; keep: boolean; onKeep: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={keep}
      onClick={onKeep}
      className={cn(
        "focus-ring flex min-w-0 items-center gap-4 rounded-xl bg-fill-tertiary p-4 text-left transition-colors duration-150",
        keep ? "shadow-[inset_0_0_0_2px_var(--accent-brand)]" : "hover:bg-fill-secondary",
      )}
    >
      <Cover src={item.cover} title={item.title} className="w-14 rounded-xs" />
      <span className="min-w-0 flex-1">
        <span className="block text-headline text-label">{item.format}, {formatBytes(item.size)}</span>
        <span className="block truncate text-xs text-label-secondary">{placeOf(item)}</span>
        {/* `rtl` keeps the file name visible when a long path is cut. */}
        <span className="block truncate text-left text-xs text-label-secondary [direction:rtl]" title={item.filePath}><bdi>{item.filePath}</bdi></span>
        {item.missing && <span className="block text-xs text-warning">The file is no longer there</span>}
        <span className={cn("mt-1 block text-xs font-semibold", keep ? "text-brand" : "text-label-secondary")}>{keep ? "Keeping this one" : "Keep this one instead"}</span>
      </span>
    </button>
  );
}

export function CopiesTab() {
  const { refresh, toast } = useLibrary();
  const [groups, setGroups] = React.useState<DuplicateGroup[] | null>(null);
  const [keep, setKeep] = React.useState<Record<string, number>>({});
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const find = React.useCallback(async () => {
    if (!hasRpc()) return;
    try {
      setGroups(await libraryFiles.duplicates.find());
    } catch (e) {
      setGroups([]);
      setError(errorText(e));
    }
  }, []);
  React.useEffect(() => { void find(); }, [find]);

  const act = async (g: DuplicateGroup, job: () => Promise<unknown>, done?: string) => {
    setBusy(g.key);
    setError(null);
    try {
      await job();
      await find();
      refresh();
      if (done) toast({ id: "copies", message: done });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (groups === null) {
    return <p role="status" className="flex items-center gap-2 py-10 text-base text-label-secondary"><Loader2 className="size-4 animate-spin" />Comparing your books</p>;
  }
  return (
    <>
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      {groups.length === 0 && !error && <EmptyNote title="No copies">Every book in your library is there once.</EmptyNote>}
      <div className="flex flex-col gap-9">
        {groups.map((g) => {
          const keepId = keep[g.key] ?? g.suggestedKeepId;
          const others = g.items.filter((i) => i.id !== keepId);
          const kept = g.items.find((i) => i.id === keepId) ?? g.items[0];
          const leaves = others.some((i) => i.notes > 0 || i.chapter !== null);
          const many = others.length > 1;
          return (
            <section key={g.key} aria-label={kept.title}>
              <h2 className="text-title text-label">{kept.title}</h2>
              <p className="mt-1 mb-3 text-sm text-label-secondary">
                {g.kind === "same-file"
                  ? "The same file, more than once. Notes and your place move to the one you keep."
                  : `The same title in different files. ${leaves ? "Notes in the other copy stay with its file and return if you add it again." : "Files stay on your disk."}`}
              </p>
              <div role="radiogroup" aria-label={`Copy of ${kept.title} to keep`} className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
                {g.items.map((i) => <Copy key={i.id} item={i} keep={i.id === keepId} onKeep={() => setKeep((k) => ({ ...k, [g.key]: i.id }))} />)}
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => act(g, () => libraryFiles.duplicates.merge(keepId, others.map((i) => i.id)), `Kept one copy of ${kept.title}`)}
                >
                  {busy === g.key && <Loader2 className="animate-spin" />}
                  {many ? "Remove the other copies" : "Remove the other copy"}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act(g, () => libraryFiles.duplicates.dismiss(g.items.map((i) => i.id)))}>
                  {many ? "Keep all" : "Keep both"}
                </Button>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
