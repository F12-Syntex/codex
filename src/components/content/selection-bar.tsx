"use client";

/** Above the page while books are picked: what to do with all of them. */

import { FolderPlus, Library, PencilLine, Trash2, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { plural } from "@/lib/stats/format";
import { BOOK_SHELVES, type NavView } from "@/lib/shell/nav";
import { AddToCollectionMenu } from "./collection-menus";

export const SELECTION_BAR_HEIGHT = 56;

export function SelectionBar({ count, filePaths, onSelectAll, onMove, onEdit, onRemove, onClear }: {
  count: number;
  filePaths: string[];
  onSelectAll: () => void;
  onMove: (view: NavView) => void;
  onEdit: () => void;
  onRemove: () => void;
  onClear: () => void;
}) {
  const none = count === 0;
  return (
    <div role="toolbar" aria-label="Selected books" style={{ height: SELECTION_BAR_HEIGHT }} className="@container shrink-0 border-b border-separator bg-surface">
      <div className="flex h-full items-center gap-1 pr-6 pl-8 @max-[640px]:gap-0 @max-[640px]:pr-2 @max-[640px]:pl-4">
        <span aria-live="polite" className="mr-3 text-base font-semibold whitespace-nowrap text-label tabular-nums">{none ? "Pick books" : `${plural(count, "book")} selected`}</span>
        <Button variant="ghost" size="sm" onClick={onSelectAll}>Select all</Button>
        <span className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" disabled={none} title="Shelf"><Library /><span className="@max-[640px]:sr-only">Shelf</span></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {BOOK_SHELVES.map((s) => <DropdownMenuItem key={s.id} onClick={() => onMove(s.id)}><s.icon />{s.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        <AddToCollectionMenu filePaths={filePaths} side="bottom" onDone={onClear}>
          <Button variant="ghost" size="sm" disabled={none} title="Collection"><FolderPlus /><span className="@max-[640px]:sr-only">Collection</span></Button>
        </AddToCollectionMenu>
        <Button variant="ghost" size="sm" disabled={none} onClick={onEdit} title="Edit"><PencilLine /><span className="@max-[640px]:sr-only">Edit</span></Button>
        <Button variant="ghost" size="sm" disabled={none} onClick={onRemove} className="text-danger hover:text-danger" title="Remove"><Trash2 /><span className="@max-[640px]:sr-only">Remove</span></Button>
        <Button variant="ghost" size="icon-sm" className="ml-2 @max-[640px]:ml-0" aria-label="Stop selecting" title="Stop selecting (Esc)" onClick={onClear}><X /></Button>
      </div>
    </div>
  );
}
