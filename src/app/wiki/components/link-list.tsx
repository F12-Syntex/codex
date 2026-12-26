"use client";

import { groupLinks, type Link } from "./relations";
import { relationText } from "@shared/knowledge/relation-text";
import { useWiki } from "./wiki-context";

/** Connections in words, by kind. */
export function LinkList({ links, onPick }: { links: readonly Link[]; onPick: (id: string) => void }) {
  const { chapterNo } = useWiki();
  return (
    <div className="grid gap-x-10 gap-y-6 @3xl:grid-cols-2">
      {groupLinks(links).map((g) => (
        <section key={g.label}>
          <h3 className="mb-1 text-section">{g.label}</h3>
          <ul className="-mx-2">
            {g.links.map((l) => (
              <li key={l.entry.id}>
                <button type="button" onClick={() => onPick(l.entry.id)} className="focus-ring flex min-h-12 w-full items-center gap-4 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-fill-secondary">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-headline text-label">{l.entry.name}</span>
                    <span className="block text-xs text-label-secondary first-letter:uppercase">{l.description || relationText(l.relation)}</span>
                  </span>
                  <span className="shrink-0 text-xs text-label-secondary">since chapter {chapterNo(l.since) ?? l.since + 1}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
