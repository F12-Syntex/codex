"use client";

/**
 * Quick Look — Space on a book. Read-only: cover, progress, tags, description and Open.
 * Arrow keys walk the grid behind it, Enter opens the book, Space or Esc closes.
 */

import * as React from "react";
import { BookOpen, Info } from "@/components/icons";
import { GlassModal } from "@/components/ui/glass-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { MockItem } from "@/lib/mock-data";
import { useLibraryItem } from "@/lib/library/useLibraryAI";
import type { GridDirection } from "@/lib/library/useGridNavigation";
import { addedMs, readState, type BrowseContext } from "@shared/library/browse";

interface QuickLookProps {
  /** Kept while closing so the exit animation still shows the book. */
  item: MockItem | null;
  open: boolean;
  ctx: BrowseContext;
  /** "Chapter 3 of 12", when started. */
  chapterLabel: string | null;
  onClose: () => void;
  onStep: (dir: GridDirection) => void;
  onOpenItem: (item: MockItem) => void;
  onViewDetails: (item: MockItem) => void;
}

const ARROWS: Record<string, GridDirection> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Home: "home", End: "end",
};

export function formatBytes(n: number): string | null {
  if (!(n > 0)) return null;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return mb < 1024 ? `${mb.toFixed(mb < 10 ? 1 : 0)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}

const formatDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

interface SavedMeta {
  description?: string;
  genres?: string[];
}

/** Description and genres saved by "Fetch details", with the book they belong to. */
function useSavedMeta(filePath: string | undefined): SavedMeta | null {
  const [meta, setMeta] = React.useState<{ filePath: string; value: SavedMeta } | null>(null);
  React.useEffect(() => {
    if (!filePath) return;
    let live = true;
    window.electronAPI?.getSetting(`bookMeta:${filePath}`).then((raw) => {
      let value: SavedMeta = {};
      try {
        if (raw) value = JSON.parse(raw) as SavedMeta;
      } catch { /* malformed: show nothing */ }
      if (live) setMeta({ filePath, value });
    });
    return () => {
      live = false;
    };
  }, [filePath]);
  return meta && meta.filePath === filePath ? meta.value : null;
}

export function QuickLook({ item, open, ctx, chapterLabel, onClose, onStep, onOpenItem, onViewDetails }: QuickLookProps) {
  const lib = useLibraryItem(item?.filePath);
  const meta = useSavedMeta(item?.filePath);
  const info = lib.info?.filePath === item?.filePath ? lib.info : null;

  const keys = React.useRef({ item, onClose, onStep, onOpenItem });
  React.useLayoutEffect(() => {
    keys.current = { item, onClose, onStep, onOpenItem };
  });
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const k = keys.current;
      const dir = ARROWS[e.key];
      const onButton = (e.target as HTMLElement | null)?.closest?.("button");
      if (dir) k.onStep(dir);
      else if (e.key === " " && !onButton) k.onClose();
      else if (e.key === "Enter" && !onButton && k.item) k.onOpenItem(k.item);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!item) return null;

  const state = readState(item, ctx);
  const pct = state === "finished" ? 100 : ctx.progress(item);
  const lastRead = ctx.lastRead(item);
  const series = ctx.series(item);
  const added = addedMs(item.addedAt);
  const dismissed = new Set((info?.tags ?? []).filter((t) => t.status === "dismissed").map((t) => t.tag.toLowerCase()));
  const tags = [
    ...new Map(
      [...ctx.genres(item), ...(info?.tags ?? []).filter((t) => t.status === "accepted" && t.kind !== "warning").map((t) => t.tag), ...(meta?.genres ?? [])]
        .filter((t) => !dismissed.has(t.toLowerCase()))
        .map((t) => [t.toLowerCase(), t] as const),
    ).values(),
  ].slice(0, 12);
  const description = meta?.description ?? info?.oneLine;
  const facts = [
    series ? (series.number !== null ? `${series.name}, Vol. ${series.number}` : series.name) : null,
    item.format,
    formatBytes(item.size),
    added ? `Added ${formatDate(added)}` : null,
  ].filter(Boolean);

  const progressLabel = state === "finished"
    ? "Finished"
    : pct === null
      ? "Not started"
      : `${chapterLabel ? `${chapterLabel}, ` : ""}${Math.round(pct)}% read`;

  return (
    <GlassModal open={open} onClose={onClose} width={600} title={<span className="line-clamp-3 break-words whitespace-normal">{item.title}</span>} subtitle={item.author} className="grain">
      <GlassModal.Body className="flex min-h-68 gap-6 pt-1">
        <div className="relative aspect-[2/3] w-40 shrink-0 self-start overflow-hidden rounded-lg bg-fill-tertiary shadow-cover">
          {item.cover ? (
            <img key={item.id} src={item.cover} alt="" className="size-full object-cover" />
          ) : (
            <div className="size-full" style={{ background: item.gradient }} />
          )}
          <div aria-hidden className="pointer-events-none absolute inset-0 rounded-lg hairline" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div>
            <ProgressBar value={pct ?? 0} />
            <p className="mt-2 flex justify-between gap-4 text-xs text-label-secondary tabular-nums">
              <span className="truncate">{progressLabel}</span>
              {lastRead && <span className="shrink-0">Last read {formatDate(lastRead)}</span>}
            </p>
          </div>
          <p className="max-h-36 overflow-y-auto text-sm leading-relaxed text-label-secondary">
            {description ?? "No description yet. Open Details to look this book up online."}
          </p>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
            </div>
          )}
          <p className="mt-auto text-xs text-label-secondary">{facts.join(" · ")}</p>
        </div>
      </GlassModal.Body>
      <GlassModal.Footer>
        <span className="mr-auto flex items-center gap-1.5 text-xs text-label-secondary">
          <span className="flex gap-0.5"><Kbd>←</Kbd><Kbd>→</Kbd></span>
          Browse
        </span>
        <Button variant="secondary" size="sm" onClick={() => onViewDetails(item)}>
          <Info strokeWidth={1.75} />
          Details
        </Button>
        <Button size="sm" onClick={() => onOpenItem(item)}>
          <BookOpen strokeWidth={2} />
          {state === "started" ? "Resume" : "Open"}
        </Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
