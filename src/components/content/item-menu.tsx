"use client";

/** Right-click on a book, wherever it is shown. */

import { BookOpen, CheckCircle, FolderOpen, Headphones, Info, Pencil, Queue, Sparkles, Trash2 } from "@/components/icons";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator,
  ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useLibrary } from "@/components/shell/library-context";
import type { MockItem } from "@/lib/mock-data";
import { BOOK_SHELVES, type NavView } from "@/lib/shell/nav";
import { addToQueue, removeFromQueue, useQueue } from "@/lib/shell/queue";
import { CollectionContextSubmenu } from "./collection-menus";

export function ItemMenu({ item, children }: { item: MockItem; children: React.ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-52"><Items item={item} /></ContextMenuContent>
    </ContextMenu>
  );
}

/** Mounted only while the menu is open, so a shelf of thousands doesn't follow the queue. */
function Items({ item }: { item: MockItem }) {
  const lib = useLibrary();
  const queued = useQueue().includes(item.filePath);
  const { progress } = lib;
  return (
    <>
      <ContextMenuItem onClick={() => lib.read(item)}>
        <BookOpen />
        {progress[item.filePath] ? "Continue reading" : "Read"}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => lib.read(item, { mode: "listen", autoplay: true })}>
        <Headphones />
        Listen
      </ContextMenuItem>
      <ContextMenuItem onClick={() => (queued ? removeFromQueue : addToQueue)(item.filePath)}>
        <Queue />
        {queued ? "Take out of up next" : "Add to up next"}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => lib.markFinished(item, item.view !== "finished")}>
        <CheckCircle />
        {item.view === "finished" ? "Mark as not finished" : "Mark as finished"}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={() => lib.showBook(item)}>
        <Info />
        Book page
      </ContextMenuItem>
      <ContextMenuItem onClick={() => lib.editDetails(item)}>
        <Pencil />
        Edit details…
      </ContextMenuItem>
      <ContextMenuItem onClick={() => lib.aiFind(item)}>
        <Sparkles />
        AI find…
      </ContextMenuItem>
      <ContextMenuItem onClick={() => window.electronAPI?.showItemInFolder(item.filePath)}>
        <FolderOpen />
        Show in folder
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger>Shelf</ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup value={item.view} onValueChange={(v) => lib.move(item.id, v as NavView)}>
            {BOOK_SHELVES.map((s) => <ContextMenuRadioItem key={s.id} value={s.id}>{s.label}</ContextMenuRadioItem>)}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>
      <CollectionContextSubmenu filePath={item.filePath} />
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onClick={() => lib.askRemove([item])}>
        <Trash2 />
        Remove from library…
      </ContextMenuItem>
    </>
  );
}
