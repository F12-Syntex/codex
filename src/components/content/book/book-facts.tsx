"use client";

/** Where you are in the book and what you think of it. Every change saves at once. */

import * as React from "react";
import { StarRating } from "@/components/ui/star-rating";
import { useLibrary } from "@/components/shell/library-context";
import { useShelvesContext } from "@/lib/library/useShelves";
import type { MockItem } from "@/lib/mock-data";
import { placeLabel } from "@/lib/reading-progress";
import { ShelfSelect } from "../shelf-select";
import { fromDay, toDay } from "./day-input";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-label-secondary">{label}</dt>
      {/* One control-high line, so plain values, stars and the shelf menu sit level and clear of the label. */}
      <dd className="mt-1.5 flex min-h-8 items-center text-headline text-label tabular-nums">{children}</dd>
    </div>
  );
}

export function BookFacts({ item, timeLeft, length }: { item: MockItem; timeLeft?: string; length?: string }) {
  const { progress, overview, toast } = useLibrary();
  const shelves = useShelvesContext();
  const facts = shelves?.books.get(item.filePath)?.facts;
  const [today] = React.useState(() => toDay(Date.now()));
  const place = progress[item.filePath];
  const finished = facts?.shelf === "finished";
  const kinds = overview[item.filePath]?.genres?.slice(0, 2).join(", ");
  const where = place && placeLabel(place);

  const set = (patch: Parameters<NonNullable<typeof shelves>["setShelf"]>[1]) =>
    void shelves?.setShelf(item.filePath, patch).catch(() => toast({ id: "shelf", message: "Couldn’t save that. Try again.", tone: "danger" }));

  return (
    <dl className="flex flex-wrap gap-x-9 gap-y-4 border-b border-separator py-5">
      <Fact label="Progress">{finished ? "Finished" : place ? `${Math.round(facts?.progress ?? 0)}%${where ? `, ${where.charAt(0).toLowerCase()}${where.slice(1)}` : ""}` : "Not started"}</Fact>
      {timeLeft && !finished && place && <Fact label="Time left">{timeLeft}</Fact>}
      {length && <Fact label="Length">{length}</Fact>}
      {kinds && <Fact label="Kind">{kinds}</Fact>}
      <Fact label="Your rating"><StarRating className="-ml-0.5" label="Your rating" value={facts?.rating} onValueChange={(rating) => set({ rating })} /></Fact>
      <Fact label="Shelf"><ShelfSelect item={item} /></Fact>
      {(finished || facts?.finishedAt !== undefined) && (
        <Fact label="Finished on">
          {/* Uncontrolled while typing: a controlled date input loses half-typed dates. */}
          <input
            key={facts?.finishedAt ?? "none"}
            type="date"
            aria-label="Finished on"
            defaultValue={toDay(facts?.finishedAt)}
            max={today}
            onBlur={(e) => {
              const day = e.target.value;
              if (day === toDay(facts?.finishedAt)) return;
              const finishedAt = day === "" ? null : fromDay(day);
              if (day !== "" && (finishedAt === null || day > today)) e.target.value = toDay(facts?.finishedAt);
              else set({ finishedAt });
            }}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            className="focus-ring -ml-2 h-8 rounded-md bg-transparent px-2 hover:bg-fill-tertiary"
          />
        </Fact>
      )}
    </dl>
  );
}
