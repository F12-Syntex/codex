"use client";

import * as React from "react";
import { GlassModal } from "@/components/ui/glass-modal";
import { SearchField } from "@/components/ui/search-field";
import { useWikiSnapshot } from "@/lib/knowledge/useKnowledge";

/** Whose story to tell: the characters met so far, most important first. */
export function CharacterPicker({ open, onClose, filePath, onPick }: {
  open: boolean;
  onClose: () => void;
  filePath: string;
  onPick: (person: { id: string; name: string }) => void;
}) {
  const { data, loading } = useWikiSnapshot(filePath);
  const [query, setQuery] = React.useState("");
  const q = query.trim().toLowerCase();
  const people = (data?.entries ?? []).filter((e) => e.type === "character").sort((a, b) => b.significance - a.significance);
  const shown = q ? people.filter((e) => [e.name, ...e.aliases].some((n) => n.toLowerCase().includes(q))) : people;
  return (
    <GlassModal open={open} onClose={onClose} title="Character story" subtitle="Everything one person has been through, as far as you have read." width={460}>
      <GlassModal.Body className="flex flex-col">
        {people.length > 0 ? (
          <>
            <SearchField autoFocus value={query} onChange={setQuery} placeholder="Find a name" />
            <ul className="mt-2 min-h-0 overflow-y-auto">
              {shown.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onPick({ id: e.id, name: e.name })} className="focus-ring block w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-fill-secondary">
                    <span className="block truncate text-headline text-label">{e.name}</span>
                    <span className="block truncate text-xs text-label-secondary">{e.shortDescription}</span>
                  </button>
                </li>
              ))}
            </ul>
            {shown.length === 0 && <p className="px-2 py-4 text-sm text-label-secondary">No name matches.</p>}
          </>
        ) : !loading && (
          <p className="text-base text-label-secondary">No characters are known yet. Turn on the story wiki for this book and finish a chapter.</p>
        )}
      </GlassModal.Body>
    </GlassModal>
  );
}
