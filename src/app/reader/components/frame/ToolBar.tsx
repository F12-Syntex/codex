"use client";

/**
 * The 56px bar above the text: what the page is for (Text, Listen, Formatting), its wording, the time
 * left, and how it looks. It has its own height, so it never covers a line. In focus mode only the
 * empty strip stays, and the bar comes back while the pointer or the keyboard is on it.
 */

import { useRef, type ReactNode } from "react";
import { Bookmark, BookmarkCheck, ChevronLeft, HelpChat, Minus, Moon, PanelLeft, Plus, SlidersHorizontal, Sun } from "@/components/icons";
import { PanelTabs } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { ReaderMode } from "@/lib/shell/reader-session";
import { cn } from "@/lib/utils";
import { useTightBar } from "../../hooks/useTightBar";
import { stopNavKeys } from "../chrome";
import { BarButton } from "./bits";
import { MoreMenu, type MoreMenuProps } from "./MoreMenu";
import { PlaceMenu, type PlaceMenuProps } from "./PlaceMenu";
import { WordingMenu, type WordingMenuProps } from "./WordingMenu";

export const MIN_TEXT = 14;
export const MAX_TEXT = 28;

const TABS: { value: ReaderMode; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "listen", label: "Listen" },
  { value: "formatting", label: "Formatting" },
];

/** What goes first when the bar is narrow. Everything here is also in Text and page, More, Formatting or the help column. */
const GIVE_WAY = ["words", "bookmark", "back", "size", "wording", "place", "status", "listen"] as const;

export interface ToolBarProps {
  /** Null for a book of pictures: there is nothing to read aloud, reword or restyle. */
  text: {
    mode: ReaderMode;
    onModeChange: (mode: ReaderMode) => void;
    wording: WordingMenuProps;
    speedReader: boolean;
    onSpeedReaderChange: (on: boolean) => void;
    fontSize: number;
    onFontSizeChange: (size: number) => void;
    settingsOpen: boolean;
    onToggleSettings: () => void;
    helpOpen: boolean;
    onToggleHelp: () => void;
  } | null;
  /** The sleeve is away, so the bar carries the way back. */
  sleeveHidden: boolean;
  /** Omitted when there is no room for it. */
  onShowSleeve?: () => void;
  onBack: () => void;
  /** A quiet line about work going on (`ReaderStatus`). */
  status?: ReactNode;
  place: PlaceMenuProps;
  dark: boolean;
  onToggleDark: () => void;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  more: MoreMenuProps;
  focusMode: boolean;
  /** Scrolled under: a line separates bar and text. */
  ruled: boolean;
}

export function ToolBar({ text, sleeveHidden, onShowSleeve, onBack, status, place, dark, onToggleDark, bookmarked, onToggleBookmark, more, focusMode, ruled }: ToolBarProps) {
  const row = useRef<HTMLDivElement>(null);
  useTightBar(row, GIVE_WAY);
  return (
    <div
      onKeyDown={stopNavKeys}
      data-reader-bar
      className={cn("group/strip relative z-10 h-14 shrink-0 border-b bg-canvas transition-colors duration-150", ruled && !focusMode ? "border-separator" : "border-transparent")}
    >
      <div ref={row} className={cn(
        "group/row flex h-full overflow-x-clip items-center gap-1 pr-3 pl-4 transition-opacity duration-200",
        focusMode && "opacity-0 group-focus-within/strip:opacity-100 group-hover/strip:opacity-100 has-[[data-state=open]]:opacity-100",
      )}>
        {sleeveHidden && (
          <div className="-ml-2 flex shrink-0 items-center gap-0.5 pr-2">
            {onShowSleeve && <BarButton label="Show contents" onClick={onShowSleeve}><PanelLeft /></BarButton>}
            <Button variant="ghost" onClick={onBack} title="Back to book" aria-label="Back to book" className="gap-1 rounded-md pr-2.5 pl-1.5 text-label"><ChevronLeft /><span className="group-data-[tight~=back]/row:hidden">Back</span></Button>
          </div>
        )}
        {text && (
          <>
            <PanelTabs label="Reader" value={text.mode} onValueChange={text.onModeChange} tabs={TABS} className="shrink-0 gap-4.5 border-transparent [&_button]:h-14 [&_button]:-outline-offset-2!" />
            <div className={cn("ml-2 shrink-0", text.mode === "listen" && "group-data-[tight~=listen]/row:hidden")}>
              {text.mode === "listen" ? (
                <SegmentedControl
                  size="sm"
                  aria-label="Read aloud or read fast"
                  value={text.speedReader ? "fast" : "aloud"}
                  onValueChange={(v) => text.onSpeedReaderChange(v === "fast")}
                  options={[{ value: "aloud", label: "Read aloud" }, { value: "fast", label: "Speed reader" }]}
                />
              ) : <WordingMenu {...text.wording} />}
            </div>
          </>
        )}

        {/* Work going on takes the place of the time left. */}
        <div data-tight-part className="group/mid flex flex-1 shrink-0 basis-auto items-center justify-center">
          <div className="max-w-80 min-w-0 group-data-[tight~=status]/row:hidden">{status}</div>
          <div className="shrink-0 group-has-[[role=status]]/mid:hidden group-data-[tight~=place]/row:hidden"><PlaceMenu {...place} /></div>
        </div>

        {text && (
          <>
            {/* On a narrow bar the size is a click away, in Text and page. */}
            <div role="group" aria-label="Text size" className="flex shrink-0 items-center group-data-[tight~=size]/row:hidden">
              <BarButton label="Smaller text" disabled={text.fontSize <= MIN_TEXT} onClick={() => text.onFontSizeChange(text.fontSize - 1)}><Minus /></BarButton>
              <span aria-hidden className="px-1 text-sm font-medium text-label-secondary group-data-[tight~=words]/row:hidden">Text size</span>
              <BarButton label="Larger text" disabled={text.fontSize >= MAX_TEXT} onClick={() => text.onFontSizeChange(text.fontSize + 1)}><Plus /></BarButton>
            </div>
            <BarButton label="Text and page" on={text.settingsOpen} onClick={text.onToggleSettings}><SlidersHorizontal /></BarButton>
          </>
        )}
        <BarButton label={dark ? "Light page" : "Dark page"} onClick={onToggleDark}>{dark ? <Sun /> : <Moon />}</BarButton>
        <BarButton label={bookmarked ? "Remove the bookmark" : "Bookmark this page"} keys="Ctrl+B" on={bookmarked} onClick={onToggleBookmark} className="group-data-[tight~=bookmark]/row:hidden">
          {bookmarked ? <BookmarkCheck /> : <Bookmark />}
        </BarButton>
        {text && <BarButton label="Help with this page" keys="S" on={text.helpOpen} onClick={text.onToggleHelp}><HelpChat /></BarButton>}
        <MoreMenu {...more} />
      </div>
    </div>
  );
}
