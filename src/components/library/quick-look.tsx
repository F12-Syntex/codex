"use client";

/**
 * Quick Look — Space on a book. Read-only: cover, progress, tags and description.
 * Arrow keys walk the grid behind it, Enter opens the book, Space or Esc closes.
 */

import * as React from "react";
import { Cover } from "@/components/shell/cover";
import { GlassModal } from "@/components/ui/glass-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { MockItem } from "@/lib/mock-data";
import { useLibraryItem } from "@/lib/library/useLibraryAI";
import { formatBytes } from "@/lib/library/files";
import { useBookMeta } from "@/lib/library/useBookMeta";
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

const formatDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function QuickLook({ item, open, ctx, chapterLabel, onClose, onStep, onOpenItem, onViewDetails }: QuickLookProps) {
  const lib = useLibraryItem(item?.filePath);
  const meta = useBookMeta(item?.filePath);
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
    series ? (series.number !== null ? `${series.name}, volume ${series.number}` : series.name) : null,
    item.format,
    item.size > 0 ? formatBytes(item.size) : null,
    added ? `added ${formatDate(added)}` : null,
  ].filter(Boolean);

  const progressLabel = state === "finished"
    ? "Finished"
    : pct === null
      ? "Not started"
      : `${chapterLabel ? `${chapterLabel}, ` : ""}${Math.round(pct)}% read`;

  return (
    <GlassModal open={open} onClose={onClose} width={600} height={480} title={<span className="line-clamp-3 break-words whitespace-normal">{item.title}</span>} subtitle={item.author}>
      <GlassModal.Body className="flex min-h-68 gap-6 pt-1">
        <Cover src={item.cover} title={item.title} className="w-40 self-start" />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div>
            <ProgressBar value={pct ?? 0} />
            <p className="mt-2 flex justify-between gap-4 text-xs text-label-secondary tabular-nums">
              <span className="truncate">{progressLabel}</span>
              {lastRead && <span className="shrink-0">Last read {formatDate(lastRead)}</span>}
            </p>
          </div>
          <p className="max-h-36 overflow-y-auto text-base text-pretty text-label">
            {description ?? "No description yet. Choose Edit details on the book’s page to look it up online."}
          </p>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
            </div>
          )}
          <p className="mt-auto text-xs text-label-secondary">{facts.join(", ")}</p>
        </div>
      </GlassModal.Body>
      <GlassModal.Footer>
        <span className="mr-auto flex items-center gap-1.5 text-xs text-label-secondary">
          <span className="flex gap-0.5"><Kbd>←</Kbd><Kbd>→</Kbd></span>
          Browse
        </span>
        <Button variant="secondary" size="sm" onClick={() => onViewDetails(item)}>
          Book page
        </Button>
        <Button size="sm" onClick={() => onOpenItem(item)}>
          {state === "started" ? "Continue reading" : state === "finished" ? "Read again" : "Read"}
        </Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
