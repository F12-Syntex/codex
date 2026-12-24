"use client";

/** "Add to Collection" for the book context menu and the selection bar. */

import { Check, FolderPlus, Plus } from "@/components/icons";
import {
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useShelvesContext, type Shelves } from "@/lib/library/useShelves";
import { cn } from "@/lib/utils";

const manualOf = (shelves: Shelves) => shelves.collections.filter((c) => c.kind === "manual");
const fail = (e: unknown) => console.error("[collections] could not change the collection", e);

/** Submenu row for `ItemContextMenu`: checked collections contain the book; choosing one toggles it. */
export function CollectionContextSubmenu({ filePath }: { filePath: string }) {
  const shelves = useShelvesContext();
  if (!shelves) return null;
  const manual = manualOf(shelves);
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <FolderPlus className="size-4" strokeWidth={1.75} />
        Collections
      </ContextMenuSubTrigger>
      {/* Portalled: the parent menu clips its overflow. */}
      <ContextMenuPortal>
      <ContextMenuSubContent className="max-h-80">
        {manual.map((c) => {
          const on = c.filePaths.includes(filePath);
          return (
            <ContextMenuItem key={c.id} role="menuitemcheckbox" aria-checked={on} onClick={() => void shelves.setMembers(c.id, [filePath], !on).catch(fail)}>
              <Check className={cn("size-4", on ? "opacity-100" : "opacity-0")} strokeWidth={2} />
              <span className="max-w-52 truncate">{c.name}</span>
            </ContextMenuItem>
          );
        })}
        {manual.length > 0 && <ContextMenuSeparator />}
        <ContextMenuItem onClick={() => shelves.openEditor({ kind: "manual", addPaths: [filePath] })}>
          <Plus className="size-4" strokeWidth={1.75} />
          New Collection…
        </ContextMenuItem>
      </ContextMenuSubContent>
      </ContextMenuPortal>
    </ContextMenuSub>
  );
}

/** Dropdown around `trigger` that adds every path to a collection (selection bar, book details). */
export function AddToCollectionMenu({
  filePaths,
  children,
  side = "top",
  onDone,
}: {
  filePaths: string[];
  children: React.ReactNode;
  side?: "top" | "bottom";
  onDone?: () => void;
}) {
  const shelves = useShelvesContext();
  if (!shelves) return null;
  const manual = manualOf(shelves);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="start" sideOffset={side === "top" ? 14 : 6} className="z-[110] max-h-80 min-w-48 overflow-y-auto">
        {manual.map((c) => {
          const has = new Set(c.filePaths);
          const all = filePaths.every((fp) => has.has(fp));
          return (
            <DropdownMenuItem
              key={c.id}
              disabled={all}
              onClick={() => void shelves.setMembers(c.id, filePaths, true).then(onDone).catch(fail)}
            >
              <Check className={cn("size-4", all ? "opacity-100" : "opacity-0")} strokeWidth={2} />
              <span className="max-w-52 truncate">{c.name}</span>
            </DropdownMenuItem>
          );
        })}
        {manual.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onClick={() => shelves.openEditor({ kind: "manual", addPaths: filePaths })}>
          <Plus className="size-4" strokeWidth={1.75} />
          New Collection…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
