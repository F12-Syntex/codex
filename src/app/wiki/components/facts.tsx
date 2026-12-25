"use client";

/** What the book has said about an entry so far, in the order it was learned. */

import * as React from "react";
import type { EntityDetail } from "@shared/knowledge/types";
import { Quote as QuoteIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/menu-select";
import { LinkedText } from "./linked-text";
import { useWiki } from "./wiki-context";

const COLLAPSED = 8;
const ALL = "all";
/** "first_appearance" → "First appearance". */
const words = (s: string) => {
  const t = s.replace(/_/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function Fact({ detail, self }: { detail: EntityDetail; self: string }) {
  const { chapter, chapterNo, openPassage } = useWiki();
  const [open, setOpen] = React.useState(false);
  const { source, paraId } = detail;
  return (
    <li className="py-3">
      <div className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-baseline gap-3.5">
        <span className="text-center text-base text-label-secondary tabular-nums">{chapterNo(detail.chapter) ?? ""}</span>
        <p className="text-base text-pretty text-label select-text">
          <LinkedText text={detail.content} self={self} />
          {source && (
            <button
              type="button"
              aria-expanded={open}
              aria-label={open ? "Hide the passage" : "Show the passage"}
              title={open ? "Hide the passage" : "Show the passage"}
              onClick={() => setOpen((v) => !v)}
              className="focus-ring ml-1.5 inline-grid size-5 place-items-center rounded-sm align-text-bottom text-label-tertiary hover:text-label"
            >
              <QuoteIcon className="size-3.5" />
            </button>
          )}
        </p>
        <span className="hidden max-w-60 truncate text-sm text-label-secondary @xl:block">{chapter(detail.chapter)?.title}</span>
      </div>
      {open && source && (
        <blockquote className="mt-2 ml-9.5 max-w-xl">
          <p className="font-book text-lg text-pretty text-label select-text">{source}</p>
          {paraId && <Button variant="link" size="sm" className="mt-1 h-auto px-0" onClick={() => openPassage(detail.chapter, paraId)}>Open in the book</Button>}
        </blockquote>
      )}
    </li>
  );
}

/** `details` are the current ones; what has been replaced since is in `OldFacts`. */
export function Facts({ details, self }: { details: EntityDetail[]; self: string }) {
  const [category, setCategory] = React.useState(ALL);
  const [all, setAll] = React.useState(false);
  const categories = [...new Set(details.map((d) => d.category || "info"))];
  const chosen = categories.includes(category) ? category : ALL;
  const mine = chosen === ALL ? details : details.filter((d) => (d.category || "info") === chosen);
  // Too many: keep the most important ones, still told in order.
  const shown = (all ? [...mine] : [...mine].sort((a, b) => (b.relevance ?? 3) - (a.relevance ?? 3)).slice(0, COLLAPSED))
    .sort((a, b) => a.chapter - b.chapter);
  return (
    <section>
      <div className="flex min-h-8 items-center justify-between gap-4">
        <h2 className="text-title text-label">What you know</h2>
        {categories.length > 1 && (
          <MenuSelect
            label="Kind of fact"
            value={chosen}
            onValueChange={setCategory}
            options={[{ value: ALL, label: "Everything" }, ...categories.map((c) => ({ value: c, label: words(c) }))]}
          />
        )}
      </div>
      <ul className="mt-1">{shown.map((d, i) => <Fact key={`${d.chapter}:${d.category}:${i}:${d.content}`} detail={d} self={self} />)}</ul>
      {mine.length > COLLAPSED && (
        <Button variant="ghost" size="sm" className="-ml-3.5" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${mine.length}`}</Button>
      )}
    </section>
  );
}

/** What stopped being true, or was never important. */
export function OldFacts({ details }: { details: EntityDetail[] }) {
  const { chapterNo } = useWiki();
  return (
    <ul>
      {[...details].sort((a, b) => a.chapter - b.chapter).map((d, i) => (
        <li key={i} className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-baseline gap-3.5 py-2">
          <span className="text-center text-sm text-label-secondary tabular-nums">{chapterNo(d.chapter) ?? ""}</span>
          <p className="text-sm text-label-secondary select-text">{d.content}</p>
          <span className="text-xs text-label-secondary">{d.superseded ? "No longer true" : "Minor"}</span>
        </li>
      ))}
    </ul>
  );
}
