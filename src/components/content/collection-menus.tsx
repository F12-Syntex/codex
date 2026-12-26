"use client";

/** Collections for the book context menu and the selection bar. */

import { Check, Plus } from "@/components/icons";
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

/** Submenu row for `ItemMenu`: checked collections contain all the books; choosing one toggles it. */
export function CollectionContextSubmenu({ filePaths, onDone }: { filePaths: string[]; onDone?: () => void }) {
  const shelves = useShelvesContext();
  if (!shelves) return null;
  const manual = manualOf(shelves);
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        Collections
      </ContextMenuSubTrigger>
      {/* Portalled: the parent menu clips its overflow. */}
      <ContextMenuPortal>
      <ContextMenuSubContent className="max-h-80">
        {manual.map((c) => {
          const on = filePaths.every((fp) => c.filePaths.includes(fp));
          return (
            <ContextMenuItem key={c.id} role="menuitemcheckbox" aria-checked={on} onClick={() => void shelves.setMembers(c.id, filePaths, !on).then(onDone).catch(fail)}>
              <Check className={cn("size-4", on ? "opacity-100" : "opacity-0")} />
              <span className="max-w-52 truncate">{c.name}</span>
            </ContextMenuItem>
          );
        })}
        {manual.length > 0 && <ContextMenuSeparator />}
        <ContextMenuItem onClick={() => shelves.openEditor({ kind: "manual", addPaths: filePaths })}>
          <Plus className="size-4" />
          New collection…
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
  side = "bottom",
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
      <DropdownMenuContent side={side} align="start" className="z-[110] max-h-80 min-w-48 overflow-y-auto">
        {manual.map((c) => {
          const has = new Set(c.filePaths);
          const all = filePaths.every((fp) => has.has(fp));
          return (
            <DropdownMenuItem
              key={c.id}
              disabled={all}
              onClick={() => void shelves.setMembers(c.id, filePaths, true).then(onDone).catch(fail)}
            >
              <Check className={cn("size-4", all ? "opacity-100" : "opacity-0")} />
              <span className="max-w-52 truncate">{c.name}</span>
            </DropdownMenuItem>
          );
        })}
        {manual.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onClick={() => shelves.openEditor({ kind: "manual", addPaths: filePaths })}>
          <Plus className="size-4" />
          New collection…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
