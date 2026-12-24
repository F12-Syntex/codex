"use client";

/** One saved passage: the words, what you wrote and where they are from, and what you can do with it. */

import * as React from "react";
import { chapterNameOf } from "@shared/notes/format";
import type { NoteItem } from "@shared/notes/types";
import { Quote as QuoteIcon, X } from "@/components/icons";
import { ColorSwatches, highlightVar } from "@/components/notes/colors";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { relativeDay } from "@/lib/relative-day";
import { cn } from "@/lib/utils";
import type { Notebook, QuoteInfo } from "./useNotebook";

export const QUOTE_KINDS: Record<string, string> = {
  dialogue: "Dialogue", inner_thought: "Thought", narration: "Narration", description: "Description", quote: "Quote",
};

/** "Thought by Alice", "Narration": nothing until it has been worked out. */
function quoteLine(info: QuoteInfo | undefined): string {
  if (!info?.identified) return "";
  const kind = QUOTE_KINDS[info.kind] ?? "Quote";
  const speaker = info.speaker && !["unknown", "narrator"].includes(info.speaker.toLowerCase()) ? info.speaker : "";
  return speaker ? `${kind}, ${speaker}` : kind;
}

export function NoteRow({ note, info, showBook, onCard, onMakeCard, actions }: {
  note: NoteItem;
  info?: QuoteInfo;
  showBook: boolean;
  /** This passage is on the share card. */
  onCard: boolean;
  onMakeCard: () => void;
  actions: Pick<Notebook, "open" | "recolor" | "remove" | "identify">;
}) {
  const [identifying, setIdentifying] = React.useState(false);
  const shareable = note.kind === "highlight" || note.kind === "quote";
  const bookmark = note.kind === "bookmark";
  const line = quoteLine(info);
  const day = relativeDay(note.createdAt);
  return (
    <li className={cn(
      "-mx-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 @2xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] rounded-md border-t border-separator px-3 py-3.5 transition-colors duration-150 first:border-transparent hover:bg-fill-secondary",
      onCard && "bg-fill-secondary",
    )}>
      <button type="button" title="Open in the book" onClick={() => void actions.open(note)} className="focus-ring col-span-2 min-w-0 rounded-sm text-left @2xl:col-span-1">
        <span className={cn(
          "line-clamp-6 font-book text-lg/7 text-pretty [overflow-wrap:anywhere]",
          note.text || bookmark ? "text-label" : "text-label-secondary",
        )}>
          <span
            className={cn(note.color && "rounded-xs box-decoration-clone px-1 py-0.5")}
            style={note.color ? { background: `color-mix(in srgb, ${highlightVar(note.color)} 38%, transparent)` } : undefined}
          >
            {note.text || (bookmark ? chapterNameOf(note) : "Your note")}
          </span>
        </span>
      </button>

      <div className="min-w-0">
        {line && <p className="text-sm font-semibold text-label">{line}</p>}
        {note.note && <p className="line-clamp-4 text-sm font-semibold text-label [overflow-wrap:anywhere]">{note.note}</p>}
        <p className="text-xs text-label-secondary">{bookmark ? "Bookmarked" : chapterNameOf(note)}{day && `, ${day}`}</p>
        {showBook && <p className="truncate text-xs text-label-secondary">{note.bookTitle}</p>}
      </div>

      <div className="flex flex-col items-end gap-0.5">
        {note.kind === "highlight" && (
          <ColorSwatches selected={note.color ?? null} onPick={(c) => void actions.recolor(note, c)} label={(name) => `Make it ${name.toLowerCase()}`} />
        )}
        <div className="flex items-center">
          {note.kind === "quote" && info && !info.identified && (
            <Button
              variant="ghost" size="xs" disabled={identifying} title="Find out who says it and what kind of passage it is"
              onClick={() => { setIdentifying(true); void actions.identify(note).finally(() => setIdentifying(false)); }}
            >
              {identifying ? "Identifying" : "Identify"}
            </Button>
          )}
          {shareable && (
            <Button variant="ghost" size="xs" aria-pressed={onCard} onClick={onMakeCard}>
              <QuoteIcon />{onCard ? "On the card" : "Make a card"}
            </Button>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label="Remove" onClick={() => void actions.remove(note)}><X /></Button>
            </TooltipTrigger>
            <TooltipContent>Remove</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </li>
  );
}
