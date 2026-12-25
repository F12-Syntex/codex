"use client";

/** Ready-made questions about the story so far. */

import * as React from "react";
import { QUICK_ACTIONS, type QuickActionDef } from "@shared/assistant/quick-actions";
import { cn } from "@/lib/utils";

export interface QuickActionsProps {
  onPick: (action: QuickActionDef) => void;
  disabled?: boolean;
  className?: string;
}

export function QuickActions({ onPick, disabled, className }: QuickActionsProps) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {QUICK_ACTIONS.map((qa) => <SuggestionChip key={qa.id} disabled={disabled} onClick={() => onPick(qa)}>{qa.label}</SuggestionChip>)}
    </div>
  );
}

/** A question to send with one tap. */
export function SuggestionChip({ children, className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "focus-ring inline-flex h-8.5 max-w-full items-center rounded-full px-3.5 text-sm font-medium text-label-secondary shadow-[inset_0_0_0_1px_var(--separator-strong)] transition-colors duration-150 hover:bg-fill-tertiary hover:text-label disabled:opacity-40",
        className,
      )}
      {...props}
    >
      <span className="truncate">{children}</span>
    </button>
  );
}
