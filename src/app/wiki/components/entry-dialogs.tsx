"use client";

/** Merging an entry into another, and deleting one. Both can be undone from the message that follows. */

import * as React from "react";
import type { EntitySnapshot } from "@shared/knowledge/types";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { SearchField } from "@/components/ui/search-field";
import { KINDS } from "./kinds";
import { useWiki } from "./wiki-context";

const MAX_TARGETS = 10;

export function MergeDialog({ open, entry, onClose }: { open: boolean; entry: EntitySnapshot; onClose: () => void }) {
  const { entries, apply, openEntry } = useWiki();
  const [query, setQuery] = React.useState("");
  const q = query.trim().toLowerCase();
  const targets = [...entries.values()]
    .filter((e) => e.id !== entry.id && e.type === entry.type && (!q || [e.name, ...e.aliases].some((n) => n.toLowerCase().includes(q))))
    .slice(0, MAX_TARGETS);
  const merge = async (id: string, name: string) => {
    onClose();
    if (await apply([{ op: "merge", sourceId: entry.id, targetId: id }], `Merged ${entry.name} into ${name}`)) openEntry(id);
  };
  return (
    <GlassModal open={open} onClose={onClose} title={`Merge ${entry.name}`} subtitle="Two entries for the same one? Pick the entry to keep. It takes over everything known about this one." width={460}>
      <GlassModal.Body className="flex flex-col">
        <SearchField autoFocus value={query} onChange={setQuery} placeholder={`Find in ${KINDS[entry.type].many.toLowerCase()}`} />
        <ul className="mt-2 min-h-0 overflow-y-auto">
          {targets.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => void merge(t.id, t.name)} className="focus-ring block w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-fill-secondary">
                <span className="block truncate text-headline text-label">{t.name}</span>
                <span className="block truncate text-xs text-label-secondary">{t.shortDescription}</span>
              </button>
            </li>
          ))}
        </ul>
        {targets.length === 0 && <p className="px-2 py-4 text-sm text-label-secondary">{q ? "No name matches." : `There are no other ${KINDS[entry.type].many.toLowerCase()} yet.`}</p>}
      </GlassModal.Body>
    </GlassModal>
  );
}

export function DeleteDialog({ open, entry, onClose }: { open: boolean; entry: EntitySnapshot; onClose: () => void }) {
  const { apply, openSection } = useWiki();
  const remove = async () => {
    onClose();
    if (await apply([{ op: "delete", id: entry.id }], `Deleted ${entry.name}`)) openSection("story");
  };
  return (
    <GlassModal open={open} onClose={onClose} title={`Delete ${entry.name}?`} width={420} height="fit">
      <GlassModal.Body>
        <p className="text-base text-label-secondary">Its facts and connections go with it. The book and every other entry stay as they are.</p>
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button variant="secondary" onClick={onClose}>Keep it</Button>
        <Button variant="destructive" onClick={() => void remove()}>Delete</Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
