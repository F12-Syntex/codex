"use client";

import { MenuSelect } from "@/components/ui/menu-select";
import { useLibrary } from "@/components/shell/library-context";
import type { MockItem } from "@/lib/mock-data";
import { BOOK_SHELVES } from "@/lib/shell/nav";

/** Which shelf a book is on, and moving it. */
export function ShelfSelect({ item, className }: { item: MockItem; className?: string }) {
  const { move } = useLibrary();
  return (
    <MenuSelect
      label={`Shelf of ${item.title}`}
      value={BOOK_SHELVES.some((s) => s.id === item.view) ? item.view : "bookshelf"}
      options={BOOK_SHELVES.map((s) => ({ value: s.id, label: s.label }))}
      onValueChange={(v) => v !== item.view && move(item.id, v)}
      className={className}
    />
  );
}
