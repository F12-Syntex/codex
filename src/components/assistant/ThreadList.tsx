"use client";

/** The book's conversations: rows to open or delete one, and the same list as a menu. */

import * as React from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { ChevronDown, Plus, Trash2 } from "@/components/icons";
import type { AssistantThread } from "@shared/assistant/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;
const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

function when(ts: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(ts)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return new Date(ts).toLocaleDateString(undefined, { weekday: "long" });
  return new Date(ts).toLocaleDateString(undefined, { month: "long", day: "numeric" });
}

export interface ThreadRowsProps {
  threads: AssistantThread[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  className?: string;
}

export function ThreadRows({ threads, activeId, onSelect, onDelete, className }: ThreadRowsProps) {
  const [now] = React.useState(() => Date.now());
  /** Deleting asks first, in the row. */
  const [asking, setAsking] = React.useState<string | null>(null);
  if (threads.length === 0) {
    return <p className={cn("px-2 py-2 text-sm text-label-secondary", className)}>No conversations yet. Ask something and it is kept here.</p>;
  }
  return (
    <ul className={className}>
      {threads.map((t) => {
        const active = t.id === activeId;
        if (asking === t.id) {
          return (
            <li key={t.id} className="flex min-h-12 items-center gap-1.5 rounded-md bg-fill-tertiary px-2">
              <span className="min-w-0 flex-1 truncate text-sm text-label">Delete this conversation?</span>
              <Button size="xs" variant="ghost" autoFocus onClick={() => setAsking(null)}>Keep</Button>
              <Button size="xs" variant="destructive" onClick={() => { setAsking(null); onDelete(t.id); }}>Delete</Button>
            </li>
          );
        }
        return (
          <li key={t.id} className="group relative">
            <button
              type="button"
              aria-current={active || undefined}
              onClick={() => onSelect(t.id)}
              className="focus-ring block min-h-12 w-full rounded-md py-1 pr-10 pl-2 text-left transition-colors duration-150 hover:bg-fill-secondary"
            >
              <span className={cn("block truncate text-base font-semibold", active ? "text-brand" : "text-label")}>{t.title}</span>
              <span className="block text-xs text-label-secondary">{when(t.updatedAt, now)}</span>
            </button>
            <button
              type="button"
              aria-label={`Delete ${t.title}`}
              onClick={() => setAsking(t.id)}
              className="focus-ring absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-label-secondary opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:text-danger focus-visible:opacity-100"
            >
              <Trash2 className="size-4.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export interface ThreadListProps extends Omit<ThreadRowsProps, "className"> {
  title: string;
  onNew: () => void;
}

/** The conversation's title, which opens the others. */
export function ThreadList({ title, onNew, onSelect, ...rows }: ThreadListProps) {
  const [open, setOpen] = React.useState(false);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={`Conversations. Open now: ${title}`}
          className="focus-ring -ml-2 flex h-9 max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left transition-colors duration-150 hover:bg-fill-tertiary data-[state=open]:bg-fill-tertiary"
        >
          <span className="truncate font-display text-lg font-bold text-label">{title}</span>
          <ChevronDown className="size-3.5 shrink-0 text-label-secondary" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content align="start" sideOffset={6} collisionPadding={12} className="glass-menu z-[120] w-80 animate-fade-in rounded-xl p-1.5 text-label outline-hidden">
          <button
            type="button"
            onClick={() => { setOpen(false); onNew(); }}
            className="focus-ring flex h-10 w-full items-center gap-2 rounded-md px-2 text-base font-semibold text-label transition-colors duration-150 hover:bg-fill-secondary"
          >
            <Plus className="size-4.5" />
            New conversation
          </button>
          <ThreadRows {...rows} onSelect={(id) => { setOpen(false); onSelect(id); }} className="max-h-80 overflow-y-auto" />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
