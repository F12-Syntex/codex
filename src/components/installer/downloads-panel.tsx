"use client";

/** The side panel of Discover: what is downloading, waiting, done or stuck. */

import { useLibrary } from "@/components/shell/library-context";
import { SidePanel } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { changeDownloads, useDownloads } from "@/lib/installer-downloads";

function timeLeft(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds < 60) return ", under a minute left";
  const m = Math.round(seconds / 60);
  return m < 60 ? `, ${m} min left` : `, ${Math.floor(m / 60)} h ${m % 60} min left`;
}

function DownloadRow({ row, live }: { row: InstallerDownloadRow; live?: InstallerDownloadProgress }) {
  const { byPath, read } = useLibrary();
  const running = row.status === "downloading";
  const stopped = row.status === "cancelled";
  const failed = row.status === "failed";
  const waiting = row.status === "queued";
  const book = row.status === "completed" && row.epub_path ? byPath.get(row.epub_path) : undefined;
  const done = live?.current ?? row.current_chapter;
  const total = live?.total ?? row.total_chapters;
  const kept = done > 0 ? `${done} of ${total} chapters are here.` : "";
  const note = running ? `${done} of ${total} chapters${timeLeft(live?.eta)}`
    : waiting ? "Waiting its turn"
    : failed ? `${row.error || "Something went wrong."} ${kept}`
    : stopped ? `Stopped. ${kept}`
    : `${book ? "In your library" : "Downloaded"}${row.error ? `. ${row.error}.` : ""}`;
  return (
    <li className="border-t border-separator px-2 py-3 first:border-t-0">
      <p className="line-clamp-2 text-base font-semibold text-label">{row.novel_title}</p>
      <p className={failed ? "text-xs text-danger" : "text-xs text-label-secondary tabular-nums"}>{note}</p>
      {running && <ProgressBar value={total ? (done / total) * 100 : 0} className="mt-2" />}
      <div className="mt-2 flex gap-2">
        {(running || waiting) && <Button size="xs" variant="secondary" onClick={() => changeDownloads((a) => a.installerCancelDownload(row.id))}>Stop</Button>}
        {book && <Button size="xs" variant="secondary" onClick={() => read(book)}>Read</Button>}
        {(failed || stopped) && <Button size="xs" variant="secondary" onClick={() => changeDownloads((a) => a.installerRetryDownload(row.id))}>{done > 0 ? "Carry on" : "Try again"}</Button>}
        {row.status === "completed" && row.error && <Button size="xs" variant="secondary" onClick={() => changeDownloads((a) => a.installerRetryDownload(row.id))}>Look again</Button>}
        {!running && !waiting && <Button size="xs" variant="ghost" aria-label={`Take ${row.novel_title} off this list`} onClick={() => changeDownloads((a) => a.installerRemoveDownload(row.id))}>Take off the list</Button>}
      </div>
    </li>
  );
}

export function DownloadsPanel() {
  const { rows, live } = useDownloads();
  return (
    <SidePanel label="Downloads">
      <header className="flex min-h-13 items-center justify-between gap-2 px-6 pt-4 pb-2">
        <h2 className="text-title text-label">Downloads</h2>
        {rows.some((r) => r.status === "completed") && <Button size="xs" variant="ghost" onClick={() => changeDownloads((a) => a.installerClearCompleted())}>Clear finished</Button>}
      </header>
      <ScrollArea className="min-h-0 flex-1">
        {rows.length === 0
          ? <p className="px-6 text-sm text-label-secondary">Novels you download are listed here, and added to your library when they are done.</p>
          : <ul className="px-4 pb-4">{rows.map((r) => <DownloadRow key={r.id} row={r} live={live.get(r.id)} />)}</ul>}
      </ScrollArea>
    </SidePanel>
  );
}
