"use client";

import { AlertCircle, Check, Clock, X } from "@/components/icons";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { WatchedFoldersGroup } from "@/components/settings/library-files";
import { dismissProblem, useImportLog } from "@/lib/library/import-log";
import type { MockItem } from "@/lib/mock-data";
import { BOOK_SHELVES } from "@/lib/shell/nav";
import { addedMs } from "@shared/library/browse";
import { AddBooksRow } from "./add-books-row";

const RECENT = 6;
const shelfName = (view: string) => BOOK_SHELVES.find((s) => s.id === view)?.label ?? "Bookshelf";
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const day = (item: MockItem) => new Date(addedMs(item.addedAt)).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function Row({ icon, title, note, children, end }: { icon: React.ReactNode; title: string; note: string; children?: React.ReactNode; end?: React.ReactNode }) {
  return (
    <li className="flex min-h-15 items-center gap-4 py-2">
      <span className="grid size-6 shrink-0 place-items-center text-label-secondary [&_svg]:size-4.5">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-headline text-label">{title}</span>
        <span className="block text-xs text-label-secondary tabular-nums">{note}</span>
        {children}
      </span>
      {end}
    </li>
  );
}

export function ImportTab() {
  const { items, byPath, showBook } = useLibrary();
  const log = useImportLog();
  const now = log.added.flatMap((fp) => byPath.get(fp) ?? []);
  // Nothing came in since Codex was opened: show what came in last.
  const latest = now.length ? now : [...items].sort((a, b) => addedMs(b.addedAt) - addedMs(a.addedAt) || b.id - a.id).slice(0, RECENT);
  return (
    <div className="flex flex-col gap-9">
      <AddBooksRow />
      {(latest.length > 0 || log.busy || log.problems.length > 0) && (
        <section aria-label="Coming in">
          <h2 className="text-title mb-1 text-label">{now.length || log.busy || log.problems.length ? "Coming in" : "Added last"}</h2>
          <ul className="[&>li+li]:border-t [&>li+li]:border-separator">
            {log.busy && (
              <Row icon={<Clock />} title="Adding books" note={`${log.busy.done} of ${log.busy.total}`}>
                <ProgressBar value={(log.busy.done / Math.max(1, log.busy.total)) * 100} className="mt-2 max-w-90" />
              </Row>
            )}
            {log.problems.map((p) => (
              <Row
                key={p.id}
                icon={<AlertCircle className="text-danger" />}
                title="Not everything came in"
                note={p.text}
                end={<Button variant="ghost" size="icon-sm" aria-label="Dismiss" title="Dismiss" onClick={() => dismissProblem(p.id)}><X /></Button>}
              />
            ))}
            {latest.map((item) => (
              <Row
                key={item.id}
                icon={<Check />}
                title={fileName(item.filePath)}
                note={now.length ? `Added to ${shelfName(item.view)}` : `Added to ${shelfName(item.view)} on ${day(item)}`}
                end={<Button variant="ghost" size="sm" onClick={() => showBook(item)}>Show book</Button>}
              />
            ))}
          </ul>
        </section>
      )}
      <WatchedFoldersGroup />
    </div>
  );
}
