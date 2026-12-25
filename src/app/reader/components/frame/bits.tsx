"use client";

/** Small shared pieces of the reader's frame: an icon button with its name, and a right column. */

import * as React from "react";
import { X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { stopNavKeys } from "../chrome";

/** Icon button for a bar: always named, in a tooltip and for screen readers. */
export const BarButton = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button"> & { label: string; keys?: string; on?: boolean }>(
  function BarButton({ label, keys, on, className, ...props }, ref) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button ref={ref} type="button" variant="ghost" size="icon" aria-label={label} aria-pressed={on} className={cn("[&_svg]:size-5!", on && "text-brand hover:text-brand", className)} {...props} />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {label}
          {keys && <span className="text-label-secondary">{keys}</span>}
        </TooltipContent>
      </Tooltip>
    );
  },
);

/** The 296px column on the right. Its keys never turn the page. */
export function RightColumn({ title, note, actions, onClose, closeLabel, children }: {
  title: string;
  note?: React.ReactNode;
  actions?: React.ReactNode;
  onClose: () => void;
  closeLabel: string;
  children: React.ReactNode;
}) {
  return (
    <aside aria-label={title} onKeyDown={stopNavKeys} className="flex h-full w-74 shrink-0 animate-fade-in flex-col bg-surface text-label">
      <header className="mx-5 flex h-14 shrink-0 items-center gap-1 border-b border-separator">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-title text-label">{title}</h2>
          {note && <p className="truncate text-xs text-label-secondary">{note}</p>}
        </div>
        <span className="-mr-2.5 flex items-center">
          {actions}
          <BarButton label={closeLabel} onClick={onClose}><X /></BarButton>
        </span>
      </header>
      {children}
    </aside>
  );
}
