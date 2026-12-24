"use client";

/**
 * Find in book: a reader panel with live results grouped by chapter. Matches past the reading
 * position stay hidden (only their number is shown) until the reader asks for them.
 */

import { useCallback, useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CaseSensitive, ChevronDown, ChevronUp, EyeOff, History, WholeWord } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";
import { PANEL_SPRING, PanelHeader, READER_PANEL, stopNavKeys } from "../chrome";
import type { FindState } from "../../hooks/useFindInBook";

interface FindPanelProps {
  find: FindState;
  /** Display title of a chapter. */
  titleOf: (chapterIndex: number) => string;
  /** Changes when Ctrl+F is pressed again: focus and select the field. */
  focusKey: number;
  /** Window edge it is docked to. */
  side: "left" | "right";
  onClose: () => void;
}

const n = (x: number) => x.toLocaleString();
const plural = (x: number, one: string) => `${n(x)} ${x === 1 ? one : `${one}${one.endsWith("ch") ? "es" : "s"}`}`;

function Toggle({ on, onChange, label, children }: { on: boolean; onChange: (on: boolean) => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={cn(
        "focus-ring pressable inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors duration-150 [&_svg]:size-4",
        on ? "bg-brand/15 text-brand" : "bg-fill-tertiary text-label-secondary hover:bg-fill-secondary hover:text-label",
      )}
    >
      {children}
      {label}
    </button>
  );
}

