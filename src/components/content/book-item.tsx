"use client";

/** What a click, a right-click and the keyboard do to a book in any layout. */

import * as React from "react";
import { Check, Play } from "@/components/icons";
import { useLibrary } from "@/components/shell/library-context";
import { gridItemProps } from "@/lib/library/useGridNavigation";
import type { Selection } from "@/lib/library/useSelection";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";
import { ItemMenu } from "./item-menu";

export interface BookItemProps {
  item: MockItem;
  index: number;
  selection: Selection;
  className?: string;
  children: React.ReactNode;
}

export function BookItem({ item, index, selection, className, children }: BookItemProps) {
  const { showBook } = useLibrary();
  const selected = selection.ids.has(item.id);
  const onClick = (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || selection.active) selection.toggle(item.id, e.shiftKey);
    else showBook(item);
  };
  return (
    <ItemMenu item={item} selection={selection}>
      <div
        {...gridItemProps(item, index)}
        data-selected={selected || undefined}
        aria-label={`${item.title}, ${item.author}${selected ? ", selected" : ""}`}
        onClick={onClick}
        className={cn("group/book focus-ring scroll-my-6 cursor-pointer rounded-md select-none", className)}
      >
        {children}
      </div>
    </ItemMenu>
  );
}

/** The tick on a picked book, and the empty ring on the others while picking. */
export function SelectMark({ selected, className }: { selected: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-full",
        selected ? "bg-brand text-brand-fg" : "bg-canvas shadow-[inset_0_0_0_1.5px_var(--separator-strong)]",
        className,
      )}
    >
      {selected && <Check className="size-3.5" />}
    </span>
  );
}

/** Appears on a cover under the pointer: straight into the book. */
export function ReadButton({ item, className }: { item: MockItem; className?: string }) {
  const { read, progress } = useLibrary();
  const label = progress[item.filePath] ? `Continue reading ${item.title}` : `Read ${item.title}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => { e.stopPropagation(); read(item); }}
      className={cn(
        "focus-ring absolute grid place-items-center rounded-full bg-brand text-brand-fg opacity-0 transition-opacity duration-150 group-hover/book:opacity-100 focus-visible:opacity-100",
        className,
      )}
    >
      <Play className="size-2/5" />
    </button>
  );
}
