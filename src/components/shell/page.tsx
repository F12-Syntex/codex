"use client";

/**
 * How every page is laid out: a scrolling main column with 32px gutters, and an optional side panel
 * on the right. Headers scroll with the page; a bar that must stay (a search field, tabs) goes in
 * `bar`, above the scroller, so it can never cover content.
 */

import * as React from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export function Page({ bar, panel, children, className, scrollRef }: {
  bar?: React.ReactNode;
  panel?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  scrollRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div className="flex h-full min-w-0 animate-fade-in">
      <section className="flex min-w-0 flex-1 flex-col">
        {bar}
        <ScrollArea ref={scrollRef} className="min-h-0 flex-1 bg-canvas">
          <div className={cn("px-8 pb-10", className)}>{children}</div>
        </ScrollArea>
      </section>
      {panel}
    </div>
  );
}

export function PageHeader({ title, note, children }: { title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-7 pb-5.5">
      <div className="min-w-0">
        <h1 className="text-large-title text-balance text-label">{title}</h1>
        {note && <p className="mt-1.5 text-base text-label-secondary">{note}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </header>
  );
}

/** The 296px column on the right. Pages bring their own; library pages use `UpNextPanel`. */
export function SidePanel({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <aside aria-label={label} className={cn("flex w-74 shrink-0 flex-col bg-surface", className)}>
      {children}
    </aside>
  );
}

export function PanelTabs<T extends string>({ value, onValueChange, tabs, label, className }: {
  value: T;
  onValueChange: (v: T) => void;
  tabs: { value: T; label: string }[];
  label: string;
  className?: string;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="tablist" aria-label={label} className={cn("flex shrink-0 gap-5 border-b border-separator", className)}>
      {tabs.map((t, i) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onValueChange(t.value)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = (i + step + tabs.length) % tabs.length;
              onValueChange(tabs[next].value);
              refs.current[next]?.focus();
            }}
            className={cn(
              "focus-ring -mb-px h-9 shrink-0 border-b-2 text-base whitespace-nowrap font-medium transition-colors duration-150",
              on ? "border-brand text-label" : "border-transparent text-label-secondary hover:text-label",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** A two-line row in a side panel. */
export function PanelRow({ title, note, end, lead, current, onClick }: {
  title: React.ReactNode;
  note?: React.ReactNode;
  end?: React.ReactNode;
  lead?: React.ReactNode;
  current?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={current || undefined}
      className="focus-ring flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-1 text-left transition-colors duration-150 hover:bg-fill-secondary"
    >
      {lead}
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-base font-semibold", current ? "text-brand" : "text-label")}>{title}</span>
        {note && <span className="block truncate text-xs text-label-secondary">{note}</span>}
      </span>
      {end && <span className="shrink-0 text-xs text-label-secondary tabular-nums">{end}</span>}
    </button>
  );
}

export function PanelHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="px-2 pt-4 pb-1.5 text-base font-bold text-label">{children}</h2>;
}
