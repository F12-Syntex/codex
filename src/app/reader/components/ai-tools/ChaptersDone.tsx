"use client";

/** Which chapters are done: totals for each tool, and the chapters around the one being read. */

import { useEffect, useState } from "react";
import { Priority, type ChapterKind, type ChapterStatus } from "@shared/ai/types";
import { Button } from "@/components/ui/button";
import { chapters, hasRpc } from "@/lib/ai/bridge";
import { useBookAIPrefs, useBookAIStatus } from "@/lib/ai/chapters";
import { cn } from "@/lib/utils";
import { KIND_META, KIND_ORDER, kindOn } from "./kind-meta";
import { PanelSection } from "./rows";

const PAGE = 12;

export function ChaptersDone({ filePath, chapterIndex, totalChapters, chapterLabel }: {
  filePath: string;
  chapterIndex: number;
  totalChapters: number;
  chapterLabel: (index: number) => string;
}) {
  const { prefs } = useBookAIPrefs(filePath);
  const { status: book } = useBookAIStatus(filePath);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(() => Math.floor(chapterIndex / PAGE) * PAGE);
  const [rows, setRows] = useState<Record<number, ChapterStatus>>({});
  const on = prefs ? KIND_ORDER.filter((k) => kindOn(prefs, k)) : [];
  const to = Math.min(totalChapters, from + PAGE);

  // `book` is new whenever a chapter finishes, so the rows on show are read again.
  useEffect(() => {
    if (!open || !hasRpc()) return;
    let live = true;
    for (let i = from; i < to; i++) {
      // No kinds: this only reads the state, nothing is queued.
      void chapters.ensure({ filePath, chapterIndex: i, priority: Priority.Prefetch, kinds: [] })
        .then((s) => { if (live) setRows((r) => ({ ...r, [i]: s })); }, () => undefined);
    }
    return () => { live = false; };
  }, [open, filePath, from, to, book]);

  if (on.length === 0 || !book) return null;
  return (
    <PanelSection title="What is done">
      <dl className="space-y-1 pt-1 text-sm tabular-nums">
        {on.map((k) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-label">{KIND_META[k].label}</dt>
            <dd className="text-label-secondary">{book.totals[k].ready} of {book.totals[k].total}</dd>
          </div>
        ))}
      </dl>
      {open && (
        <>
          <ul className="mt-3 divide-y divide-separator border-t border-separator">
            {Array.from({ length: to - from }, (_, n) => from + n).map((i) => (
              <li key={i} className="flex min-h-9 items-center justify-between gap-3 text-sm">
                <span className={cn("min-w-0 truncate", i === chapterIndex ? "font-semibold text-label" : "text-label-secondary")}>{chapterLabel(i)}</span>
                <ChapterNote status={rows[i]} kinds={on} />
              </li>
            ))}
          </ul>
          {totalChapters > PAGE && (
            <div className="mt-2 flex justify-between">
              <Button size="xs" variant="ghost" className="-ml-3" disabled={from === 0} onClick={() => setFrom(Math.max(0, from - PAGE))}>Earlier</Button>
              <Button size="xs" variant="ghost" className="-mr-3" disabled={to >= totalChapters} onClick={() => setFrom(from + PAGE)}>Later</Button>
            </div>
          )}
        </>
      )}
      <Button size="xs" variant="ghost" className="mt-1 -ml-3" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the chapters" : "Chapter by chapter"}</Button>
    </PanelSection>
  );
}

function ChapterNote({ status, kinds }: { status?: ChapterStatus; kinds: ChapterKind[] }) {
  if (!status) return null;
  const states = kinds.map((k) => status.kinds[k]);
  const wanted = states.filter((s) => s !== "skipped" && s !== "off");
  const done = wanted.filter((s) => s === "ready").length;
  const failed = states.includes("error");
  const busy = states.some((s) => s === "running" || s === "queued");
  const text = failed ? "Didn’t work" : busy ? "Working" : wanted.length === 0 ? "Not needed" : done === wanted.length ? "Done" : done ? `${done} of ${wanted.length}` : "Not yet";
  const missing = kinds.filter((k) => !["ready", "skipped", "off"].includes(status.kinds[k])).map((k) => KIND_META[k].label.toLowerCase());
  return <span title={missing.length ? `Not done: ${missing.join(", ")}` : undefined} className={cn("shrink-0 text-xs tabular-nums", failed ? "text-danger" : text === "Done" ? "text-success" : "text-label-secondary")}>{text}</span>;
}
