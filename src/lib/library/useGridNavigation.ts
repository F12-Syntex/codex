"use client";

/**
 * Keyboard access to the library grid: arrows move between items (by position on screen, so every
 * view mode works), Space opens Quick Look, Enter opens the book. Items opt in with `gridItemProps`;
 * group cards use a bare `data-grid-item` and keep their own click behaviour.
 */

import * as React from "react";
import type { MockItem } from "@/lib/mock-data";
import { shouldIgnoreShortcut } from "@/lib/shortcuts";

export type GridDirection = "left" | "right" | "up" | "down" | "home" | "end";

const KEYS: Record<string, GridDirection> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Home: "home", End: "end",
};

/** Spread on the element that represents a book. `index` 0 is the grid's tab stop. */
export function gridItemProps(item: Pick<MockItem, "id" | "title" | "author">, index: number) {
  return {
    "data-grid-item": "",
    "data-book-id": item.id,
    tabIndex: index === 0 ? 0 : -1,
    role: "group",
    "aria-label": `${item.title}, ${item.author}`,
  } as const;
}

const allItems = () => Array.from(document.querySelectorAll<HTMLElement>("[data-grid-item]"));
const bookId = (el: Element | null | undefined) => {
  const v = el?.getAttribute("data-book-id");
  return v ? Number(v) : null;
};

function neighbour(from: HTMLElement, dir: GridDirection, items: HTMLElement[]): HTMLElement | undefined {
  const at = items.indexOf(from);
  if (dir === "home") return items[0];
  if (dir === "end") return items[items.length - 1];
  if (dir === "left") return items[at - 1];
  if (dir === "right") return items[at + 1];
  const o = from.getBoundingClientRect();
  const cx = o.left + o.width / 2;
  const down = dir === "down";
  const ahead = items
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => (down ? r.top >= o.bottom - 8 : r.bottom <= o.top + 8));
  if (ahead.length === 0) return undefined;
  const edge = down ? Math.min(...ahead.map(({ r }) => r.top)) : Math.max(...ahead.map(({ r }) => r.bottom));
  const row = ahead.filter(({ r }) => Math.abs((down ? r.top : r.bottom) - edge) < 24);
  return row.sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx))[0].el;
}

/** Far-away items aren't mounted (`LazyCell`), so "end" scrolls there first and then takes the last one. */
function scrollToEnd(from: HTMLElement): boolean {
  for (let el = from.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
    el.scrollTop = el.scrollHeight;
    return true;
  }
  return false;
}

export function useGridNavigation({ enabled, selectedId, onOpen, onQuickLook }: {
  enabled: boolean;
  /** Used by Space when no item has focus. */
  selectedId: number | null;
  onOpen: (id: number) => void;
  onQuickLook: (id: number) => void;
}) {
  const current = React.useRef<HTMLElement | null>(null);

  /** The last visited item, found again by book when the grid re-rendered. */
  const locate = React.useCallback((id?: number | null): HTMLElement | null => {
    if (id != null) return document.querySelector<HTMLElement>(`[data-book-id="${id}"]`);
    if (current.current?.isConnected) return current.current;
    const last = bookId(current.current);
    return last === null ? null : document.querySelector<HTMLElement>(`[data-book-id="${last}"]`);
  }, []);

  const visit = React.useCallback((el: HTMLElement, focus: boolean) => {
    current.current = el;
    if (focus) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
  }, []);

  /** Quick Look moving on: returns the next book's id. Keyboard focus follows when it closes. */
  const step = React.useCallback((dir: GridDirection, fromId: number): number | null => {
    const from = bookId(current.current) === fromId && current.current?.isConnected ? current.current : locate(fromId);
    if (!from) return null;
    const next = neighbour(from, dir, allItems().filter((el) => bookId(el) !== null));
    if (!next) return null;
    visit(next, false);
    return bookId(next);
  }, [locate, visit]);

  const focusCurrent = React.useCallback(() => locate()?.focus({ preventScroll: true }), [locate]);

  const handlers = React.useRef({ onOpen, onQuickLook, selectedId });
  React.useLayoutEffect(() => {
    handlers.current = { onOpen, onQuickLook, selectedId };
  });

  React.useEffect(() => {
    if (!enabled) return;
    // Roving tab stop: Tab returns to the item visited last.
    const onFocus = (e: FocusEvent) => {
      const el = e.target instanceof HTMLElement && e.target.matches("[data-book-id]") ? e.target : null;
      if (!el) return;
      for (const other of document.querySelectorAll<HTMLElement>('[data-book-id][tabindex="0"]')) if (other !== el) other.tabIndex = -1;
      el.tabIndex = 0;
      current.current = el;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || shouldIgnoreShortcut(e)) return;
      if (document.querySelector('[role="menu"]')) return;
      const active = document.activeElement as HTMLElement | null;
      const item = active?.matches("[data-grid-item]") ? active : null;
      // Another control (toolbar button, sidebar row) has the keyboard.
      if (!item && active && active !== document.body) return;

      const dir = KEYS[e.key];
      if (dir) {
        const items = allItems();
        if (items.length === 0) return;
        if (dir === "end" && scrollToEnd(items[0])) {
          e.preventDefault();
          setTimeout(() => {
            const last = allItems().at(-1);
            if (last) visit(last, true);
          }, 100);
          return;
        }
        const from = item ?? locate();
        const next = from ? neighbour(from, dir, items) : items[0];
        e.preventDefault();
        if (next) visit(next, true);
        return;
      }
      const id = bookId(item) ?? (item ? null : handlers.current.selectedId);
      if (id === null) return;
      if (e.key === " ") {
        e.preventDefault();
        current.current = item ?? locate(id);
        handlers.current.onQuickLook(id);
      } else if (e.key === "Enter") {
        e.preventDefault();
        handlers.current.onOpen(id);
      }
    };
    document.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled, locate, visit]);

  return { step, focusCurrent };
}
