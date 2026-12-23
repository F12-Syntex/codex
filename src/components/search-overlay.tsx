"use client";

/**
 * SearchOverlay — the Ctrl+K palette: find a book or run a command.
 *
 * Adapted from 21st.dev "Apple Spotlight" (samitkapoor, id 9513 — the big
 * pill field that morphs into a results sheet, blur-in placeholder) and
 * "Command Palette" (ebnsina, id 44074 — grouped results, a single highlight
 * that glides between options, pointer-follows-highlight, Kbd footer).
 *
 * Matching and ranking live in `@shared/library/palette`; commands come from
 * `usePaletteActions`. Tab (or the button on a row) opens a book's own actions.
 */

import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, useId } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useIsPresent, useReducedMotion, type HTMLMotionProps } from "motion/react";
import { Search, CornerDownLeft, BookOpen, Check, ChevronLeft, MoreHorizontal } from "lucide-react";
import type { MockItem, LibraryData } from "@/lib/mock-data";
import { actionTitle, type PaletteAction } from "@/lib/library/palette-actions";
import { Kbd, Keys } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { rank, recencyBoost, type MatchRange } from "@shared/library/palette";

interface SearchOverlayProps {
  open: boolean;
  onClose: () => void;
  bookData: LibraryData;
  comicData: LibraryData;
  onOpenItem: (item: MockItem) => void;
  actions: PaletteAction[];
  bookActions: (item: MockItem) => PaletteAction[];
  /** Epoch ms a book was last read, for "Recently read" and ranking. */
  lastRead: (item: MockItem) => number | undefined;
}

type Row =
  | { kind: "book"; key: string; item: MockItem; ranges: MatchRange[][] }
  | { kind: "action"; key: string; action: PaletteAction; title: string; ranges: MatchRange[][] };

interface RowGroup {
  label: string;
  /** Matches found, when more than the rows listed. */
  total: number;
  rows: Row[];
  score: number;
}

const RECENT_LIMIT = 5;
const BOOK_LIMIT = 30;
const ACTION_LIMIT = 8;

const all = (data: LibraryData): MockItem[] => Object.values(data).flatMap((l) => l ?? []);
const bookFields = (i: MockItem) => [{ text: i.title }, { text: i.author, weight: 0.8 }];

function buildGroups(query: string, books: MockItem[], comics: MockItem[], actions: PaletteAction[], lastRead: SearchOverlayProps["lastRead"], now: number): RowGroup[] {
  // ">" lists commands only.
  const onlyActions = query.trimStart().startsWith(">");
  const q = (onlyActions ? query.trimStart().slice(1) : query).trim();
  const actionRow = (action: PaletteAction, ranges: MatchRange[][] = []): Row => ({ kind: "action", key: `a:${action.id}`, action, title: actionTitle(action, q), ranges });

  if (!q && !onlyActions) {
    const recent = [...books, ...comics]
      .filter((i) => lastRead(i))
      .sort((a, b) => (lastRead(b) ?? 0) - (lastRead(a) ?? 0))
      .slice(0, RECENT_LIMIT)
      .map((item): Row => ({ kind: "book", key: `b:${item.id}`, item, ranges: [] }));
    const suggested = actions.filter((a) => a.suggested).map((a) => actionRow(a));
    return [
      { label: "Recently read", total: recent.length, rows: recent, score: 1 },
      { label: "Actions", total: suggested.length, rows: suggested, score: 0 },
    ].filter((g) => g.rows.length > 0);
  }

  const groups: RowGroup[] = [];
  if (!onlyActions) {
    for (const [label, items] of [["Books", books], ["Comics", comics]] as const) {
      const hits = rank(q, items, bookFields, { boost: (i) => recencyBoost(lastRead(i), now) });
      if (hits.length) {
        groups.push({
          label, total: hits.length, score: hits[0].score,
          rows: hits.slice(0, BOOK_LIMIT).map((h) => ({ kind: "book", key: `b:${h.item.id}`, item: h.item, ranges: h.ranges })),
        });
      }
    }
  }
  const always = q ? actions.filter((a) => a.anyQuery) : [];
  const hits = rank(q, actions.filter((a) => !a.anyQuery), (a) => [{ text: actionTitle(a, q) }, { text: a.keywords ?? "", weight: 0.6 }]);
  if (hits.length) {
    groups.push({
      label: "Actions", total: hits.length, score: hits[0].score,
      rows: (onlyActions ? hits : hits.slice(0, ACTION_LIMIT)).map((h) => actionRow(h.item, h.ranges)),
    });
  }
  groups.sort((a, b) => b.score - a.score);
  if (always.length) groups.push({ label: "More", total: always.length, score: -1, rows: always.map((a) => actionRow(a)) });
  return groups;
}

