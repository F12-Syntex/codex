"use client";

import { MoreHorizontal, Pencil, Plus, Trash2 } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { describeRules } from "@/lib/library/describe-rules";
import { useShelvesContext } from "@/lib/library/useShelves";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";
import type { Collection } from "@shared/library/collections";
import { SeriesReview } from "./series-review";

/** Three covers side by side, each partly behind the one before it. */
function Fan({ items }: { items: MockItem[] }) {
  if (items.length === 0) return <span className="grid h-24 w-16 place-items-center rounded-xs border border-dashed border-separator-strong" />;
  return (
    <span className="flex h-24">
      {items.slice(0, 3).map((i, n) => (
        <span key={i.id} className="-ml-6 block first:ml-0" style={{ zIndex: 3 - n }}>
          <Cover src={i.cover} title={i.title} className="w-16 rounded-xs" />
        </span>
      ))}
    </span>
  );
}

function CollectionCard({ collection, items, onEdit, onDelete }: { collection: Collection; items: MockItem[]; onEdit: () => void; onDelete: () => void }) {
  const smart = collection.kind === "smart";
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => navigate({ view: "collection", collectionId: collection.id })}
        className="focus-ring block h-full w-full rounded-xl bg-fill-tertiary p-4 text-left transition-colors duration-150 hover:bg-fill-secondary"
      >
        <Fan items={items} />
        <span title={collection.name} className="mt-3 block truncate text-headline text-label">{collection.name}</span>
        <span className="line-clamp-2 text-xs text-label-secondary">{plural(items.length, "book")}{smart ? `. ${describeRules(collection)}` : ""}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label={`More for ${collection.name}`} title="More"><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onEdit}><Pencil />{smart ? "Edit rules…" : "Rename…"}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={onDelete}><Trash2 />Delete collection…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function CollectionsTab() {
  const shelves = useShelvesContext();
  if (!shelves) return null;
  return (
    <div className="flex flex-col gap-9">
      <section aria-label="Your collections">
        <div className="mb-3 flex items-center justify-between gap-4">
          <p className="text-base text-label-secondary">Pick the books yourself, or set rules and let a collection fill itself.</p>
          <Button variant="secondary" size="sm" onClick={() => shelves.openEditor({})}><Plus />New collection</Button>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {shelves.collections.map((c) => (
            <CollectionCard key={c.id} collection={c} items={shelves.itemsOf(c.id)} onEdit={() => shelves.openEditor({ collection: c })} onDelete={() => shelves.askDelete(c)} />
          ))}
        </div>
        {shelves.collections.length === 0 && <p className="text-base text-label">You have no collections yet.</p>}
      </section>
      <SeriesReview />
    </div>
  );
}