export function FindPanel({ find, titleOf, focusKey, side, onClose }: FindPanelProps) {
  const reduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const { result, active, step } = find;
  const hasQuery = find.query.trim() !== "";
  const total = result?.total ?? 0;
  const ahead = result?.aheadCount ?? 0;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusKey]);

  // Keep the selected match in view while stepping with the keyboard.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDownCapture = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Enter" && e.target === inputRef.current && !e.nativeEvent.isComposing) {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    }
  }, [onClose, step]);

  const status = !hasQuery ? "Search the whole book"
    : find.failed ? "Search didn’t work. Try again."
    : !result ? "Searching…"
    : total === 0 ? "No matches so far"
    : `${plural(total, "match")} in ${plural(result.groups.length, "chapter")}`;

  return (
    <motion.div
      layout={reduceMotion ? false : "position"}
      role="search"
      aria-label="Find in book"
      initial={reduceMotion ? false : { opacity: 0, x: -20, scale: 0.98, filter: "blur(4px)" }}
      animate={{ opacity: 1, x: 0, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
      exit={{ opacity: 0, x: -14, scale: 0.98, filter: "blur(2px)", transition: { duration: 0.16 } }}
      transition={reduceMotion ? { duration: 0 } : PANEL_SPRING}
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={stopNavKeys}
      className={cn(READER_PANEL, "absolute top-15 bottom-17", side === "left" ? "left-3 origin-left" : "right-3 origin-right")}
      data-find-panel
    >
      <PanelHeader title="Find in book" subtitle={<span aria-live="polite">{status}</span>} onClose={onClose} closeLabel="Close find" />

      <div className="shrink-0 space-y-2.5 px-4 pb-3">
        <SearchField ref={inputRef} value={find.query} onChange={find.setQuery} placeholder="Word or phrase" />
        <div className="flex items-center gap-1.5">
          <Toggle on={find.matchCase} onChange={find.setMatchCase} label="Case"><CaseSensitive strokeWidth={1.75} aria-hidden /></Toggle>
          <Toggle on={find.wholeWord} onChange={find.setWholeWord} label="Whole word"><WholeWord strokeWidth={1.75} aria-hidden /></Toggle>
          <span className="ml-auto text-2xs tabular-nums text-label-secondary">{find.position > 0 && `${n(find.position)} of ${n(total)}`}</span>
          <div className="flex">
            <Button variant="ghost" size="icon-xs" disabled={total === 0} onClick={() => step(-1)} aria-label="Previous match" title="Previous match (Shift+Enter)"><ChevronUp /></Button>
            <Button variant="ghost" size="icon-xs" disabled={total === 0} onClick={() => step(1)} aria-label="Next match" title="Next match (Enter)"><ChevronDown /></Button>
          </div>
        </div>
      </div>

      <div className="mx-4 h-px shrink-0 bg-separator" />

      <div className={cn("min-h-0 flex-1 overflow-y-auto transition-opacity duration-150", find.searching && result && "opacity-60")}>
        {!hasQuery ? (
          <Recent items={find.recent} onPick={(q) => { find.setQuery(q); inputRef.current?.focus(); }} onClear={find.clearRecent} />
        ) : (
          <>
            {result?.groups.map((g) => (
              <section key={g.chapterIndex} className="px-2 pt-2 [content-visibility:auto] [contain-intrinsic-size:auto_12rem]">
                <h3 className="flex items-baseline gap-2 px-2.5 py-1 text-xs font-medium text-label-secondary">
                  <span className="min-w-0 flex-1 truncate" title={titleOf(g.chapterIndex)}>{titleOf(g.chapterIndex)}</span>
                  <span className="text-2xs tabular-nums">{n(g.count)}</span>
                </h3>
                {g.hits.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void find.loadGroup(g.chapterIndex)}
                    className="focus-ring pressable w-full rounded-md px-2.5 py-1.5 text-left text-xs text-brand hover:bg-fill-tertiary"
                  >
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
                      className={cn(
                        "focus-ring block w-full rounded-md px-2.5 py-1.5 text-left transition-colors duration-150",
                        on ? "bg-fill-secondary" : "hover:bg-fill-tertiary",
                      )}
                    >
                      <span className="line-clamp-2 text-xs leading-relaxed text-label-secondary">
                        {h.before}
                        <mark className="rounded-xs bg-brand/15 px-0.5 font-semibold text-label">{h.match}</mark>
                        {h.after}
                      </span>
                    </button>
                  );
                })}
              </section>
            ))}
            {result && total === 0 && ahead > 0 && (
              <p className="px-6 py-12 text-center text-xs text-label-secondary">Nothing up to where you are in the book.</p>
            )}
            {result && total === 0 && ahead === 0 && (
              <div className="px-6 py-12 text-center">
                <p className="text-headline text-label">No matches</p>
                <p className="mt-1 text-xs text-label-secondary">
                  {find.matchCase || find.wholeWord ? "Try again with Case and Whole word off." : `“${find.query.trim()}” isn’t in this book.`}
                </p>
              </div>
            )}
            <div className="h-2" />
          </>
        )}
      </div>

      {hasQuery && ahead > 0 && (
        <div className="flex shrink-0 items-center gap-2.5 border-t border-separator px-4 py-3">
          <EyeOff className="size-4 shrink-0 text-label-tertiary" strokeWidth={1.75} aria-hidden />
          <p className="min-w-0 flex-1 text-xs text-label-secondary">
            <span className="font-medium text-label">{plural(ahead, "match")} further ahead</span>
            <br />Hidden, as they may be spoilers
          </p>
          <Button variant="secondary" size="sm" onClick={find.showAhead}>Show</Button>
        </div>
      )}
    </motion.div>
  );
}

function Recent({ items, onPick, onClear }: { items: string[]; onPick: (q: string) => void; onClear: () => void }) {
  if (items.length === 0) {
    return <p className="px-6 py-10 text-center text-xs text-label-secondary">Finds exact words. Accents and curly quotes don’t matter.</p>;
  }
  return (
    <div className="p-2">
      <div className="flex items-center justify-between py-1 pr-1 pl-2.5">
        <h3 className="text-xs font-medium text-label-secondary">Recent searches</h3>
        <Button variant="ghost" size="xs" onClick={onClear}>Clear</Button>
      </div>
      {items.map((q) => (
        <button
          key={q}
          type="button"
          onClick={() => onPick(q)}
          className="focus-ring flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-label transition-colors duration-150 hover:bg-fill-tertiary"
        >
          <History className="size-4 shrink-0 text-label-tertiary" strokeWidth={1.75} aria-hidden />
          <span className="truncate">{q}</span>
        </button>
      ))}
    </div>
  );
}
