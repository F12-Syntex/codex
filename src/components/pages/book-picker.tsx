"use client";

/** Which book a page is about: a button with the title that opens a searchable list. */

import * as React from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

/** A long library is searched, not scrolled. */
const MAX_SHOWN = 60;

/** Books read last first, then the rest by title. */
export function useBooksByRecency(): MockItem[] {
  const { items, progress } = useLibrary();
  return React.useMemo(
    () => [...items].sort((a, b) =>
      (progress[b.filePath]?.lastReadAt ?? 0) - (progress[a.filePath]?.lastReadAt ?? 0) || a.title.localeCompare(b.title)),
    [items, progress],
  );
}

interface BookPickerProps {
  /** The chosen book; null shows `allLabel` (or `prompt`). */
  value: string | null;
  prompt?: string;
  onPick: (item: MockItem) => void;
  /** Adds a first row for every book, e.g. "All books". */
  allLabel?: string;
  onPickAll?: () => void;
  className?: string;
}

export function BookPicker({ value, prompt = "Choose a book", onPick, allLabel, onPickAll, className }: BookPickerProps) {
  const { byPath } = useLibrary();
  const books = useBooksByRecency();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const list = React.useRef<HTMLUListElement>(null);
  const q = query.trim().toLowerCase();
  const found = q ? books.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q)) : books;
  const chosen = value ? byPath.get(value) : undefined;

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...(list.current?.querySelectorAll("button") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else if (e.key === "Enter" && at < 0 && rows[0]) {
      e.preventDefault();
      rows[q && allLabel ? Math.min(1, rows.length - 1) : 0].click();
    }
  };

  const row = "focus-ring flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1 text-left transition-colors duration-150 hover:bg-fill-secondary focus-visible:bg-fill-secondary";
  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <Button variant="secondary" className={cn("max-w-72", className)}>
          <span className="truncate">{chosen?.title ?? allLabel ?? prompt}</span>
          <ChevronDown className="size-3.5" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onKeyDown={onKeyDown}
          className="z-50 w-80 rounded-lg border border-separator bg-popover p-2 outline-none data-[state=open]:animate-fade-in"
        >
          <SearchField value={query} onChange={setQuery} placeholder="Find a book" autoFocus />
          <ul ref={list} className="mt-2 max-h-80 overflow-y-auto">
            {allLabel && !q && (
              <li>
                <button type="button" className={row} onClick={() => { onPickAll?.(); change(false); }}>
                  <span className="flex-1 text-sm font-semibold text-label">{allLabel}</span>
                  {!value && <Check className="size-4 text-brand" />}
                </button>
              </li>
            )}
            {found.slice(0, MAX_SHOWN).map((b) => (
              <li key={b.filePath}>
                <button type="button" className={row} onClick={() => { onPick(b); change(false); }}>
                  <Cover src={b.cover} title={b.title} className="w-7 rounded-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-label">{b.title}</span>
                    {b.author && <span className="block truncate text-xs text-label-secondary">{b.author}</span>}
                  </span>
                  {b.filePath === value && <Check className="size-4 shrink-0 text-brand" />}
                </button>
              </li>
            ))}
          </ul>
          {found.length === 0 && <p className="px-2 py-4 text-sm text-label-secondary">No book matches.</p>}
          {found.length > MAX_SHOWN && <p className="px-2 pt-2 text-xs text-label-secondary">Type a title to see the other {found.length - MAX_SHOWN}.</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
