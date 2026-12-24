"use client";

/** MenuSelect — a pop-up button: the current choice, and a checked menu of the others. */

import * as React from "react";
import { Check, ChevronsUpDown } from "@/components/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface MenuSelectOption<T extends string> {
  value: T;
  label: string;
}

export function MenuSelect<T extends string>({
  value,
  onValueChange,
  options,
  label,
  placeholder = "Choose…",
  variant = "secondary",
  className,
}: {
  value: T | undefined;
  onValueChange: (value: T) => void;
  options: readonly MenuSelectOption<T>[];
  /** Accessible name. */
  label: string;
  placeholder?: string;
  variant?: "secondary" | "ghost";
  className?: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant={variant} size="sm" aria-label={`${label}: ${current?.label ?? "not chosen"}`} className={cn("h-8 justify-between", className)}>
          <span className={cn("truncate", !current && "text-label-secondary")}>{current?.label ?? placeholder}</span>
          <ChevronsUpDown className="opacity-60" strokeWidth={2} />
        </Button>
      </DropdownMenuTrigger>
      {/* Above GlassModal (z-100): this is used inside sheets. */}
      <DropdownMenuContent align="start" className="z-[110] max-h-72 min-w-40 overflow-y-auto">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onClick={() => onValueChange(o.value)}>
            <Check className={cn("size-4", o.value === value ? "opacity-100" : "opacity-0")} strokeWidth={2} />
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default MenuSelect;
