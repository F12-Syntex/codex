"use client";

/** The story so far: its people, the threads still open, and every chapter read. */

import * as React from "react";
import type { WikiArcItem, WikiSnapshot } from "@shared/knowledge/types";
import { LazyRow } from "@/components/content/lazy-cell";
import { Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import { EntryEditor } from "./entry-editor";
import { KIND_ORDER, KINDS } from "./kinds";
import { LinkedText } from "./linked-text";
import { useWiki } from "./wiki-context";
import { WikiHero } from "./wiki-hero";

const MAIN = 3;
/** Rows mounted together. A long web novel has hundreds of story lines and chapters. */
const BLOCK = 10;
const blocksOf = <T,>(list: readonly T[]) => Array.from({ length: Math.ceil(list.length / BLOCK) }, (_, i) => list.slice(i * BLOCK, (i + 1) * BLOCK));
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function People({ snap }: { snap: WikiSnapshot }) {
  const { openEntry, chapterNo } = useWiki();
  const main = snap.entries.filter((e) => e.type === "character" && e.significance >= MAIN).sort((a, b) => b.significance - a.significance).slice(0, 6);
  const ids = new Set(main.map((e) => e.id));
  const fresh = snap.entries.filter((e) => !ids.has(e.id)).sort((a, b) => b.firstAppearance - a.firstAppearance).slice(0, 6);
  const groups = [
    { title: "Main characters", rows: main, note: false },
    { title: "Just met", rows: fresh, note: true },
  ].filter((g) => g.rows.length > 0);
  return (
    <div className="grid gap-x-12 gap-y-9 @3xl:grid-cols-2">
      {groups.map((g) => (
        <section key={g.title} className="min-w-0">
          <h2 className="mb-1.5 text-title text-label">{g.title}</h2>
          <ul className="-mx-3">
            {g.rows.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => openEntry(e.id)} className="focus-ring flex min-h-14 w-full items-center gap-4 rounded-md px-3 py-1.5 text-left transition-colors duration-150 hover:bg-fill-secondary">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-headline text-label">{e.name}</span>
                    <span className="line-clamp-2 block text-xs text-label-secondary">{e.shortDescription}</span>
                  </span>
                  <span className="shrink-0 text-xs text-label-secondary">
                    {g.note ? `Chapter ${chapterNo(e.firstAppearance) ?? e.firstAppearance + 1}` : e.status && e.status !== "active" ? upper(e.status) : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Arc({ arc }: { arc: WikiArcItem }) {
  const { chapterNo, chapterSpan } = useWiki();
  const [open, setOpen] = React.useState(false);
  const live = arc.status === "active";
  const last = arc.beats.at(-1);
  return (
    <li className="border-t border-separator py-3">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-headline text-label">{arc.name}</h3>
        <span className={cn("shrink-0 text-sm font-semibold", live ? "text-brand" : "text-label-secondary")}>{live ? "Open" : upper(arc.status)}</span>
      </div>
      {arc.description && <p className="mt-0.5 max-w-[68ch] text-base text-pretty text-label-secondary"><LinkedText text={arc.description} /></p>}
      <p className="mt-1 text-xs text-label-secondary">
        {arc.endChapter === null ? `Since chapter ${chapterNo(arc.startChapter) ?? arc.startChapter + 1}` : upper(chapterSpan(arc.startChapter, arc.endChapter))}
        {last && !open && `. ${last.description}`}
        {arc.beats.length > 1 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="focus-ring ml-2 rounded-sm font-semibold text-label hover:underline">
            {open ? "Hide the steps" : `All ${arc.beats.length} steps`}
          </button>
        )}
      </p>
      {open && (
        <ol className="mt-2">
          {arc.beats.map((b, i) => (
            <li key={i} className="grid grid-cols-[24px_1fr] gap-3 py-1 text-sm text-label">
              <span className="text-center text-label-secondary tabular-nums">{chapterNo(b.chapter) ?? ""}</span>{b.description}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

function Chapters({ snap }: { snap: WikiSnapshot }) {
  const { chapter, chapterNo } = useWiki();
  const rows = snap.summaries.filter((s) => chapterNo(s.chapter) !== null);
  if (rows.length === 0) return null;
  return (
    <section>
      <h2 className="mb-1.5 text-title text-label">Chapter by chapter</h2>
      <div role="list">
        {blocksOf(rows).map((block) => (
          <LazyRow key={block[0].chapter} height={block.length * 118}>
            {() => (
              <ol role="presentation">
                {block.map((s) => (
                  <li key={s.chapter} className="grid grid-cols-[32px_minmax(0,1fr)] gap-4 py-3">
                    <span className="text-right text-xl font-bold text-label-secondary tabular-nums">{chapterNo(s.chapter)}</span>
                    <div>
                      <h3 className="text-headline text-label">
                        {chapter(s.chapter)?.title ?? `Chapter ${chapterNo(s.chapter)}`}
                        {s.mood && <span className="ml-2 font-normal text-label-secondary">{upper(s.mood)}</span>}
                      </h3>
                      <p className="mt-0.5 max-w-[68ch] text-base text-pretty text-label select-text"><LinkedText text={s.summary} /></p>
                      {s.keyEvents.length > 0 && <p className="mt-1 max-w-[68ch] text-xs text-label-secondary">{s.keyEvents.map((k) => upper(k.replace(/-/g, " "))).join(", ")}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </LazyRow>
        ))}
      </div>
    </section>
  );
}

function Merges({ snap }: { snap: WikiSnapshot }) {
  const { undo } = useWiki();
  const log = snap.mergeLog ?? [];
  if (log.length === 0) return null;
  return (
    <section>
      <h2 className="text-title text-label">Merged entries</h2>
      <ul className="mt-1.5 [&>*+*]:border-t [&>*+*]:border-separator">
        {log.map((m) => (
          <li key={m.id} className="flex min-h-13 items-center gap-4">
            <p className="min-w-0 flex-1 text-base text-label-secondary"><span className="font-semibold text-label">{m.sourceName}</span> into <span className="font-semibold text-label">{m.targetName}</span></p>
            <Button variant="secondary" size="sm" onClick={() => void undo(m.undoId)}>Undo</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StoryPage({ onAsk }: { onAsk: () => void }) {
  const { item, snap, frontier, showAll, chapterSpan } = useWiki();
  const [adding, setAdding] = React.useState(false);
  if (!snap) return null;
  const counts = KIND_ORDER.flatMap((k) => {
    const n = snap.entries.filter((e) => e.type === k).length;
    return n ? [plural(n, KINDS[k].one.toLowerCase(), KINDS[k].many.toLowerCase())] : [];
  });
  const last = showAll || frontier?.mode === "off" ? Math.max(0, ...snap.processedChapters) : Math.max(0, frontier?.chapterIndex ?? 0);
  const analysed = plural(snap.processedChapters.length, "chapter");
  const open = snap.arcs.filter((a) => a.status === "active");
  const arcs = [...open, ...snap.arcs.filter((a) => !open.includes(a))];
  return (
    <>
      <WikiHero
        line={`${item.title}, ${chapterSpan(0, last)}`}
        title="The story so far"
        actions={
          <>
            <Button variant="cover" onClick={onAsk}>Ask about the story</Button>
            <Button variant="outline" onClick={() => setAdding(true)}><Plus />Add an entry</Button>
          </>
        }
      >
        <p>{counts.join(", ")}. {upper(analysed)} analysed.</p>
      </WikiHero>
      <div className="mt-7 flex flex-col gap-10">
        <People snap={snap} />
        {arcs.length > 0 && (
          <section>
            <h2 className="mb-2.5 text-title text-label">Story lines</h2>
            <div role="list">
              {blocksOf(arcs).map((block) => (
                <LazyRow key={block[0].id} height={block.length * 115}>{() => <ul role="presentation">{block.map((a) => <Arc key={a.id} arc={a} />)}</ul>}</LazyRow>
              ))}
            </div>
          </section>
        )}
        <Chapters snap={snap} />
        <Merges snap={snap} />
      </div>
      <EntryEditor open={adding} entry={null} onClose={() => setAdding(false)} />
    </>
  );
}
