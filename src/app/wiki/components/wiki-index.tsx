"use client";

/** The right column: find a name, every entry by kind, and how much of the story is shown. */

import * as React from "react";
import type { WikiEntryType } from "@shared/knowledge/types";
import { LazyCell } from "@/components/content/lazy-cell";
import { Check, ListFilter } from "@/components/icons";
import { BookPicker } from "@/components/pages/book-picker";
import { PanelHeading, PanelRow, SidePanel } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchField } from "@/components/ui/search-field";
import { Switch } from "@/components/ui/switch";
import { navigate } from "@/lib/shell/nav";
import { cn } from "@/lib/utils";
import { KIND_ORDER, KINDS } from "./kinds";
import { useWiki, type WikiSection } from "./wiki-context";

/** Rows mounted together, and the height of one in px (`PanelRow` with a note): a long web novel has
 *  thousands of names. */
const BLOCK = 30;
const ROW = 48;

function SpoilerControl() {
  const { frontier, showAll, setShowAll, chapterNo } = useWiki();
  if (!frontier || frontier.mode === "off") return null;
  const reached = frontier.chapterIndex >= 0 ? chapterNo(frontier.chapterIndex) ?? frontier.chapterIndex + 1 : null;
  return (
    <label className="flex cursor-pointer items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-label">Show everything</span>
        <span className="block text-xs text-label-secondary">
          {showAll ? "Showing chapters you haven't read" : reached ? `Showing the story up to chapter ${reached}` : "Nothing read yet"}
        </span>
      </span>
      <Switch size="sm" checked={showAll} onCheckedChange={setShowAll} aria-label="Show everything, including spoilers" />
    </label>
  );
}

export function WikiIndex({ entryId, section }: { entryId?: string; section: WikiSection }) {
  const { item, snap, entries, heroId, frontier, showAll, chapterNo, openEntry, openSection } = useWiki();
  const [query, setQuery] = React.useState("");
  const [kind, setKind] = React.useState<WikiEntryType | null>(null);
  const q = query.trim().toLowerCase();
  const groups = React.useMemo(() => {
    const matches = [...entries.values()].filter((e) =>
      (!kind || e.type === kind) && (!q || [e.name, e.shortDescription, ...e.aliases].some((t) => t.toLowerCase().includes(q))));
    return KIND_ORDER.flatMap((k) => {
      const list = matches.filter((e) => e.type === k).sort((a, b) => b.significance - a.significance || a.firstAppearance - b.firstAppearance);
      return list.length ? [{ kind: k, blocks: Array.from({ length: Math.ceil(list.length / BLOCK) }, (_, i) => list.slice(i * BLOCK, (i + 1) * BLOCK)) }] : [];
    });
  }, [entries, kind, q]);
  const open = entryId ?? null;
  const hero = heroId ? entries.get(heroId) : undefined;
  const reached = frontier && frontier.chapterIndex >= 0 ? chapterNo(frontier.chapterIndex) ?? frontier.chapterIndex + 1 : 0;
  const span = showAll ? "Every chapter analysed" : reached > 1 ? `Chapters 1 to ${reached}` : reached === 1 ? "Chapter 1" : "Nothing read yet";

  return (
    <SidePanel label="Names in this book">
      {entries.size > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 px-4 pt-4 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder="Find a name" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={kind ? `Showing ${KINDS[kind].many.toLowerCase()}` : "Show one kind"} title="Show one kind" className={cn(kind && "text-brand")}><ListFilter /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {([null, ...KIND_ORDER] as const).map((k) => (
                <DropdownMenuItem key={k ?? "all"} onSelect={() => setKind(k)}>
                  <Check className={cn(kind !== k && "opacity-0")} />
                  {k ? KINDS[k].many : "All kinds"}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-3 pb-5">
          {!q && !kind && entries.size > 0 && (
            <div className="pt-1">
              <PanelRow title="The story so far" note={span} current={!open && section === "story"} onClick={() => openSection("story")} />
              {(snap?.relationships.length ?? 0) > 0 && (
                <PanelRow title="Who knows whom" note="Everyone and how they are connected" current={!open && section === "graph"} onClick={() => openSection("graph")} />
              )}
              {hero && (snap?.mc?.stats.length ?? 0) > 0 && (
                <PanelRow title={`${hero.name}'s numbers`} note="Abilities, belongings and state" current={!open && section === "hero"} onClick={() => openSection("hero")} />
              )}
            </div>
          )}
          {groups.map((g, n) => (
            <section key={g.kind}>
              <PanelHeading>{KINDS[g.kind].many}</PanelHeading>
              {g.blocks.map((block, i) => (
                <LazyCell key={i} eager={n === 0 && i === 0} placeholder={<div style={{ height: block.length * ROW }} />}>
                  {() => block.map((e) => <PanelRow key={e.id} title={e.name} note={e.shortDescription} current={e.id === open} onClick={() => openEntry(e.id)} />)}
                </LazyCell>
              ))}
            </section>
          ))}
          {entries.size > 0 && groups.length === 0 && <p className="px-2 pt-4 text-sm text-label-secondary">No name matches.</p>}
        </div>
      </ScrollArea>
      <div className="flex shrink-0 flex-col gap-3 border-t border-separator p-4">
        <SpoilerControl />
        <BookPicker
          value={item.filePath}
          onPick={(b) => navigate({ view: "wiki", book: b.filePath }, { replace: true })}
          className="w-full max-w-none justify-between"
        />
      </div>
    </SidePanel>
  );
}
