"use client";

import { Badge } from "@/components/ui/badge";
import { Cover } from "@/components/shell/cover";
import type { MockItem } from "@/lib/mock-data";
import { plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import type { TextHit, TextSearchBook } from "@shared/search/types";

function Hit({ hit, active, onOpen }: { hit: TextHit; active: boolean; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-active={active || undefined}
        onClick={onOpen}
        className={cn("focus-ring -mx-3 block w-[calc(100%+24px)] scroll-my-6 rounded-md px-3 py-2 text-left transition-colors duration-150 hover:bg-fill-tertiary", active && "bg-fill-secondary")}
      >
        <span className="block font-book text-lg leading-6.5 text-pretty text-label">
          {hit.snippet.map((p, i) => (p.hit ? <mark key={i} className="bg-transparent font-semibold text-brand">{p.text}</mark> : <span key={i}>{p.text}</span>))}
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-xs text-label-secondary">
          <span className="truncate">{hit.chapterTitle || `Section ${hit.chapterIndex + 1}`}</span>
          {hit.unread && <Badge variant="warning">Ahead of you</Badge>}
        </span>
      </button>
    </li>
  );
}

/** The places in one book: its cover beside the passages. */
export function BookHits({ book, item, all, isActive, onOpen, onShowBook, onShowAll, onShowLess }: {
  book: TextSearchBook;
  item?: MockItem;
  /** Every match, once asked for. */
  all?: TextHit[];
  isActive: (hit: TextHit) => boolean;
  onOpen: (hit: TextHit) => void;
  onShowBook: () => void;
  onShowAll: () => void;
  onShowLess: () => void;
}) {
  const hits = all ?? book.hits;
  const more = book.count - book.hits.length;
  return (
    <section aria-label={book.title} className="grid grid-cols-[200px_minmax(0,1fr)] gap-x-7 border-t border-separator py-4">
      <button type="button" disabled={!item} onClick={onShowBook} className="focus-ring flex items-start gap-3 self-start rounded-md text-left">
        <Cover src={item?.cover ?? ""} title={book.title} className="w-12 rounded-xs" />
        <span className="min-w-0 pt-1.5">
          <span className="line-clamp-3 text-headline text-label">{book.title}</span>
          <span className="block text-xs text-label-secondary tabular-nums">{plural(book.count, "place")}</span>
        </span>
      </button>
      <div>
        <ul className="flex flex-col gap-1">
          {hits.map((hit) => <Hit key={`${hit.chapterId}:${hit.paraId}`} hit={hit} active={isActive(hit)} onOpen={() => onOpen(hit)} />)}
        </ul>
        {(all || more > 0) && (
          <button type="button" onClick={all ? onShowLess : onShowAll} className="focus-ring mt-2 rounded-sm text-sm font-medium text-brand tabular-nums hover:underline">
            {all ? (all.length < book.count ? `Show fewer (these are the first ${all.length})` : "Show fewer") : `Show ${more.toLocaleString("en-US")} more`}
          </button>
        )}
      </div>
    </section>
  );
}
