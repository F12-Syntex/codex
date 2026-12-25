"use client";

/** What the book is filed under: collections, series and tags, with the suggestions waiting for a yes or no. */

import * as React from "react";
import { Check, Loader2, Plus, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLibrary } from "@/components/shell/library-context";
import { libraryAI } from "@/lib/library/bridge";
import { errorText } from "@/lib/library/files";
import { useLibraryItem, useLibraryTagRun } from "@/lib/library/useLibraryAI";
import { useBookMeta } from "@/lib/library/useBookMeta";
import { useShelvesContext } from "@/lib/library/useShelves";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";
import { ratingLabel } from "@shared/library/found";
import { GENRE_TAXONOMY, type LibraryTag } from "@shared/library/types";
import { AddToCollectionMenu } from "../collection-menus";

const KIND: Record<LibraryTag["kind"], string> = { genre: "Kind", trope: "Theme", warning: "Content warning" };

function Chip({ label, title, onOpen, onRemove, removeLabel }: { label: string; title?: string; onOpen?: () => void; onRemove?: () => void; removeLabel?: string }) {
  return (
    <span title={title} className="inline-flex h-8 max-w-60 items-center rounded-full bg-fill-tertiary text-sm font-medium text-label">
      {onOpen ? (
        <button type="button" onClick={onOpen} className="focus-ring h-full min-w-0 truncate rounded-full pr-1 pl-3.5 hover:underline">{label}</button>
      ) : (
        <span className="truncate pr-1 pl-3.5">{label}</span>
      )}
      {onRemove ? (
        <button type="button" aria-label={removeLabel} title={removeLabel} onClick={onRemove} className="focus-ring mr-1 grid size-6 shrink-0 place-items-center rounded-full text-label-secondary hover:bg-fill-secondary hover:text-label">
          <X className="size-3.5" />
        </button>
      ) : <span className="w-2.5" />}
    </span>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-4 py-1.5">
      <h3 className="w-24 shrink-0 text-sm leading-8 text-label-secondary">{label}</h3>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

const Suggested = ({ children, onYes, onNo, yes, no }: { children: React.ReactNode; onYes: () => void; onNo: () => void; yes: string; no: string }) => (
  <span className="inline-flex h-8 items-center gap-0.5 rounded-full border border-dashed border-separator-strong pr-1 pl-3.5 text-sm text-label">
    <span className="mr-1 max-w-52 truncate">{children}</span>
    <button type="button" aria-label={yes} title={yes} onClick={onYes} className="focus-ring grid size-6 place-items-center rounded-full text-brand hover:bg-fill-secondary"><Check className="size-3.5" /></button>
    <button type="button" aria-label={no} title={no} onClick={onNo} className="focus-ring grid size-6 place-items-center rounded-full text-label-secondary hover:bg-fill-secondary hover:text-label"><X className="size-3.5" /></button>
  </span>
);

export function BookTags({ item }: { item: MockItem }) {
  const { filePath } = item;
  const { toast } = useLibrary();
  const shelves = useShelvesContext();
  const { info } = useLibraryItem(filePath);
  const web = useBookMeta(filePath)?.web;
  const run = useLibraryTagRun();
  const [asking, setAsking] = React.useState(false);

  const save = (job: Promise<unknown>) => void job.catch((e) => toast({ id: "tags", message: `Couldn’t save that. ${errorText(e)}`, tone: "danger" }));
  const decide = (tags: LibraryTag[], decision: "accept" | "dismiss") => save(libraryAI.decide(filePath, tags.map((t) => ({ tag: t.tag, kind: t.kind })), decision));
  const suggest = async () => {
    setAsking(true);
    const r = await run.start({ filePaths: [filePath], force: !!info?.taggedAt, interactive: true });
    if (r?.error) toast({ id: "tags", message: r.error, tone: "danger" });
    setAsking(false);
  };

  const tags = info?.tags ?? [];
  const accepted = tags.filter((t) => t.status === "accepted");
  const waiting = tags.filter((t) => t.status === "suggested");
  const have = new Set(accepted.map((t) => t.tag.toLowerCase()));
  const series = info?.series && info.series.status !== "dismissed" ? info.series : null;
  const seriesName = series && (series.number != null ? `${series.name}, volume ${series.number}` : series.name);
  const mine = shelves?.collections.filter((c) => (c.kind === "manual" ? c.filePaths.includes(filePath) : shelves.itemsOf(c.id).some((i) => i.filePath === filePath))) ?? [];
  const busy = asking || run.running;

  return (
    <section aria-label="Filed under" className="border-b border-separator py-3">
      <Line label="Collections">
        {mine.map((c) => (
          <Chip
            key={c.id}
            label={c.name}
            title={c.kind === "smart" ? "Filled by rules" : undefined}
            onOpen={() => navigate({ view: "collection", collectionId: c.id })}
            onRemove={c.kind === "manual" ? () => save(shelves!.setMembers(c.id, [filePath], false)) : undefined}
            removeLabel={`Take out of ${c.name}`}
          />
        ))}
        <AddToCollectionMenu filePaths={[filePath]}><Button variant="ghost" size="sm" className="h-8 px-2.5"><Plus />Add</Button></AddToCollectionMenu>
      </Line>
      {series && seriesName && (
        <Line label="Series">
          {series.status === "suggested" ? (
            <Suggested
              yes={`Add to ${series.name}`}
              no="Not part of this series"
              onYes={() => save(libraryAI.applySeries([{ filePath, name: series.name, number: series.number }]))}
              onNo={() => save(libraryAI.applySeries([{ filePath, name: series.name, status: "dismissed" }]))}
            >
              {seriesName}
            </Suggested>
          ) : <Chip label={seriesName} onRemove={() => save(libraryAI.applySeries([{ filePath, name: series.name, status: "dismissed" }]))} removeLabel={`Take out of ${series.name}`} />}
        </Line>
      )}
      <Line label="Tags">
        {accepted.map((t) => (
          <Chip
            key={`${t.kind}:${t.tag}`}
            label={t.tag}
            title={KIND[t.kind]}
            onOpen={t.kind === "genre" ? () => navigate({ view: "kind", kind: t.tag }) : undefined}
            onRemove={() => decide([t], "dismiss")}
            removeLabel={`Remove ${t.tag}`}
          />
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-8 px-2.5"><Plus />Add</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80">
            {GENRE_TAXONOMY.filter((g) => !have.has(g.toLowerCase())).map((g) => (
              <DropdownMenuItem key={g} onClick={() => save(libraryAI.addTags(filePath, "genre", [g]))}>{g}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {waiting.length === 0 && (
          <Button variant="ghost" size="sm" className="h-8 px-2.5" disabled={busy} onClick={() => void suggest()}>
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Looking for tags" : "Suggest tags"}
          </Button>
        )}
      </Line>
      {waiting.length > 0 && (
        <Line label="Suggested">
          {waiting.map((t) => (
            <Suggested key={`${t.kind}:${t.tag}`} yes={`Add ${t.tag}`} no={`Dismiss ${t.tag}`} onYes={() => decide([t], "accept")} onNo={() => decide([t], "dismiss")}>
              {t.tag}{t.kind !== "genre" && <span className="text-label-secondary"> ({KIND[t.kind].toLowerCase()})</span>}
            </Suggested>
          ))}
          {waiting.length > 1 && <Button variant="ghost" size="sm" className="h-8 px-2.5 text-brand hover:text-brand" onClick={() => decide(waiting, "accept")}>Add all</Button>}
        </Line>
      )}
      {web && (
        <Line label="On the web">
          <p className="py-1.5 text-sm text-label">
            {[
              web.rating && (web.rating.url ? (
                <button key="rating" type="button" title={web.rating.url} onClick={() => void window.electronAPI?.openExternal(web.rating!.url!)} className="focus-ring rounded-sm text-left underline-offset-4 hover:underline">{ratingLabel(web.rating)}</button>
              ) : ratingLabel(web.rating)),
              web.status, web.year && `First published ${web.year}`, web.language,
            ].filter(Boolean).map((part, i) => <React.Fragment key={i}>{i > 0 && <span aria-hidden className="px-2 text-label-tertiary">·</span>}{part}</React.Fragment>)}
          </p>
        </Line>
      )}
    </section>
  );
}
