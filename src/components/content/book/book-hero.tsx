"use client";

/** The top of a book's page, on the colour of its cover. */

import * as React from "react";
import { CheckCircle, ChevronLeft, FolderOpen, MoreHorizontal, Pencil, Play, Sparkles, Trash2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import type { MockItem } from "@/lib/mock-data";
import { bookPlane, useBookColor } from "@/lib/shell/book-color";
import { goBack } from "@/lib/shell/nav";
import { addToQueue, removeFromQueue, useQueue } from "@/lib/shell/queue";
import { cn } from "@/lib/utils";

const LONG_TITLE = 48;
const LONG_BLURB = 170;
const quiet = "bg-book-hover text-label hover:bg-book-active hover:text-label data-[state=open]:bg-book-active";

export function BookHero({ item, blurb, started, finished }: { item: MockItem; blurb?: string; started: boolean; finished: boolean }) {
  const lib = useLibrary();
  const color = useBookColor(item.cover);
  const queued = useQueue().includes(item.filePath);
  const [open, setOpen] = React.useState(false);
  const long = (blurb?.length ?? 0) > LONG_BLURB;
  const plane = bookPlane(color);
  return (
    <header {...plane} className="book-plane @container relative -mx-8">
      <div className="flex items-end gap-7 p-8 @max-[640px]:gap-5">
        <Cover src={item.cover} title={item.title} className="w-50 self-start @max-[720px]:w-40 @max-[640px]:w-28" />
        <div className="min-w-0 flex-1">
          <h1 className={`line-clamp-4 text-balance break-words ${item.title.length > LONG_TITLE ? "text-title" : "text-large-title @max-[640px]:text-2xl"}`}>{item.title}</h1>
          {item.author && <p className="mt-2 text-headline text-label">{item.author}</p>}
          {blurb && (
            <p className={cn("mt-2.5 max-w-[60ch] text-base text-pretty text-label", !open && "line-clamp-3", open && "max-h-60 overflow-y-auto")}>{blurb}</p>
          )}
          {long && (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="focus-ring mt-1 rounded-sm text-sm font-semibold text-label underline-offset-4 hover:underline">
              {open ? "Less" : "More"}
            </button>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="cover" size="lg" onClick={() => lib.read(item)}>{finished ? "Read again" : started ? "Continue reading" : "Read"}</Button>
            <Button variant="ghost" size="lg" className={cn(quiet, "font-semibold")} onClick={() => lib.read(item, { mode: "listen", autoplay: true })}><Play className="size-4" />Listen</Button>
            <Button variant="ghost" size="lg" className={cn(quiet, "font-semibold")} onClick={() => (queued ? removeFromQueue : addToQueue)(item.filePath)}>
              {queued ? "Take out of up next" : "Add to up next"}
            </Button>
            <Button variant="ghost" size="lg" className={cn(quiet, "font-semibold")} onClick={() => lib.markFinished(item, item.view !== "finished")}>
              <CheckCircle className="size-4" />{item.view === "finished" ? "Mark as not finished" : "Mark as finished"}
            </Button>
            <Button variant="ghost" size="lg" className={cn(quiet, "font-semibold")} title="Search the web for tags, rating and other details" onClick={() => lib.aiFind(item)}><Sparkles className="size-4" />AI find</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="lg" className={cn(quiet, "w-11 px-0")} aria-label="More for this book" title="More"><MoreHorizontal className="size-5" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuItem onClick={() => lib.editDetails(item)}><Pencil />Edit details…</DropdownMenuItem>
                <DropdownMenuItem onClick={() => window.electronAPI?.showItemInFolder(item.filePath)}><FolderOpen />Show in folder</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => lib.askRemove([item], () => goBack())}><Trash2 />Remove from library…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <Button variant="ghost" size="icon" className="absolute top-4 right-4 text-label hover:bg-book-hover hover:text-label" aria-label="Back" title="Back" onClick={() => goBack()}>
        <ChevronLeft className="size-5" />
      </Button>
    </header>
  );
}
