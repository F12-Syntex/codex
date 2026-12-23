"use client";

/**
 * Book details: rating, shelf, finish date and collections. Each change saves at once, unlike the
 * title and author fields, which wait for Save.
 */

import * as React from "react";
import { Plus, X } from "lucide-react";
import { SHELVES, shelfOf, viewOf, type Shelf } from "@shared/library/collections";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/menu-select";
import { StarRating } from "@/components/ui/star-rating";
import type { NavView } from "@/components/sidebar/app-sidebar";
import { useShelvesContext } from "@/lib/library/useShelves";
import { AddToCollectionMenu } from "./collection-menus";

const SHELF_LABEL: Record<Shelf, string> = {
  library: "Library", "read-later": "Read Later", reading: "Reading", finished: "Finished", dropped: "Did Not Finish",
};

const pad = (n: number) => String(n).padStart(2, "0");
/** ms → the local calendar day, as `<input type="date">` wants it. */
function toDay(ms: number | undefined): string {
  if (ms === undefined) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Local noon, so the day survives time-zone changes. */
function fromDay(day: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
  // Half-typed years ("0002") reach onChange too.
  if (!m || Number(m[1]) < 1900) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime();
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-10 items-center gap-3 py-1 pr-2 pl-3 text-sm [&+&]:border-t [&+&]:border-separator">
      <dt className="w-20 shrink-0 text-xs text-label-tertiary">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5">{children}</dd>
    </div>
  );
}

export function BookShelfPanel({ filePath, onMove }: { filePath: string; onMove?: (id: number, view: NavView) => void }) {
  const shelves = useShelvesContext();
  const book = shelves?.books.get(filePath);
  const [error, setError] = React.useState(false);
  const [today] = React.useState(() => toDay(Date.now()));
  if (!shelves || !book) return null;

  const { facts, item, section, view } = book;
  const shelf = shelfOf(view);
  const run = (p: Promise<unknown>) => {
    setError(false);
    p.catch(() => setError(true));
  };
  const mine = shelves.collections.filter((c) => c.kind === "manual" && c.filePaths.includes(filePath));

  return (
    <>
      <dl className="mt-3 rounded-lg bg-fill-quaternary hairline">
        <Row label="Your rating">
          <StarRating value={facts.rating} onValueChange={(rating) => run(shelves.setShelf(filePath, { rating }))} />
        </Row>
        <Row label="Shelf">
          <MenuSelect
            label="Shelf"
            variant="ghost"
            value={shelf}
            options={SHELVES.map((s) => ({ value: s, label: SHELF_LABEL[s] }))}
            onValueChange={(s) => { if (s !== shelf) onMove?.(item.id, viewOf(s, section)); }}
          />
        </Row>
        {(shelf === "finished" || facts.finishedAt !== undefined) && (
          <Row label="Finished on">
            {/* Uncontrolled while typing: a controlled date input loses half-typed dates. */}
            <input
              key={facts.finishedAt ?? "none"}
              type="date"
              aria-label="Finished on"
              defaultValue={toDay(facts.finishedAt)}
              max={today}
              onBlur={(e) => {
                const day = e.target.value;
                if (day === toDay(facts.finishedAt)) return;
                const finishedAt = day === "" ? null : fromDay(day);
                if (day !== "" && (finishedAt === null || day > today)) e.target.value = toDay(facts.finishedAt);
                else run(shelves.setShelf(filePath, { finishedAt }));
              }}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              className="focus-ring h-7 rounded-md bg-transparent px-2 text-sm text-label tabular-nums hover:bg-fill-tertiary"
            />
          </Row>
        )}
        <Row label="Collections">
          {mine.map((c) => (
            <span key={c.id} className="inline-flex h-6 max-w-40 items-center rounded-full bg-fill-tertiary pl-2.5 text-xs text-label">
              <span className="truncate">{c.name}</span>
              <button
                type="button"
                aria-label={`Remove from ${c.name}`}
                title={`Remove from ${c.name}`}
                onClick={() => run(shelves.setMembers(c.id, [filePath], false))}
                className="focus-ring mx-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-label-tertiary hover:bg-fill-tertiary hover:text-label"
              >
                <X className="size-3" strokeWidth={2.25} />
              </button>
            </span>
          ))}
          <AddToCollectionMenu filePaths={[filePath]} side="bottom">
            <Button variant="ghost" size="xs">
              <Plus strokeWidth={2} />
              Add
            </Button>
          </AddToCollectionMenu>
        </Row>
      </dl>
      {error && <p role="alert" className="mt-2 text-xs text-danger">That change couldn’t be saved. Try again.</p>}
    </>
  );
}
