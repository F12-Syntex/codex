"use client";

import { Bookmark, BookmarkCheck, Columns2, Languages, LayoutGrid, Maximize2, Minimize2, RectangleVertical, ScrollText, SlidersHorizontal } from "@/components/icons";
import type { ComicLayout } from "@shared/comic/types";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { WindowControls } from "@/components/window-controls";
import { ChromeButton, PillDivider, stopNavKeys } from "../components/chrome";

export const LAYOUT_OPTIONS = [
  { value: "single" as const, title: "Single page (1)", label: "Single", icon: <RectangleVertical strokeWidth={1.75} /> },
  { value: "double" as const, title: "Double page (2)", label: "Double", icon: <Columns2 strokeWidth={1.75} /> },
  { value: "strip" as const, title: "Webtoon strip (3)", label: "Webtoon", icon: <ScrollText strokeWidth={1.75} /> },
];

interface ComicHeaderProps {
  title: string;
  subtitle: string;
  /** False until the comic is open (or if it can't be): only the title and window buttons show. */
  ready: boolean;
  layout: ComicLayout;
  isFullscreen: boolean;
  isBookmarked: boolean;
  showPages: boolean;
  showView: boolean;
  showTranslate: boolean;
  onLayoutChange: (layout: ComicLayout) => void;
  onPagesToggle: () => void;
  onViewToggle: () => void;
  onTranslateToggle: () => void;
  onBookmarkToggle: () => void;
  onFullscreenToggle: () => void;
}

/** Floats over the page: every group sits on its own glass, because the art runs underneath. */
export function ComicHeader({
  title, subtitle, ready, layout, isFullscreen, isBookmarked, showPages, showView, showTranslate,
  onLayoutChange, onPagesToggle, onViewToggle, onTranslateToggle, onBookmarkToggle, onFullscreenToggle,
}: ComicHeaderProps) {
  return (
    <div className="app-drag-region flex h-13 items-center gap-2 px-3" data-reader-header>
      <div className="flex flex-1 basis-0 items-center">
        {ready && <div className="app-no-drag glass-thick flex h-10 items-center gap-0.5 rounded-full p-1">
          <ChromeButton onClick={onPagesToggle} active={showPages} title="Pages & bookmarks" aria-label="Pages and bookmarks">
            <LayoutGrid strokeWidth={1.75} />
          </ChromeButton>
          <ChromeButton onClick={onBookmarkToggle} active={isBookmarked} title="Bookmark this page (B)" aria-label={isBookmarked ? "Remove bookmark" : "Add bookmark"}>
            {isBookmarked ? <BookmarkCheck strokeWidth={1.75} className="fill-brand/25" /> : <Bookmark strokeWidth={1.75} />}
          </ChromeButton>
        </div>}
      </div>

      <div className="glass-thick flex h-10 min-w-0 flex-col items-center justify-center rounded-full px-5 text-center">
        <span className="max-w-full truncate font-display text-sm font-semibold text-label" title={title}>{title}</span>
        <span className="max-w-full truncate text-2xs text-label-secondary">{subtitle}</span>
      </div>

      <div className="flex flex-1 basis-0 items-center justify-end gap-1.5">
        {ready && <div className="app-no-drag glass-thick flex h-10 shrink-0 items-center gap-0.5 rounded-full p-1">
          <SegmentedControl
            aria-label="Layout"
            value={layout}
            onValueChange={onLayoutChange}
            onKeyDown={stopNavKeys}
            options={LAYOUT_OPTIONS.map(({ value, title: t, icon }) => ({ value, title: t, icon }))}
          />
          <PillDivider />
          <ChromeButton onClick={onTranslateToggle} active={showTranslate} title="Translate the page (T)" aria-label="Translate the page">
            <Languages strokeWidth={1.75} />
          </ChromeButton>
          <ChromeButton onClick={onViewToggle} active={showView} title="View settings" aria-label="View settings">
            <SlidersHorizontal strokeWidth={1.75} />
          </ChromeButton>
          <ChromeButton onClick={onFullscreenToggle} title={isFullscreen ? "Exit full screen (F)" : "Full screen (F)"} aria-label="Toggle full screen">
            {isFullscreen ? <Minimize2 strokeWidth={1.75} /> : <Maximize2 strokeWidth={1.75} />}
          </ChromeButton>
        </div>}
        <div className="glass-thick h-10 shrink-0 overflow-hidden rounded-full">
          <WindowControls />
        </div>
      </div>
    </div>
  );
}
