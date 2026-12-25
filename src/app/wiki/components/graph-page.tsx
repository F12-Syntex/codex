"use client";

/** Everyone and how they are connected: put anyone in the middle and walk from person to person. */

import * as React from "react";
import type { WikiEntryListItem, WikiSnapshot } from "@shared/knowledge/types";
import { ArrowLeft } from "@/components/icons";
import { PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/stats/format";
import { LinkGraph } from "./link-graph";
import { LinkList } from "./link-list";
import { Notice } from "./notice";
import { linksOf } from "./relations";
import { useWiki } from "./wiki-context";

const MAX_NODES = 10;

/** The protagonist, else the most important character, else anything. */
function startOf(snap: WikiSnapshot, heroId: string | null): WikiEntryListItem | undefined {
  const by = (a: WikiEntryListItem, b: WikiEntryListItem) => b.significance - a.significance;
  return snap.entries.find((e) => e.id === heroId) ?? snap.entries.filter((e) => e.type === "character").sort(by)[0] ?? snap.entries[0];
}

export function GraphPage() {
  const { snap, entries, heroId, openEntry } = useWiki();
  const [trail, setTrail] = React.useState<string[]>([]);
  if (!snap) return null;
  const start = startOf(snap, heroId);
  // Someone on the trail may be hidden again when "Show everything" is switched off.
  const steps = trail.filter((id) => entries.has(id));
  const center = entries.get(steps.at(-1) ?? "") ?? start;
  if (!center || !start) return <><PageHeader title="Who knows whom" /><Notice title="No connections yet">They appear once the story brings people together.</Notice></>;
  const links = linksOf(center.id, snap.relationships, entries);
  const before = steps.length > 1 ? entries.get(steps.at(-2)!) : steps.length === 1 ? start : undefined;
  const pick = (id: string) => setTrail([...steps, id]);
  return (
    <>
      <PageHeader title="Who knows whom" note={`${center.name}, ${plural(links.length, "connection")}`}>
        {before && <Button variant="secondary" onClick={() => setTrail(steps.slice(0, -1))}><ArrowLeft />{before.name}</Button>}
        {center.id !== start.id && before?.id !== start.id && <Button variant="secondary" onClick={() => setTrail([])}>Back to {start.name}</Button>}
        <Button variant="secondary" onClick={() => openEntry(center.id)}>Open {center.name}</Button>
      </PageHeader>
      {links.length === 0
        ? <p className="text-base text-label-secondary">{center.name} has no connections in what you have read.</p>
        : (
          <>
            <LinkGraph center={center} links={links} max={MAX_NODES} onPick={pick} onCenter={() => openEntry(center.id)} className="isolate h-105" />
            <p className="mt-3 mb-7 flex gap-5 text-xs text-label-secondary">
              {([["var(--system-green)", "Close"], ["var(--accent-brand)", "At odds"], ["var(--label-tertiary)", "Other"]] as const).map(([color, name]) => (
                <span key={name} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-5" style={{ background: color }} />{name}</span>
              ))}
            </p>
            <LinkList links={links} onPick={pick} />
          </>
        )}
    </>
  );
}
