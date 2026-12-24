"use client";

/**
 * "Find duplicates": copies of the same book, side by side. The reader picks which one stays; the
 * others leave the library but not the disk. Identical files hand over their notes and place.
 */

import { useCallback, useEffect, useState } from "react";
import { Check, CopyCheck, Loader2 } from "@/components/icons";
import type { DuplicateGroup, DuplicateItem } from "@shared/library/files";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassModal } from "@/components/ui/glass-modal";
import { errorText, formatBytes, libraryFiles, plural } from "@/lib/library/files";
import { cn } from "@/lib/utils";
import { SPINE_STYLE } from "./book-card";

function facts(i: DuplicateItem): string {
  const out = [i.format, formatBytes(i.size)];
  if (i.chapter !== null) out.push(i.totalChapters ? `chapter ${i.chapter + 1} of ${i.totalChapters}` : `chapter ${i.chapter + 1}`);
  if (i.notes) out.push(plural(i.notes, "note"));
  return out.join(" · ");
}

function Copy({ item, keep, onKeep }: { item: DuplicateItem; keep: boolean; onKeep: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={keep}
      onClick={onKeep}
      className="focus-ring flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-fill-quaternary"
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
          keep ? "bg-brand text-brand-fg" : "shadow-[inset_0_0_0_1.5px_var(--separator-strong)]",
        )}
      >
        {keep && <Check className="size-3" strokeWidth={3} />}
      </span>
      <span className="relative aspect-[2/3] w-8 shrink-0 overflow-hidden rounded-xs bg-fill-tertiary shadow-xs">
        {item.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.cover} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="absolute inset-0" style={{ background: item.gradient }} />
        )}
        <span aria-hidden className="pointer-events-none absolute inset-0" style={SPINE_STYLE} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-label tabular-nums">{facts(item)}</span>
        {/* `rtl` keeps the file name visible when a long path is cut. */}
        <span className="block truncate text-left text-xs text-label-secondary [direction:rtl]" title={item.filePath}>
          <bdi>{item.filePath}</bdi>
        </span>
        {item.missing && <span className="block text-xs text-warning">The file is no longer there</span>}
      </span>
      {keep && <span className="shrink-0 text-xs font-medium text-brand">Keep</span>}
    </button>
  );
}

export function DuplicatesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [keep, setKeep] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const find = useCallback(async () => {
    try {
      setGroups(await libraryFiles.duplicates.find());
    } catch (e) {
      setGroups([]);
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setGroups(null);
    setKeep({});
    setError(null);
    void find();
  }, [open, find]);

  const act = async (g: DuplicateGroup, job: () => Promise<unknown>) => {
    setBusy(g.key);
    setError(null);
    try {
      await job();
      await find();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <GlassModal
      open={open}
      onClose={onClose}
      width={620}
      title="Duplicates"
      subtitle="Choose the copy to keep. Files on your disk are never deleted."
      className="grain"
    >
      <GlassModal.Body className="flex max-h-[62vh] flex-col gap-5 pt-1">
        {groups === null ? (
          <div className="flex h-32 items-center justify-center gap-2 text-sm text-label-secondary">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
            Comparing your books…
          </div>
        ) : groups.length === 0 && !error ? (
          <EmptyState icon={<CopyCheck strokeWidth={1.5} />} title="No duplicates" description="Every book in your library is there once." />
        ) : (
          groups.map((g) => {
            const keepId = keep[g.key] ?? g.suggestedKeepId;
            const others = g.items.filter((i) => i.id !== keepId);
            const kept = g.items.find((i) => i.id === keepId) ?? g.items[0];
            const leaves = others.some((i) => i.notes > 0 || i.chapter !== null);
            return (
              <section key={g.key} className="flex flex-col gap-2">
                <div className="flex items-baseline gap-2 px-1">
                  <h3 className="min-w-0 truncate text-headline text-label">{kept.title}</h3>
                  <span className="shrink-0 text-xs text-label-secondary">{g.kind === "same-file" ? "Identical files" : "Same title, different files"}</span>
                </div>
                <div role="radiogroup" aria-label={`Copy of ${kept.title} to keep`} className="overflow-hidden rounded-lg bg-fill-quaternary hairline [&>*+*]:border-t [&>*+*]:border-separator">
                  {g.items.map((i) => (
                    <Copy key={i.id} item={i} keep={i.id === keepId} onKeep={() => setKeep((k) => ({ ...k, [g.key]: i.id }))} />
                  ))}
                </div>
                <div className="flex items-center gap-2 px-1">
                  <p className="min-w-0 flex-1 text-xs text-label-secondary">
                    {g.kind === "same-file"
                      ? "Notes and reading place from every copy move to the one you keep."
                      : leaves
                        ? "Notes in the other copy stay saved with its file and return if you import it again."
                        : "The other copy leaves your library."}
                  </p>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act(g, () => libraryFiles.duplicates.dismiss(g.items.map((i) => i.id)))}>
                    Not duplicates
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => act(g, () => libraryFiles.duplicates.merge(keepId, others.map((i) => i.id)))}>
                    {busy === g.key && <Loader2 className="animate-spin" strokeWidth={1.75} />}
                    Keep this one
                  </Button>
                </div>
              </section>
            );
          })
        )}
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button size="sm" onClick={onClose}>Done</Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
