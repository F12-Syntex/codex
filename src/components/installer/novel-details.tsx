"use client";

/** One novel found online: what it is, and which chapters to download. */

import * as React from "react";
import { ArrowLeft } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changeDownloads, useDownloads } from "@/lib/installer-downloads";
import { errorText } from "@/lib/library/files";
import { plural } from "@/lib/stats/format";
import { RemoteCover } from "./remote-cover";

/** The chosen chapters, or null when the numbers make no sense. Empty fields mean first and last. */
function chapterRange(from: string, to: string, total: number): { first: number; last: number } | null {
  const first = from ? parseInt(from, 10) : 1;
  const last = to ? Math.min(total, parseInt(to, 10)) : total;
  return first >= 1 && last >= first ? { first, last } : null;
}

/** What to call part of a novel: by the numbers in its titles, which drift from places in the list. */
function partName(chapters: readonly { title: string }[], first: number, last: number): string {
  const number = (title: string) => /^chapter\s+(\d+)/i.exec(title)?.[1];
  const from = number(chapters[0].title) ?? String(first);
  const to = number(chapters[chapters.length - 1].title) ?? String(last);
  return first === last ? `chapter ${from}` : `chapters ${from} to ${to}`;
}

export function NovelDetails({ sourceId, result, onBack }: { sourceId: string; result: InstallerSearchResult; onBack: () => void }) {
  const [info, setInfo] = React.useState<InstallerNovelInfo | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const { rows } = useDownloads();

  React.useEffect(() => {
    let live = true;
    window.electronAPI?.installerNovelInfo(sourceId, result.url).then(
      (i) => { if (live) setInfo(i); },
      (e) => { if (live) setError(errorText(e)); },
    );
    return () => { live = false; };
  }, [sourceId, result.url]);

  const title = info?.title ?? result.title;
  const range = info && chapterRange(from, to, info.chapters.length);
  const queued = rows.some((d) => d.novel_url === info?.url && (d.status === "queued" || d.status === "downloading"));

  const download = async () => {
    if (!info || !range) return;
    setError(null);
    const chapters = info.chapters.slice(range.first - 1, range.last);
    // A book of its own: it must not pass for the whole novel.
    const part = chapters.length < info.chapters.length
      ? ` (${partName(chapters, range.first, range.last)})` : "";
    try {
      await changeDownloads((api) => api.installerQueueDownload(sourceId, { ...info, title: info.title + part, chapters, totalChapters: chapters.length }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const facts = info && [plural(info.chapters.length, "chapter"), info.status.toLowerCase(), info.rating && `rated ${info.rating}`].filter(Boolean).join(", ");
  return (
    <div className="pt-7">
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2"><ArrowLeft /> All results</Button>
      <div className="mt-4 flex items-start gap-8">
        <RemoteCover src={info?.thumbnail ?? result.thumbnail} title={title} className="w-44" />
        <div className="min-w-0 flex-1">
          <h1 className="text-large-title text-balance text-label">{title}</h1>
          <p className="mt-1.5 text-base text-label-secondary">{info?.author || result.author || "Unknown author"}</p>
          {facts && <p className="mt-1 text-base text-label-secondary">{facts}</p>}
          {!info && !error && <p role="status" className="mt-6 text-base text-label-secondary">Loading its chapters</p>}
          {info && (
            <form className="mt-6 flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); void download(); }}>
              <label className="text-base text-label" htmlFor="chapter-from">Chapters</label>
              <Input id="chapter-from" type="number" min={1} max={info.chapters.length} placeholder="1" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From chapter" className="w-22 tabular-nums" />
              <span className="text-base text-label-secondary">to</span>
              <Input type="number" min={1} max={info.chapters.length} placeholder={String(info.chapters.length)} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To chapter" className="w-22 tabular-nums" />
              <Button type="submit" disabled={queued || !range}>
                {queued ? "Downloading" : range ? `Download ${plural(range.last - range.first + 1, "chapter")}` : "Check the numbers"}
              </Button>
            </form>
          )}
          {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
          {info?.description && <p className="mt-7 max-w-prose text-base whitespace-pre-line text-label">{info.description}</p>}
          {info && info.genres.length > 0 && <p className="mt-4 max-w-prose text-sm text-label-secondary">{info.genres.join(", ")}</p>}
        </div>
      </div>
    </div>
  );
}
