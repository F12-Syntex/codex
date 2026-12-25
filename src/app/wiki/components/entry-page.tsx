"use client";

/** One entry: who it is, what is known, who it knows and how often it turns up. */

import * as React from "react";
import type { EntitySnapshot, WikiEntryListItem } from "@shared/knowledge/types";
import { Merge, MoreHorizontal, Pencil, Trash2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useEntity } from "@/lib/knowledge/useKnowledge";
import { goBack } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";
import { Disclosure } from "./disclosure";
import { DeleteDialog, MergeDialog } from "./entry-dialogs";
import { EntryEditor } from "./entry-editor";
import { Facts, OldFacts } from "./facts";
import { KINDS } from "./kinds";
import { LinkedText } from "./linked-text";
import { LinkGraph } from "./link-graph";
import { LinkList } from "./link-list";
import { MentionsChart } from "./mentions-chart";
import { Notice } from "./notice";
import { linksOf } from "./relations";
import { useWiki } from "./wiki-context";
import { WikiHero } from "./wiki-hero";

/** Names worth saying in the introduction; the rest are how others refer to it in passing. */
const MAIN_ALIAS = 4;
const MAX_ALIASES = 8;
const GRAPH_LINKS = 6;

const list = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-label-secondary">{label}</dt>
      <dd className="text-headline text-label">{value}</dd>
    </div>
  );
}

function Actions({ entry, onAsk }: { entry: EntitySnapshot; onAsk: () => void }) {
  const [dialog, setDialog] = React.useState<"edit" | "merge" | "delete" | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      <Button variant="cover" onClick={onAsk}>Ask about {entry.name.length > 24 ? "this" : entry.name}</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="rounded-full" aria-label="Change this entry" title="Change this entry"><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => setDialog("edit")}><Pencil />Edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("merge")}><Merge />Merge into another</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("delete")}><Trash2 />Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EntryEditor open={dialog === "edit"} entry={entry} onClose={close} />
      <MergeDialog key={dialog} open={dialog === "merge"} entry={entry} onClose={close} />
      <DeleteDialog open={dialog === "delete"} entry={entry} onClose={close} />
    </>
  );
}

function Article({ entry, row, onAsk }: { entry: EntitySnapshot; row: WikiEntryListItem; onAsk: () => void }) {
  const { snap, entries, chapterNo, chapterSpan, openEntry } = useWiki();
  const [allLinks, setAllLinks] = React.useState(false);
  const aliases = entry.aliasDetails ?? entry.aliases.map((alias) => ({ alias, type: "name", relevance: 3 }));
  const main = aliases.filter((a) => a.relevance >= MAIN_ALIAS).slice(0, MAX_ALIASES);
  const passing = aliases.filter((a) => !main.includes(a));
  const now = entry.details.filter((d) => !d.superseded && (d.relevance ?? 3) >= 2);
  const old = entry.details.filter((d) => !now.includes(d));
  const links = linksOf(entry.id, snap?.relationships ?? [], entries);
  const seen = (entry.appearances ?? []).map((i) => chapterNo(i)).filter((n) => n !== null);
  return (
    <>
      <WikiHero line={`${KINDS[entry.type].one}, ${chapterSpan(entry.firstAppearance, entry.lastSeen)}`} title={entry.name} actions={<Actions entry={entry} onAsk={onAsk} />}>
        <p>
          <LinkedText text={entry.shortDescription} self={entry.id} />
          {main.length > 0 && `${/[.!?…]$/.test(entry.shortDescription.trim()) || !entry.shortDescription.trim() ? "" : "."} Also called ${list(main.map((a) => a.alias))}.`}
        </p>
      </WikiHero>

      <div className="mt-6 flex flex-col gap-9">
        {entry.description && (
          <p className="max-w-[68ch] text-base whitespace-pre-wrap text-pretty text-label select-text"><LinkedText text={entry.description} self={entry.id} /></p>
        )}
        {now.length > 0 && <Facts details={now} self={entry.id} />}
        <div className="grid gap-x-12 gap-y-9 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {links.length > 0 && (
            <section className="min-w-0">
              <h2 className="text-title text-label">Who knows whom</h2>
              <LinkGraph center={row} links={links} max={GRAPH_LINKS} onPick={openEntry} className="isolate mt-4 h-70" />
              {!allLinks && (
                <Button variant="ghost" size="sm" className="-ml-3.5 mt-2" onClick={() => setAllLinks(true)}>
                  {links.length > GRAPH_LINKS ? `Show all ${links.length} connections` : "Show as a list"}
                </Button>
              )}
            </section>
          )}
          <MentionsChart id={entry.id} name={entry.name} first={entry.firstAppearance} last={entry.lastSeen} />
        </div>
        {allLinks && <LinkList links={links} onPick={openEntry} />}
        <dl className="flex flex-wrap gap-x-9 gap-y-4">
          {entry.status && <Fact label="State" value={upper(entry.status)} />}
          <Fact label="First seen" value={`Chapter ${chapterNo(entry.firstAppearance) ?? entry.firstAppearance + 1}`} />
          {seen.length > 0 && <Fact label={seen.length <= 12 ? `Seen in chapters ${list(seen.map(String))}` : "Seen in"} value={plural(seen.length, "chapter")} />}
          <Fact label="Importance" value={`${entry.significance} of 5`} />
        </dl>
        {(old.length > 0 || passing.length > 0) && (
          <div>
            {old.length > 0 && <Disclosure label={`Earlier and minor facts (${old.length})`}><OldFacts details={old} /></Disclosure>}
            {passing.length > 0 && (
              <Disclosure label={`Other ways it is referred to (${passing.length})`}>
                <p className="text-base text-label-secondary">{passing.map((a) => a.type && a.type !== "name" ? `${a.alias} (${a.type})` : a.alias).join(", ")}</p>
              </Disclosure>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export function EntryPage({ id, onAsk }: { id: string; onAsk: (entry: EntitySnapshot) => void }) {
  const { item, requested, gated, entries, snap, setShowAll } = useWiki();
  const { data } = useEntity(item.filePath, id, requested);
  const row = entries.get(id);
  if (snap && !row) {
    const back = <Button variant="secondary" onClick={() => goBack({ view: "wiki", book: item.filePath })}>Back</Button>;
    return gated ? (
      <Notice title="Not in the story yet" action={<>{back}<Button variant="secondary" onClick={() => setShowAll(true)}>Show everything</Button></>}>
        This first appears after where you have read. Read on, or show everything to see it now.
      </Notice>
    ) : (
      <Notice title="This entry is gone" action={back}>It was merged into another entry or deleted.</Notice>
    );
  }
  if (!data || !row || data.id !== id) return null;
  return <Article key={id} entry={data} row={row} onAsk={() => onAsk(data)} />;
}
