"use client";

/** The shelf put together by author or by series; a group opens in place. */

import * as React from "react";
import { ChevronLeft } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import type { Selection } from "@/lib/library/useSelection";
import type { MockItem } from "@/lib/mock-data";
import { plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import { BookGrid, coverGrid } from "./book-grid";

/** Up to three covers, the first in front, the others a step behind it. As tall as the front one, which is 82% wide. */
function CoverStack({ items }: { items: MockItem[] }) {
  const [front, ...behind] = items.slice(0, 3);
  return (
    <span className="relative block aspect-[100/123] w-full">
      {behind.reverse().map((item, i) => {
        const back = behind.length - i;
        return (
          <span key={item.id} className="absolute bottom-0 block w-[82%]" style={{ left: `${back * 9}%`, transform: `scale(${1 - back * 0.07})`, transformOrigin: "bottom right" }}>
            <Cover src={item.cover} title={item.title} className="w-full brightness-90" />
          </span>
        );
      })}
      <span className="absolute bottom-0 left-0 block w-[82%]"><Cover src={front.cover} title={front.title} className="w-full" /></span>
    </span>
  );
}

export function BookGroups({ items, by, selection, percentOf, format, onDetectSeries }: {
  items: MockItem[];
  by: "author" | "series";
  selection: Selection;
  percentOf: (item: MockItem) => number | null;
  format: boolean;
  onDetectSeries?: () => void;
}) {
  const { overview } = useLibrary();
  const [open, setOpen] = React.useState<string | null>(null);
  const series = by === "series";

  /** Named groups A to Z; volumes in order. `loose`: books that belong to no series. */
  const { groups, loose } = React.useMemo(() => {
    const map = new Map<string, MockItem[]>();
    const rest: MockItem[] = [];
    for (const item of items) {
      const key = series ? overview[item.filePath]?.series?.name : item.author || "Unknown author";
      if (!key) rest.push(item);
      else map.set(key, [...(map.get(key) ?? []), item]);
    }
    if (series) {
      const vol = (i: MockItem) => overview[i.filePath]?.series?.number ?? Infinity;
      for (const list of map.values()) list.sort((a, b) => vol(a) - vol(b) || a.title.localeCompare(b.title));
    }
    return { groups: [...map].sort((a, b) => a[0].localeCompare(b[0])), loose: rest };
  }, [items, series, overview]);

  const volume = (item: MockItem) => {
    const n = overview[item.filePath]?.series?.number;
    return series && n != null ? `Volume ${n}` : undefined;
  };
  const shared = { selection, percentOf, format, large: true };

  const inside = open === null ? undefined : groups.find(([name]) => name === open)?.[1];
  if (inside) {
    return (
      <>
        <div className="mb-5 flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" className="-ml-2" aria-label={series ? "Back to all series" : "Back to all authors"} title="Back" onClick={() => setOpen(null)}>
            <ChevronLeft />
          </Button>
          <h2 className="text-title min-w-0 truncate text-label">{open}</h2>
        </div>
        <BookGrid items={inside} noteOf={volume} {...shared} />
      </>
    );
  }

  return (
    <>
      {series && groups.length === 0 && onDetectSeries && (
        <div className="mb-7 flex items-center gap-4 rounded-lg bg-fill-tertiary px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-headline text-label">No series yet</p>
            <p className="text-sm text-label-secondary">Codex can find volumes that belong together from their titles and file names. You check them first.</p>
          </div>
          <Button size="sm" onClick={onDetectSeries}>Find series</Button>
        </div>
      )}
      {groups.length > 0 && (
        <div className={coverGrid(true)}>
          {groups.map(([name, list]) => (
            <button key={name} type="button" data-grid-item="" onClick={() => setOpen(name)} className="group/set focus-ring block rounded-md text-left">
              <CoverStack items={list} />
              <span title={name} className="mt-2.5 block truncate text-headline text-label group-hover/set:underline">{name}</span>
              <span className="block text-xs text-label-secondary">{plural(list.length, series ? "volume" : "book")}</span>
            </button>
          ))}
        </div>
      )}
      {loose.length > 0 && (
        <section className={cn(groups.length > 0 && "mt-9")}>
          {groups.length > 0 && <h2 className="text-title mb-4 text-label">Not in a series</h2>}
          <BookGrid items={loose} startIndex={groups.length} {...shared} />
        </section>
      )}
    </>
  );
}