function Highlight({ text, ranges, onAccent }: { text: string; ranges?: MatchRange[]; onAccent: boolean }) {
  if (!ranges?.length) return text;
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const [s, e] of ranges) {
    if (s > at) out.push(text.slice(at, s));
    out.push(<span key={s} className={cn("font-semibold", !onAccent && "text-brand")}>{text.slice(s, e)}</span>);
    at = e;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

const PANEL_SPRING = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as const;

/** The sheet. While it fades out it is no longer a modal, so the next shortcut already works. */
function Panel(props: HTMLMotionProps<"div">) {
  return <motion.div role="dialog" aria-modal={useIsPresent() || undefined} aria-label="Search and commands" {...props} />;
}

export function SearchOverlay({ open, onClose, bookData, comicData, onOpenItem, actions, bookActions, lastRead }: SearchOverlayProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [mounted, setMounted] = useState(false);
  /** The book whose own actions are listed. */
  const [target, setTarget] = useState<MockItem | null>(null);
  /** Clock for recency, read when the palette opens. */
  const [now, setNow] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const listId = `${useId()}-list`;
  const reduce = useReducedMotion();

  useEffect(() => setMounted(true), []);

  const groups = useMemo<RowGroup[]>(() => {
    if (!open) return [];
    if (target) {
      const rows = rank(query, bookActions(target), (a) => [{ text: actionTitle(a, query) }, { text: a.keywords ?? "", weight: 0.6 }])
        .map((h): Row => ({ kind: "action", key: `a:${h.item.id}`, action: h.item, title: actionTitle(h.item, query), ranges: h.ranges }));
      return rows.length ? [{ label: "", total: rows.length, rows, score: 0 }] : [];
    }
    return buildGroups(query, all(bookData), all(comicData), actions, lastRead, now);
  }, [open, target, query, bookActions, bookData, comicData, actions, lastRead, now]);
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);

  // Reset when the overlay closes (not on open) so keys typed right after
  // Ctrl+K are never wiped; focus synchronously as soon as the input mounts.
  useEffect(() => {
    if (open) {
      setNow(Date.now());
      return;
    }
    setQuery("");
    setSelectedIndex(0);
    setTarget(null);
    // Back to the control the palette was opened from, unless something else took over.
    if (document.activeElement === inputRef.current) {
      inputRef.current?.blur();
      openerRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !mounted) return;
    if (document.activeElement !== inputRef.current) openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
  }, [open, mounted]);

  useEffect(() => {
    setSelectedIndex(0);
    resultsRef.current?.scrollTo({ top: 0 });
  }, [query, target]);

  useEffect(() => {
    if (!resultsRef.current) return;
    const el = resultsRef.current.querySelector("[data-selected='true']");
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const run = useCallback((row: Row | undefined) => {
    if (!row) return;
    onClose();
    if (row.kind === "book") onOpenItem(row.item);
    else row.action.run(query.trim());
  }, [onOpenItem, onClose, query]);

  const showActionsFor = useCallback((item: MockItem | null) => {
    setTarget(item);
    setQuery("");
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.nativeEvent.isComposing) return;
      const row = rows[selectedIndex];
      const input = inputRef.current;
      const caretAtEnd = !!input && input.selectionStart === query.length && input.selectionEnd === query.length;
      switch (e.key) {
        case "Escape":
          e.stopPropagation();
          if (target) showActionsFor(null);
          else onClose();
          break;
        case "ArrowDown":
          setSelectedIndex((i) => (rows.length ? (i + 1) % rows.length : 0));
          break;
        case "ArrowUp":
          setSelectedIndex((i) => (rows.length ? (i - 1 + rows.length) % rows.length : 0));
          break;
        case "Enter":
          run(row);
          break;
        case "Tab":
          // Focus stays in the field; Tab opens the highlighted book's actions.
          if (!e.shiftKey && !target && row?.kind === "book") showActionsFor(row.item);
          else if (e.shiftKey && target) showActionsFor(null);
          break;
        case "ArrowRight":
          if (target || row?.kind !== "book" || !caretAtEnd) return;
          showActionsFor(row.item);
          break;
        case "Backspace":
          if (!target || query) return;
          showActionsFor(null);
          break;
        case "k":
          if (!e.ctrlKey && !e.metaKey) return;
          onClose();
          break;
        default:
          return;
      }
      e.preventDefault();
    },
    [onClose, rows, selectedIndex, run, target, query, showActionsFor]
  );

  if (!mounted) return null;

  const hasResults = rows.length > 0;
  const hasQuery = query.trim().length > 0;
  const showSheet = hasQuery || hasResults || !!target;
  const current = rows[selectedIndex];
  let flatIndex = 0;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="spotlight" className="fixed inset-0 z-[100] flex justify-center" onKeyDown={handleKeyDown}>
          {/* Scrim — light, Spotlight never blacks out the desktop */}
          <motion.div
            className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.7 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            onClick={onClose}
          />

          <Panel
            className={cn(
              "glass-thick grain relative mt-[14vh] flex h-fit w-full max-w-160 flex-col overflow-hidden text-label transition-[border-radius] duration-300 ease-apple",
              showSheet ? "rounded-2xl" : "rounded-3xl",
            )}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scaleX: 1.04, scaleY: 0.96, filter: "blur(10px)" }}
            animate={{ opacity: 1, y: 0, scaleX: 1, scaleY: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98, filter: "blur(6px)" }}
            transition={reduce ? { duration: 0 } : PANEL_SPRING}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Field */}
            <div className="flex h-16 shrink-0 items-center gap-3.5 px-5">
              {target ? (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => showActionsFor(null)}
                  title="Back to search"
                  className="focus-ring -ml-1 inline-flex h-8 max-w-64 shrink-0 items-center gap-1 rounded-md bg-fill-tertiary pr-3 pl-1.5 text-sm font-medium text-label hover:bg-fill-secondary"
                >
                  <ChevronLeft className="size-4 shrink-0 text-label-secondary" strokeWidth={2} />
                  <span className="truncate">{target.title}</span>
                </button>
              ) : (
                <Search className="size-5 shrink-0 text-label-tertiary" strokeWidth={2} />
              )}
              <input
                ref={inputRef}
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={target ? "Choose an action" : "Search books or type a command"}
                spellCheck={false}
                role="combobox"
                aria-label={target ? `Actions for ${target.title}` : "Search books or type a command"}
                aria-controls={listId}
                aria-activedescendant={current ? `${listId}-${current.key}` : undefined}
                aria-expanded={hasResults}
                aria-autocomplete="list"
                className="min-w-0 flex-1 bg-transparent text-xl font-normal tracking-tight text-label outline-none placeholder:text-label-tertiary"
              />
            </div>

            {/* Results sheet */}
            <AnimatePresence initial={false}>
              {showSheet && (
                <motion.div
                  key="sheet"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={reduce ? { duration: 0 } : { type: "spring", bounce: 0.12, duration: 0.42 }}
                  className="overflow-hidden"
                >
                  <div className="border-t border-separator" />

                  <div ref={resultsRef} id={listId} role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-2">
                    {!hasResults && (
                      <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                        <span className="inline-flex size-11 items-center justify-center rounded-full bg-fill-tertiary text-label-tertiary">
                          <BookOpen className="size-5" strokeWidth={1.75} />
                        </span>
                        <div>
                          <p className="text-base font-medium text-label">No matches</p>
                          <p className="mt-1 text-xs text-label-secondary">
                            {target ? <>No action matches &ldquo;{query}&rdquo;.</> : <>No book or command matches &ldquo;{query}&rdquo;.</>}
                          </p>
                        </div>
                      </div>
                    )}

                    {groups.map((g) => (
                      <div key={g.label} role="group" aria-label={g.label || "Actions"} className="pb-1">
                        {g.label && (
                          <div className="flex h-7 items-center justify-between px-2.5">
                            <span className="text-section">{g.label}</span>
                            {g.total > g.rows.length && (
                              <span className="text-2xs tabular-nums text-label-secondary">First {g.rows.length} of {g.total}</span>
                            )}
                          </div>
                        )}

                        {g.rows.map((r) => {
                          const idx = flatIndex++;
                          const isSelected = idx === selectedIndex;
                          return (
                            <div
                              key={r.key}
                              id={`${listId}-${r.key}`}
                              role="option"
                              aria-selected={isSelected}
                              data-selected={isSelected}
                              onPointerMove={() => idx !== selectedIndex && setSelectedIndex(idx)}
                              onClick={() => run(r)}
                              className={cn(
                                "relative flex cursor-pointer items-center gap-3 rounded-lg px-2.5",
                                r.kind === "book" ? "h-14" : "h-10",
                              )}
                            >
                              {isSelected && (
                                <span aria-hidden className="absolute inset-0 rounded-lg bg-brand" />
                              )}
                              {r.kind === "book" ? (
                                <BookRow row={r} selected={isSelected} onMore={() => showActionsFor(r.item)} />
                              ) : (
                                <ActionRow row={r} selected={isSelected} />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>

                  {/* Footer */}
                  <div className="flex h-10 items-center justify-between gap-4 border-t border-separator px-4 text-2xs text-label-secondary">
                    <span className="truncate">{target ? "" : "Type > for commands only"}</span>
                    <div className="flex shrink-0 items-center gap-3.5">
                      <span className="flex items-center gap-1.5">
                        <Kbd>↵</Kbd>
                        {current?.kind === "book" ? "Open" : "Run"}
                      </span>
                      {current?.kind === "book" && (
                        <span className="flex items-center gap-1.5">
                          <Kbd>tab</Kbd>
                          More actions
                        </span>
                      )}
                      <span className="flex items-center gap-1.5">
                        <Kbd>esc</Kbd>
                        {target ? "Back" : "Close"}
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </Panel>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

function BookRow({ row, selected, onMore }: { row: Extract<Row, { kind: "book" }>; selected: boolean; onMore: () => void }) {
  const { item, ranges } = row;
  return (
    <>
      <div className="relative h-10 w-7 shrink-0 overflow-hidden rounded-xs shadow-sm hairline">
        {item.cover ? (
          <img src={item.cover} alt="" className="size-full bg-fill-tertiary object-cover" loading="lazy" />
        ) : (
          <div className="size-full" style={{ background: item.gradient }} />
        )}
      </div>
      <div className={cn("relative min-w-0 flex-1", selected ? "text-brand-fg" : "text-label")}>
        <p className="truncate text-sm font-medium" title={item.title}>
          <Highlight text={item.title} ranges={ranges[0]} onAccent={selected} />
        </p>
        <p className={cn("mt-0.5 truncate text-xs", selected ? "text-brand-fg/75" : "text-label-secondary")}>
          <Highlight text={item.author} ranges={ranges[1]} onAccent={selected} />
        </p>
      </div>
      <span
        className={cn(
          "relative inline-flex h-5 shrink-0 items-center rounded-full px-2 text-2xs font-semibold",
          selected ? "bg-brand-fg/20 text-brand-fg" : "bg-fill-tertiary text-label-secondary",
        )}
      >
        {item.format}
      </span>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`More actions for ${item.title}`}
        title="More actions (Tab)"
        onClick={(e) => {
          e.stopPropagation();
          onMore();
        }}
        className={cn(
          "pressable relative inline-flex size-7 shrink-0 items-center justify-center rounded-md",
          selected ? "text-brand-fg hover:bg-brand-fg/20" : "opacity-0",
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
    </>
  );
}

function ActionRow({ row, selected }: { row: Extract<Row, { kind: "action" }>; selected: boolean }) {
  const { action, title, ranges } = row;
  const Icon = action.icon;
  return (
    <>
      <span className={cn("relative inline-flex size-7 shrink-0 items-center justify-center", selected ? "text-brand-fg" : "text-label-secondary")}>
        {action.swatch ? (
          <span className="size-3.5 rounded-full ring-[0.5px] ring-separator-strong" style={{ background: action.swatch }} />
        ) : (
          <Icon className="size-4" strokeWidth={1.75} />
        )}
      </span>
      <span className={cn("relative min-w-0 flex-1 truncate text-sm", selected ? "text-brand-fg" : "text-label")}>
        <Highlight text={title} ranges={ranges[0]} onAccent={selected} />
      </span>
      {action.active && <Check aria-label="Current" className={cn("relative size-4 shrink-0", selected ? "text-brand-fg" : "text-brand")} strokeWidth={2.25} />}
      {action.shortcut && <Keys keys={action.shortcut} className={cn("relative", selected && "[&_kbd]:bg-brand-fg/20 [&_kbd]:text-brand-fg")} />}
      <CornerDownLeft
        aria-hidden
        className={cn("relative size-3.5 shrink-0", selected ? "text-brand-fg/80" : "opacity-0")}
        strokeWidth={2}
      />
    </>
  );
}
