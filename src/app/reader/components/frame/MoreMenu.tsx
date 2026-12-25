"use client";

/** Everything the bar has no room for: marking, notes, reading aids and the window. */

import { useRef } from "react";
import { Bookmark, BookmarkCheck, Eye, GitBranch, HelpChat, Maximize2, Milestone, Minimize2, Moon, MoreHorizontal, NotebookPen, Percent, Quote, Scan, Sun, Type, Zap } from "@/components/icons";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { stopNavKeys } from "../chrome";
import { BarButton } from "./bits";

export interface MoreMenuProps {
  bookmarked: boolean;
  onToggleBookmark: () => void;
  onOpenNotebook: () => void;
  onOpenQuotes: () => void;
  /** Omitted while the book has no saved "what if". */
  onOpenBranches?: () => void;
  onGoTo: () => void;
  /** Pictures have no lines to pace. */
  aids: {
    speedReader: () => void;
    autoTurn: { on: boolean; toggle: () => void };
    ruler: { on: boolean; toggle: () => void };
  } | null;
  onFocusMode: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  /** While listening the bar keeps only the voices, so its other buttons are here. */
  listening?: { onOpenSettings: () => void; dark: boolean; onToggleDark: () => void; onToggleHelp: () => void };
}

export function MoreMenu({ bookmarked, onToggleBookmark, onOpenNotebook, onOpenQuotes, onOpenBranches, onGoTo, aids, onFocusMode, fullscreen, onToggleFullscreen, listening }: MoreMenuProps) {
  // What these open takes the keyboard, so the menu must not hand it back to its button.
  const moved = useRef(false);
  const open = (what: () => void) => () => { moved.current = true; what(); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><BarButton label="More"><MoreHorizontal /></BarButton></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" onKeyDown={stopNavKeys} onCloseAutoFocus={(e) => {
        if (moved.current) e.preventDefault();
        moved.current = false;
      }}>
        {listening && (
          <>
            <DropdownMenuItem onSelect={open(listening.onOpenSettings)}><Type />Text and page</DropdownMenuItem>
            <DropdownMenuItem onSelect={listening.onToggleDark}>{listening.dark ? <Sun /> : <Moon />}{listening.dark ? "Light page" : "Dark page"}</DropdownMenuItem>
            <DropdownMenuItem onSelect={open(listening.onToggleHelp)}><HelpChat />Help with this page<DropdownMenuShortcut>S</DropdownMenuShortcut></DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={onToggleBookmark}>
          {bookmarked ? <BookmarkCheck /> : <Bookmark />}
          {bookmarked ? "Remove bookmark" : "Add bookmark"}
          <DropdownMenuShortcut>Ctrl+B</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={open(onOpenNotebook)}><NotebookPen />Notes in this book</DropdownMenuItem>
        <DropdownMenuItem onSelect={open(onOpenQuotes)}><Quote />Notebook page</DropdownMenuItem>
        {onOpenBranches && <DropdownMenuItem onSelect={open(onOpenBranches)}><GitBranch />What if stories</DropdownMenuItem>}
        <DropdownMenuItem onSelect={open(onGoTo)}><Percent />Go to<DropdownMenuShortcut>Ctrl+G</DropdownMenuShortcut></DropdownMenuItem>
        {aids && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={open(aids.speedReader)}><Zap />Speed reader</DropdownMenuItem>
            {!listening && <><DropdownMenuItem onSelect={aids.autoTurn.toggle}>
              <Milestone />{aids.autoTurn.on ? "Stop turning pages" : "Turn pages for me"}<DropdownMenuShortcut>Shift+T</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={aids.ruler.toggle}>
              <Scan />{aids.ruler.on ? "Put the ruler away" : "Reading ruler"}<DropdownMenuShortcut>Shift+R</DropdownMenuShortcut>
            </DropdownMenuItem></>}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={open(onFocusMode)}><Eye />Focus mode<DropdownMenuShortcut>F</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem onSelect={onToggleFullscreen}>{fullscreen ? <Minimize2 /> : <Maximize2 />}{fullscreen ? "Leave full screen" : "Full screen"}<DropdownMenuShortcut>F11</DropdownMenuShortcut></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
