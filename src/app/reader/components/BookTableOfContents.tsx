"use client";

/** The book's own contents page: its chapters, to click on. */

import { useMemo, useState } from "react";
import type { TocEntry } from "@shared/pipeline/types";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";

interface BookTableOfContentsProps {
  toc: TocEntry[];
  currentChapter: number;
  /** AI chapter titles by index (already lexicon-applied). */
  titles?: Record<number, string>;
  onSelectChapter: (index: number) => void;
}

const TOC_PATTERNS = [
  /^(table\s+of\s+contents|contents|toc)$/i,
];

/** Check if a chapter title looks like a TOC page */
export function isTOCChapter(title: string): boolean {
  const trimmed = title.trim();
  return TOC_PATTERNS.some((p) => p.test(trimmed));
}

export function BookTableOfContents({ toc, currentChapter, titles = {}, onSelectChapter }: BookTableOfContentsProps) {
  const [search, setSearch] = useState("");
  const entries = useMemo(() => toc.map((entry) => ({ ...entry, label: titles[entry.chapterIndex] || entry.label })), [toc, titles]);
  const q = search.trim().toLowerCase();
  const filtered = q ? entries.filter((e) => e.label.toLowerCase().includes(q)) : entries;

  return (
    <div className="mx-auto w-full max-w-2xl pt-8 pb-12">
      <div className="flex items-end justify-between gap-6 px-3 pb-5">
        <h2 className="text-large-title font-display">Contents</h2>
        {entries.length > 10 && (
          <div className="w-60"><SearchField value={search} onChange={setSearch} placeholder="Find a chapter" /></div>
        )}
      </div>
      <ol>
        {filtered.map((entry) => {
          const current = entry.chapterIndex === currentChapter;
          return (
            <li key={`${entry.chapterIndex}:${entry.label}`}>
              <button
                type="button"
                aria-current={current || undefined}
                onClick={() => onSelectChapter(entry.chapterIndex)}
                className={cn("focus-ring flex min-h-11 w-full items-center rounded-md px-3 py-2 text-left text-base transition-colors duration-150 hover:bg-fill-secondary", current ? "font-semibold text-brand" : "text-label")}
              >
                {entry.label}
              </button>
            </li>
          );
        })}
      </ol>
      {filtered.length === 0 && <p className="px-3 text-base text-label-secondary">{q ? "No chapter has that in its title." : "This book lists no chapters."}</p>}
    </div>
  );
}
