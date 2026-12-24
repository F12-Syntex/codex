"use client";

/** Books you have started, last read first, in a row that scrolls sideways past the page edge. */

import * as React from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { useTimeLeft } from "@/lib/library/useTimeLeft";
import type { MockItem } from "@/lib/mock-data";
import { placeLabel } from "@/lib/reading-progress";
import { ReadButton } from "../book-item";
import { ItemMenu } from "../item-menu";

/** Which way the row can still move, and paging by most of its width. */
function useRowScroll() {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edge, setEdge] = React.useState({ start: true, end: true });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = { start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 };
      setEdge((cur) => (cur.start === next.start && cur.end === next.end ? cur : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);
  const page = (dir: 1 | -1) => {
    const el = ref.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: reduce ? "auto" : "smooth" });
  };
  return { ref, edge, page };
}

export function KeepReading({ items }: { items: MockItem[] }) {
  const { progress, showBook } = useLibrary();
  const { ref, edge, page } = useRowScroll();
  const left = useTimeLeft(items.slice(0, 12).map((i) => i.filePath), progress);
  return (
    <section aria-label="Keep reading" className="mt-9">
      <div className="mb-3 flex h-8 items-center gap-1">
        <h2 className="text-title flex-1 text-label">Keep reading</h2>
        {!(edge.start && edge.end) && (
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Earlier books" title="Earlier books" disabled={edge.start} onClick={() => page(-1)}><ChevronLeft /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="More books" title="More books" disabled={edge.end} onClick={() => page(1)}><ChevronRight /></Button>
          </>
        )}
      </div>
      {/* Inner padding keeps the focus rings inside the clip. */}
      <div ref={ref} className="scrollbar-none -mx-8 flex snap-x scroll-px-8 gap-4.5 overflow-x-auto px-8 py-1">
        {items.map((item) => {
          const time = left.get(item.filePath);
          const place = progress[item.filePath];
          return (
            <ItemMenu key={item.id} item={item}>
              <div className="group/book relative w-37 shrink-0 snap-start">
                <button type="button" onClick={() => showBook(item)} title={item.title} className="focus-ring block w-full rounded-md text-left">
                  <Cover src={item.cover} title={item.title} className="w-full transition-[filter] duration-150 group-hover/book:brightness-[.72]" />
                  <span className="mt-2.5 block truncate text-headline text-label">{item.title}</span>
                  <span className="block truncate text-xs text-label-secondary tabular-nums">{time ? `${time} left` : (place && placeLabel(place)) ?? item.author}</span>
                </button>
                {/* A 2:3 cover 148px wide is 222px high. */}
                <ReadButton item={item} className="top-[172px] right-2.5 size-10" />
              </div>
            </ItemMenu>
          );
        })}
      </div>
    </section>
  );
}
