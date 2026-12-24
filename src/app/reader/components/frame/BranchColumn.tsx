"use client";

/** Saved "what if" branches of this book, in the right column. */

import { useState } from "react";
import { Trash2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SimBranch } from "@shared/assistant/types";
import { RightColumn } from "./bits";

export function BranchColumn({ branches, activeId, chapterLabel, onOpen, onDelete, onClose }: {
  branches: SimBranch[];
  activeId?: string;
  chapterLabel: (index: number) => string;
  onOpen: (b: SimBranch) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <RightColumn title="What if" onClose={onClose} closeLabel="Close what if">
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {branches.length === 0 && <p className="px-2 text-sm text-balance text-label-secondary">Right-click a name in the text to try another turn of the story. It is kept here.</p>}
        <ul>
          {branches.map((b) => (
            <li key={b.id} className={cn("group flex items-center gap-1 rounded-md pr-1 transition-colors duration-150 hover:bg-fill-secondary", b.id === activeId && "bg-fill-secondary")}>
              <button type="button" onClick={() => onOpen(b)} aria-current={b.id === activeId || undefined} className="focus-ring min-h-12 min-w-0 flex-1 rounded-md px-2 py-1 text-left">
                <span className="block truncate text-base font-semibold text-label">{b.entityName || b.title}</span>
                <span className="block truncate text-xs text-label-secondary tabular-nums">{chapterLabel(b.chapterIndex)}, {new Date(b.createdAt).toLocaleDateString()}</span>
              </button>
              {asking === b.id ? (
                <>
                  <Button variant="destructive" size="xs" onClick={() => { onDelete(b.id); setAsking(null); }}>Delete</Button>
                  <Button variant="ghost" size="xs" onClick={() => setAsking(null)}>Keep</Button>
                </>
              ) : (
                <Button variant="ghost" size="icon-xs" aria-label={`Delete ${b.entityName || b.title}`} title="Delete" onClick={() => setAsking(b.id)} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"><Trash2 /></Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </RightColumn>
  );
}
