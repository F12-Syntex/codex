"use client";

/** Right side of the library pages: what comes next in the current book, then which books after it. */

import * as React from "react";
import { X } from "@/components/icons";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { PanelHeading, PanelRow, PanelTabs, SidePanel } from "@/components/shell/page";
import { useShelvesContext } from "@/lib/library/useShelves";
import { useBookOutline } from "@/lib/library/useBookOutline";
import { removeFromQueue, useQueue } from "@/lib/shell/queue";
import { useReaderSession } from "@/lib/shell/reader-session";
import { hasRpc } from "@/lib/ai/rpc";
import { book } from "@/lib/book/bridge";
import { navigate } from "@/lib/shell/nav";
import type { MockItem } from "@/lib/mock-data";
import type { NoteItem } from "@shared/notes/types";
import { buildHome } from "@shared/library/home";

const CHAPTERS = 5;
const BOOKS = 8;

function NextChapters({ item }: { item: MockItem }) {
  const { progress, read } = useLibrary();
  const { chapters } = useBookOutline(item.filePath);
  const at = progress[item.filePath]?.chapter ?? 0;
  const list = chapters?.filter((c) => c.index >= at).slice(0, CHAPTERS) ?? [];
  if (list.length === 0) return null;
  return (
    <section aria-label="In this book">
      <PanelHeading>In this book</PanelHeading>
      {list.map((c) => (
        <PanelRow
          key={c.index}
          title={c.title}
          note={c.index === at ? "You are here" : c.number ? `Chapter ${c.number}` : undefined}
          end={c.index === at ? undefined : `${c.minutes} min`}
          current={c.index === at}
          onClick={() => read(item, c.index === at || !c.paraId ? {} : { reveal: { chapterId: c.id, paraId: c.paraId } })}
        />
      ))}
    </section>
  );
}

function BooksAfter({ current }: { current: MockItem | null }) {
  const { byPath, overview, showBook } = useLibrary();
  const shelves = useShelvesContext();
  const queue = useQueue();

  const suggested = React.useMemo(() => {
    const facts = shelves?.facts ?? [];
    const home = buildHome(facts, (fp) => overview[fp]?.series);
    const series = home.nextInSeries.map((n) => ({ filePath: n.filePath, note: `Next in ${overview[n.filePath]?.series?.name ?? "its series"}` }));
    const later = facts.filter((f) => f.shelf === "read-later").map((f) => ({ filePath: f.filePath, note: f.author }));
    const reading = home.continueReading.map((fp) => ({ filePath: fp, note: byPath.get(fp)?.author ?? "" }));
    return [...series, ...later, ...reading];
  }, [shelves?.facts, overview, byPath]);

  const seen = new Set([current?.filePath]);
  const rows: { item: MockItem; note: string; queued: boolean }[] = [];
  for (const r of [...queue.map((filePath) => ({ filePath, note: "", queued: true })), ...suggested.map((s) => ({ ...s, queued: false }))]) {
    const item = byPath.get(r.filePath);
    if (!item || seen.has(r.filePath) || rows.length >= BOOKS) continue;
    seen.add(r.filePath);
    rows.push({ item, note: r.note || item.author, queued: r.queued });
  }
  if (rows.length === 0) return null;
  return (
    <section aria-label="Books after this">
      <PanelHeading>{current ? "Books after this" : "What to read"}</PanelHeading>
      {rows.map(({ item, note, queued }) => (
        <div key={item.id} className="group/q relative">
          <PanelRow lead={<Cover src={item.cover} title={item.title} className="w-8 rounded-xs" />} title={item.title} note={note} onClick={() => showBook(item)} />
          {queued && (
            <button
              type="button"
              aria-label={`Take ${item.title} out of up next`}
              title="Take out of up next"
              onClick={() => removeFromQueue(item.filePath)}
              className="focus-ring absolute top-1/2 right-1 grid size-8 -translate-y-1/2 place-items-center rounded-md bg-fill-secondary text-label-secondary opacity-0 transition-opacity duration-150 group-hover/q:opacity-100 hover:text-label focus-visible:opacity-100"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function BookHighlights({ item }: { item: MockItem }) {
  const { read } = useLibrary();
  // Read again after a visit to the reader.
  const reading = useReaderSession()?.shown;
  const [notes, setNotes] = React.useState<NoteItem[] | null>(null);
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    void book.notes(item.filePath).then((n) => alive && setNotes(n), () => alive && setNotes([]));
    return () => { alive = false; };
  }, [item.filePath, reading]);
  const list = notes?.filter((n) => n.text) ?? [];
  if (notes && list.length === 0) {
    return <p className="px-2 pt-4 text-base text-label-secondary">Nothing highlighted in {item.title} yet. Select a sentence while you read to keep it here.</p>;
  }
  return (
    <div className="pt-2">
      {list.map((n) => (
        <button
          key={n.key}
          type="button"
          onClick={() => n.ref && read(item, { reveal: n.ref })}
          className="focus-ring block w-full rounded-md px-2 py-3 text-left transition-colors duration-150 hover:bg-fill-secondary"
        >
          <span className="line-clamp-5 font-book text-lg text-pretty text-label">{n.text}</span>
          {n.note && <span className="mt-1 block text-sm text-label">{n.note}</span>}
          <span className="mt-1.5 block truncate text-xs text-label-secondary">{n.chapterTitle}</span>
        </button>
      ))}
      <button type="button" onClick={() => navigate({ view: "notebook", book: item.filePath })} className="focus-ring m-2 rounded-sm text-base font-semibold text-brand hover:underline">
        Open the notebook
      </button>
    </div>
  );
}

export function UpNextPanel() {
  const { current } = useLibrary();
  const [tab, setTab] = React.useState<"next" | "highlights">("next");
  return (
    <SidePanel label="Up next">
      <PanelTabs
        label="Side panel"
        className="px-5 pt-4"
        value={tab}
        onValueChange={setTab}
        tabs={[{ value: "next", label: "Up next" }, { value: "highlights", label: "Highlights" }]}
      />
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-3 pb-5">
          {tab === "next" ? (
            <>
              {current && <NextChapters key={current.filePath} item={current} />}
              <BooksAfter current={current} />
            </>
          ) : current ? (
            <BookHighlights key={current.filePath} item={current} />
          ) : (
            <p className="px-2 pt-4 text-base text-label-secondary">Highlights of the book you are reading show up here.</p>
          )}
        </div>
      </ScrollArea>
    </SidePanel>
  );
}

