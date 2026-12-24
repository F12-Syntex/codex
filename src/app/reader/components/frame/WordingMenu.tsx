"use client";

/** The words on the page: as written, or in one of the reading modes. */

import { Loader2, Pencil } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { READING_MODES, readingModeInfo, type ReadingMode } from "@shared/pipeline/reading-modes";
import { stopNavKeys } from "../chrome";

export interface WordingMenuProps {
  mode: ReadingMode;
  onModeChange: (mode: ReadingMode) => void;
  /** The original is showing although a mode is on. */
  showingOriginal: boolean;
  onShowOriginalChange: (on: boolean) => void;
  /** The chapter is being reworded; the original shows until then. */
  working: boolean;
  /** Rewording needs a key, which is set up in Formatting. */
  noKey: boolean;
  onOpenFormatting: () => void;
}

export function WordingMenu({ mode, onModeChange, showingOriginal, onShowOriginalChange, working, noKey, onOpenFormatting }: WordingMenuProps) {
  const label = mode === "off" || showingOriginal ? "Original" : readingModeInfo(mode).label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="rounded-md px-2.5" aria-label={`Wording: ${label}${working ? ", being prepared" : ""}`} title={working ? "Rewording this chapter. You can keep reading the original." : "Wording of the text"}>
          {working ? <Loader2 className="animate-spin" /> : <Pencil />}
          <span className="group-data-[tight~=wording]/row:hidden">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72" onKeyDown={stopNavKeys}>
        <DropdownMenuRadioGroup value={mode} onValueChange={(v) => (noKey && v !== "off" ? onOpenFormatting() : onModeChange(v as ReadingMode))}>
          {READING_MODES.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id} className="h-auto py-1.5">
              <span>
                <span className="block font-medium">{m.label}</span>
                <span className="block text-xs text-label-secondary">{m.description}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {mode !== "off" && (
          <DropdownMenuCheckboxItem checked={showingOriginal} onCheckedChange={(on) => onShowOriginalChange(on === true)}>
            Show the original
            <DropdownMenuShortcut>O</DropdownMenuShortcut>
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuItem inset onSelect={onOpenFormatting}>{noKey ? "Set up rewording" : "More in Formatting"}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
