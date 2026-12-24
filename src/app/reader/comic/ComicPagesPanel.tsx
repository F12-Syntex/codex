"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Bookmark, LayoutGrid, X } from "@/components/icons";
import type { ComicPageInfo, ComicSection } from "@shared/comic/types";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useClickOutside } from "@/hooks/useClickOutside";
import { cn } from "@/lib/utils";
import { PANEL_SPRING, PanelHeader, READER_PANEL, stopNavKeys } from "../components/chrome";
import type { ComicBookmark } from "./use-comic-bookmarks";

interface ComicPagesPanelProps {
  pages: ComicPageInfo[];
  sections: ComicSection[];
  /** Pages on screen. */
  current: number[];
  bookmarks: ComicBookmark[];
  onSelect: (page: number) => void;
  onDeleteBookmark: (id: number) => void;
  onClose: () => void;
}

export function ComicPagesPanel({ pages, sections, current, bookmarks, onSelect, onDeleteBookmark, onClose }: ComicPagesPanelProps) {
  const reduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<"pages" | "bookmarks">("pages");
  useClickOutside(ref, onClose, "[data-reader-header]");

  // Open at the current page.
  useEffect(() => {
    if (tab === "pages") listRef.current?.querySelector("[data-current-page]")?.scrollIntoView({ block: "center" });
  }, [tab]);

  const thumb = (i: number) => {
    const on = current.includes(i);
    return (
      <button
        key={i}
        type="button"
        onClick={() => onSelect(i)}
        aria-label={`Page ${i + 1}`}
        aria-current={on ? "page" : undefined}
        data-current-page={on || undefined}
        className="focus-ring pressable flex flex-col items-center gap-1 rounded-sm"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pages[i].url} alt="" loading="lazy" decoding="async" draggable={false}
          className={cn("aspect-[2/3] w-full rounded-sm bg-fill-quaternary object-cover object-top", on ? "ring-2 ring-brand" : "hairline")} />
        <span className={cn("text-2xs tabular-nums", on ? "font-medium text-brand" : "text-label-secondary")}>{i + 1}</span>
      </button>
    );
  };

  return (
    <motion.div
      ref={ref}
      initial={reduceMotion ? false : { opacity: 0, x: -20, scale: 0.98 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -14, scale: 0.98, transition: { duration: 0.16 } }}
      transition={PANEL_SPRING}
      onKeyDown={stopNavKeys}
      className={cn(READER_PANEL, "absolute top-15 bottom-17 left-3 origin-left")}
    >
      <PanelHeader title="Pages" subtitle={`${pages.length} pages`} onClose={onClose} closeLabel="Close pages" />
      <div className="px-4 pb-3">
        <SegmentedControl
          fill size="sm" value={tab} onValueChange={setTab}
          options={[
            { value: "pages", label: "Pages", icon: <LayoutGrid strokeWidth={1.75} /> },
            { value: "bookmarks", label: "Bookmarks", icon: <Bookmark strokeWidth={1.75} />, badge: bookmarks.length || undefined },
          ]}
        />
      </div>
      <div className="mx-4 h-px shrink-0 bg-separator" />
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === "pages" ? (
          <div className="space-y-5">
            {sections.map((s) => (
              <section key={s.start} style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${Math.ceil(s.count / 3) * 156}px` }}>
                {sections.length > 1 && <h3 className="mb-2 truncate text-headline text-label" title={s.title}>{s.title}</h3>}
                <div className="grid grid-cols-3 gap-2 p-0.5">{Array.from({ length: s.count }, (_, k) => thumb(s.start + k))}</div>
              </section>
            ))}
          </div>
        ) : bookmarks.length === 0 ? (
          <p className="py-10 text-center text-sm text-label-secondary">No bookmarks yet. Press B on any page.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 p-0.5">
            {bookmarks.map((b) => (
              <div key={b.id} className="group relative">
                {thumb(b.page)}
                <button type="button" onClick={() => onDeleteBookmark(b.id)} aria-label={`Delete bookmark on page ${b.page + 1}`}
                  className="focus-ring absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-elevated text-label opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100">
                  <X className="size-3.5" strokeWidth={2} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
