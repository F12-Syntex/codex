"use client";

/** A coloured highlight in the Quotes gallery, plus the row of actions every card there shares. */

import { BookOpen, Image as ImageIcon, Trash2 } from "@/components/icons";
import { HIGHLIGHT_COLOR_LABELS, type NoteItem } from "@shared/notes/types";
import { chapterNameOf } from "@shared/notes/format";
import { ColorDot, highlightVar } from "@/components/notes/colors";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { cn } from "@/lib/utils";

export function CardActions({ onOpen, onShare, className }: { onOpen: () => void; onShare: () => void; className?: string }) {
  const item = "focus-ring pressable inline-flex h-6 items-center gap-1 rounded-full px-2 text-2xs font-medium text-label-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-label";
  return (
    <div className={cn("-mx-2 flex items-center gap-0.5", className)}>
      <button type="button" onClick={onOpen} className={item}><BookOpen className="size-3" strokeWidth={2} />Open in book</button>
      <button type="button" onClick={onShare} className={item}><ImageIcon className="size-3" strokeWidth={2} />Share card</button>
    </div>
  );
}

export function HighlightCard({ item, showBook, onOpen, onShare, onDelete }: {
  item: NoteItem;
  showBook: boolean;
  onOpen: () => void;
  onShare: () => void;
  onDelete: () => void;
}) {
  const color = item.color ?? "yellow";
  return (
    <SpotlightCard className="group relative rounded-lg bg-fill-quaternary p-5 hairline transition-colors duration-200 hover:bg-fill-tertiary">
      <figure className="flex flex-col gap-4" data-highlight-card={item.key}>
        <div className="flex h-6 items-center pr-8">
          <span className="inline-flex h-5 items-center gap-1.5 rounded-full bg-fill-tertiary px-2 text-2xs font-medium text-label-secondary">
            <ColorDot color={color} className="size-2" />
            {HIGHLIGHT_COLOR_LABELS[color]} highlight
          </span>
        </div>
        <blockquote className={cn("font-display whitespace-pre-line text-label text-pretty select-text", item.text.length > 320 ? "text-base" : "text-lg", "leading-relaxed")}>
          <span
            className="rounded-xs [box-decoration-break:clone]"
            style={{ background: `color-mix(in srgb, ${highlightVar(color)} 26%, transparent)` }}
          >
            {item.text}
          </span>
        </blockquote>
        {item.note && <p className="rounded-md bg-fill-quaternary px-3 py-2 text-xs leading-relaxed whitespace-pre-line text-label-secondary select-text">{item.note}</p>}
        <figcaption className="flex items-center gap-3">
          <span aria-hidden className="h-px w-6 shrink-0 bg-separator-strong" />
          <span className="min-w-0 truncate text-xs text-label-secondary">
            {chapterNameOf(item)}
            {showBook && <> · <span className="italic">{item.bookTitle}</span></>}
          </span>
        </figcaption>
        <CardActions onOpen={onOpen} onShare={onShare} />
      </figure>
      <button
        type="button"
        onClick={onDelete}
        title="Remove highlight"
        aria-label="Remove highlight"
        className="focus-ring pressable absolute top-3 right-3 flex size-7 items-center justify-center rounded-full text-label-tertiary opacity-0 group-hover:opacity-100 hover:bg-danger/15 hover:text-danger focus-visible:opacity-100"
      >
        <Trash2 className="size-3.5" strokeWidth={1.75} />
      </button>
    </SpotlightCard>
  );
}
