"use client";

import * as React from "react";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StarRating } from "@/components/ui/star-rating";
import { useShelvesContext } from "@/lib/library/useShelves";
import { LazyCell } from "../lazy-cell";
import { ShelfSelect } from "../shelf-select";

type Which = "finished" | "rated" | "all";

const NONE: Record<Which, string> = {
  finished: "You haven’t finished a book yet. Rate any book under All books.",
  rated: "No ratings yet. Give a book some stars and it shows up here, best first.",
  all: "Your library is empty.",
};

/** Stars and shelves for many books in one go. */
export function RatingsTab() {
  const shelves = useShelvesContext();
  const { showBook, toast } = useLibrary();
  const [which, setWhich] = React.useState<Which>("finished");
  const books = React.useMemo(() => {
    const all = [...(shelves?.books.values() ?? [])].sort((a, b) => a.item.title.localeCompare(b.item.title));
    if (which === "finished") return all.filter((b) => b.facts.shelf === "finished");
    if (which === "rated") return all.filter((b) => b.facts.rating).sort((a, b) => (b.facts.rating ?? 0) - (a.facts.rating ?? 0));
    return all;
  }, [shelves?.books, which]);

  return (
    <>
      <SegmentedControl
        aria-label="Books to rate"
        className="mb-3"
        value={which}
        onValueChange={setWhich}
        options={[{ value: "finished", label: "Finished" }, { value: "rated", label: "Rated" }, { value: "all", label: "All books" }]}
      />
      {books.length === 0 && <p className="py-6 text-base text-label-secondary">{NONE[which]}</p>}
      <ul className="[&>li+li]:border-t [&>li+li]:border-separator">
        {books.map(({ item, facts }, i) => (
          <li key={item.id}>
            <LazyCell index={i} placeholder={<div className="h-18" />}>
              {() => (
                <div className="flex h-18 items-center gap-4">
                  <button type="button" onClick={() => showBook(item)} className="focus-ring flex min-w-0 flex-1 items-center gap-4 rounded-md text-left">
                    <Cover src={item.cover} title={item.title} className="w-9 rounded-xs" />
                    <span className="min-w-0">
                      <span className="block truncate text-headline text-label">{item.title}</span>
                      <span className="block truncate text-xs text-label-secondary">{item.author}</span>
                    </span>
                  </button>
                  <StarRating
                    label={`Rating of ${item.title}`}
                    value={facts.rating}
                    onValueChange={(rating) => void shelves?.setShelf(item.filePath, { rating }).catch(() => toast({ id: "rating", message: "Couldn’t save the rating. Try again.", tone: "danger" }))}
                  />
                  <ShelfSelect item={item} className="w-38" />
                </div>
              )}
            </LazyCell>
          </li>
        ))}
      </ul>
    </>
  );
}
