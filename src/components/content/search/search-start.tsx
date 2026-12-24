"use client";

/** The search page before anything is typed: what you looked for lately, and the kinds on your shelves. */

import { X } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import type { MockItem } from "@/lib/mock-data";
import { bookPlane, useBookColor } from "@/lib/shell/book-color";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";

const MAX_KINDS = 12;

function KindTile({ kind, items }: { kind: string; items: MockItem[] }) {
  const front = items.find((i) => i.cover) ?? items[0];
  const color = useBookColor(front.cover);
  return (
    <button
      type="button"
      onClick={() => navigate({ view: "kind", kind })}
      {...bookPlane(color)}
      className="book-plane focus-ring relative h-24 overflow-hidden rounded-lg px-4 py-3 text-left transition-colors duration-150 hover:bg-book-hover"
    >
      <span className="block max-w-[70%] truncate text-title text-label">{kind}</span>
      <span className="block text-sm text-label">{plural(items.length, "book")}</span>
      <Cover src={front.cover} title={front.title} className="absolute top-4 right-4 w-16 rounded-xs" />
    </button>
  );
}

export function SearchStart({ recent, onSearch, onForget }: { recent: string[]; onSearch: (q: string) => void; onForget: (q: string) => void }) {
  const { items, overview } = useLibrary();
  const kinds = new Map<string, MockItem[]>();
  for (const i of items) for (const g of overview[i.filePath]?.genres ?? []) kinds.set(g, [...(kinds.get(g) ?? []), i]);
  const list = [...kinds].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, MAX_KINDS);
  return (
    <div className="flex flex-col gap-9 pt-7">
      {recent.length > 0 && (
        <section aria-label="Recent searches">
          <h2 className="text-title mb-2 text-label">Recent searches</h2>
          <ul className="-mx-2 max-w-140">
            {recent.map((q) => (
              <li key={q} className="group/r relative">
                <button type="button" onClick={() => onSearch(q)} className="focus-ring flex h-10.5 w-full items-center rounded-md px-2 pr-12 text-left text-base font-medium text-label hover:bg-fill-tertiary">
                  <span className="truncate">{q}</span>
                </button>
                <button type="button" aria-label={`Forget ${q}`} title="Forget" onClick={() => onForget(q)} className="focus-ring absolute top-1.5 right-1.5 grid size-7.5 place-items-center rounded-sm text-label-secondary opacity-0 group-hover/r:opacity-100 hover:text-label focus-visible:opacity-100">
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {list.length > 0 && (
        <section aria-label="Browse by kind">
          <h2 className="text-title mb-3 text-label">Browse by kind</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {list.map(([kind, books]) => <KindTile key={kind} kind={kind} items={books} />)}
          </div>
        </section>
      )}
      {recent.length === 0 && list.length === 0 && (
        <div className="max-w-md">
          <h2 className="text-title text-label">Find any passage you’ve read</h2>
          <p className="mt-2 text-base text-pretty text-label-secondary">Type a word, a name or a “quoted phrase”. Results stop where you stopped reading, so nothing here spoils a book.</p>
        </div>
      )}
    </div>
  );
}
