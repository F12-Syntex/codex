"use client";

/**
 * Find in this book: results in the sleeve, grouped by chapter, below the search field. Matches past
 * the reading position stay hidden (only their number is shown) until the reader asks for them.
 */

import { useEffect, useRef } from "react";
import { CaseSensitive, ChevronDown, ChevronUp, History, WholeWord } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FindState } from "../../hooks/useFindInBook";

const n = (x: number) => x.toLocaleString();
const plural = (x: number, one: string) => `${n(x)} ${x === 1 ? one : `${one}${one.endsWith("ch") ? "es" : "s"}`}`;
const row = "w-full rounded-md px-3 text-left -outline-offset-2 transition-colors duration-150 hover:bg-book-hover focus-visible:outline-2 focus-visible:outline-label";

function Toggle({ on, onChange, label, children }: { on: boolean; onChange: (on: boolean) => void; label: string; children: React.ReactNode }) {
  return (
    <Button variant="ghost" size="icon-xs" aria-pressed={on} aria-label={label} title={label} onClick={() => onChange(!on)} className={cn(on && "bg-label text-canvas hover:bg-label hover:text-canvas")}>
      {children}
    </Button>
  );
}

export function FindResults({ find, titleOf }: { find: FindState; titleOf: (chapterIndex: number) => string }) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const { result, active, step } = find;
  const hasQuery = find.query.trim() !== "";
  const total = result?.total ?? 0;
  const ahead = result?.aheadCount ?? 0;

  // Keep the selected match in view while stepping with the keyboard.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const status = !hasQuery ? "Whole book"
    : find.failed ? "Search didn’t work. Try again."
    : !result ? "Searching"
    : find.position > 0 ? `${n(find.position)} of ${n(total)}`
    : total === 0 ? "No matches so far"
    : plural(total, "match");

  return (
    <div data-find-panel className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-0.5 pr-4 pb-2 pl-5">
        <span aria-live="polite" className="min-w-0 flex-1 truncate text-xs text-label-secondary tabular-nums">{status}</span>
        <Toggle on={find.matchCase} onChange={find.setMatchCase} label="Match capitals"><CaseSensitive /></Toggle>
        <Toggle on={find.wholeWord} onChange={find.setWholeWord} label="Whole words only"><WholeWord /></Toggle>
        <Button variant="ghost" size="icon-xs" disabled={total === 0} onClick={() => step(-1)} aria-label="Previous match" title="Previous match (Shift+Enter)"><ChevronUp /></Button>
        <Button variant="ghost" size="icon-xs" disabled={total === 0} onClick={() => step(1)} aria-label="Next match" title="Next match (Enter)"><ChevronDown /></Button>
      </div>

      <div className={cn("min-h-0 flex-1 overflow-y-auto px-2 pb-3 transition-opacity duration-150", find.searching && result && "opacity-70")}>
        {!hasQuery && (find.recent.length > 0 ? (
          <>
            <div className="flex items-center justify-between pt-1 pr-1 pl-3">
              <h3 className="text-section">Recent</h3>
              <Button variant="ghost" size="xs" onClick={find.clearRecent}>Clear</Button>
            </div>
            {find.recent.map((q) => (
              <button key={q} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => find.setQuery(q)} className={cn(row, "flex h-9 items-center gap-2.5 text-sm font-medium")}>
                <History className="size-4 shrink-0 text-label-secondary" aria-hidden />
                <span className="truncate">{q}</span>
              </button>
            ))}
          </>
        ) : (
          <p className="px-3 pt-1 text-sm text-balance text-label-secondary">Finds exact words. Accents and curly quotes don’t matter.</p>
        ))}

        {hasQuery && result?.groups.map((g) => (
          <section key={g.chapterIndex} className="[contain-intrinsic-size:auto_12rem] [content-visibility:auto]">
            <h3 className="flex items-baseline gap-2 px-3 pt-2.5 pb-1 text-sm font-bold">
              <span className="min-w-0 flex-1 truncate" title={titleOf(g.chapterIndex)}>{titleOf(g.chapterIndex)}</span>
              <span className="text-xs font-medium text-label-secondary tabular-nums">{n(g.count)}</span>
            </h3>
            {g.hits.length === 0 && (
              <button type="button" onClick={() => void find.loadGroup(g.chapterIndex)} className={cn(row, "h-8 text-sm font-medium underline underline-offset-2")}>
                Show {plural(g.count, "match")}
              </button>
            )}
            {g.hits.map((h, k) => {
              const on = active?.chapterIndex === g.chapterIndex && active.k === k;
              return (
                <button
                  key={`${h.paraId}:${h.nth}`}
                  ref={on ? activeRef : undefined}
                  type="button"
                  data-find-hit
                  aria-current={on || undefined}
                  onClick={() => void find.select(g.chapterIndex, k)}
                  className={cn(row, "block py-1.5", on && "bg-book-active hover:bg-book-active")}
                >
                  <span className="line-clamp-2 text-sm text-label-secondary">
                    {h.before}<mark className="bg-transparent font-bold text-label">{h.match}</mark>{h.after}
                  </span>
                </button>
              );
            })}
          </section>
        ))}

        {hasQuery && result && total === 0 && (
          <p className="px-3 pt-1 text-sm text-balance text-label-secondary">
            {ahead > 0 ? "Nothing up to where you are in the book."
              : find.matchCase || find.wholeWord ? "Try again without matching capitals or whole words."
              : `“${find.query.trim()}” isn’t in this book.`}
          </p>
        )}
      </div>

      {hasQuery && ahead > 0 && (
        <div className="flex shrink-0 items-center gap-3 border-t border-separator px-5 py-3">
          <p className="min-w-0 flex-1 text-xs text-label-secondary">
            <span className="block text-sm font-semibold text-label">{plural(ahead, "match")} further on</span>
            Hidden so nothing is spoiled
          </p>
          <Button variant="secondary" size="xs" onClick={find.showAhead}>Show</Button>
        </div>
      )}
    </div>
  );
}
