"use client";

/** The Formatting tab's panel: how the text is shown, what the AI adds, and working through many chapters. */

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useBookAIPrefs } from "@/lib/ai/chapters";
import { BookStyles } from "./BookStyles";
import { ChapterTools, SceneTools } from "./ChapterTools";
import { ChaptersDone } from "./ChaptersDone";
import { ManyChapters } from "./ManyChapters";
import { PanelSection } from "./rows";
import type { AIErrorInfo, KindState } from "@shared/ai/types";
import type { ReadingMode } from "@shared/pipeline/reading-modes";

export interface FormattingPanelProps {
  filePath: string;
  /** 0-based chapter the reader is showing. */
  chapterIndex: number;
  totalChapters: number;
  chapterLabel: (index: number) => string;
  /** The book's wording, and how this chapter's rewording is going (null until known). */
  readingMode: ReadingMode;
  onReadingModeChange: (mode: ReadingMode) => void;
  rewriteState: KindState | null;
  rewriteError?: AIErrorInfo;
  onRetryRewrite: () => void;
  /** The original is showing although a mode is on. */
  showingOriginal: boolean;
  onShowOriginalChange: (on: boolean) => void;
  gameElements: boolean;
  onGameElementsChange: (on: boolean) => void;
  sceneCompanion: boolean;
  onSceneCompanionChange: (on: boolean) => void;
  sceneAmbience: boolean;
  onSceneAmbienceChange: (on: boolean) => void;
  onOpenWiki: () => void;
  onOpenStyleDictionary: () => void;
}

export function FormattingPanel({ onOpenWiki, onOpenStyleDictionary, ...tools }: FormattingPanelProps) {
  const { filePath, chapterIndex, totalChapters, chapterLabel } = tools;
  const book = { filePath, chapterIndex, totalChapters, chapterLabel };
  const { prefs } = useBookAIPrefs(filePath);
  return (
    <aside aria-label="Formatting" className="flex h-full w-74 shrink-0 animate-fade-in flex-col bg-surface">
      <ScrollArea className="min-h-0 flex-1">
        <ChapterTools {...tools} />
        <ManyChapters {...book} />
        <ChaptersDone key={filePath} {...book} />
        {prefs?.formatting && <BookStyles filePath={filePath} onOpen={onOpenStyleDictionary} />}
        <SceneTools {...tools} />
        {prefs?.knowledge && (
          <PanelSection>
            <Button variant="secondary" size="sm" className="w-full" onClick={onOpenWiki}>Open the story wiki</Button>
          </PanelSection>
        )}
        <div className="h-6" />
      </ScrollArea>
    </aside>
  );
}
