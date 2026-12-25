"use client";

/** Discover: find a novel online, choose its chapters, and have them made into a book. */

import * as React from "react";
import { DownloadsPanel } from "@/components/installer/downloads-panel";
import { NovelDetails } from "@/components/installer/novel-details";
import { RemoteCover } from "@/components/installer/remote-cover";
import { Page, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/menu-select";
import { SearchField } from "@/components/ui/search-field";
import { errorText } from "@/lib/library/files";

type Source = Awaited<ReturnType<ElectronAPI["installerGetSources"]>>[number];
interface Found { query: string; results: InstallerSearchResult[]; page: number; totalPages: number }

export function InstallerPage() {
  const [sources, setSources] = React.useState<Source[]>([]);
  const [chosen, setChosen] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState<Found | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<InstallerSearchResult | null>(null);
  const source = sources.find((s) => s.id === chosen) ?? sources[0];
  const sourceId = source?.id;
  /** Counts searches: an answer that comes after a newer question is dropped. */
  const asked = React.useRef(0);

  React.useEffect(() => { window.electronAPI?.installerGetSources().then(setSources, () => undefined); }, []);

  const search = async (words: string, page = 1, where = sourceId) => {
    if (!words || !where || !window.electronAPI) return;
    const turn = ++asked.current;
    setSearching(true);
    setFailed(null);
    try {
      const answer = await window.electronAPI.installerSearch(where, words, page);
      if (turn === asked.current) setFound({ query: words, ...answer });
    } catch (e) {
      if (turn === asked.current) setFailed(errorText(e));
    }
    if (turn === asked.current) setSearching(false);
  };

  /** Asks the other site the same thing. */
  const lookIn = (id: string) => {
    setChosen(id);
    setFound(null);
    void search(query.trim(), 1, id);
  };

  if (open && sourceId) {
    return <Page panel={<DownloadsPanel />}><NovelDetails sourceId={sourceId} result={open} onBack={() => setOpen(null)} /></Page>;
  }

  const note = searching ? "Searching" : found
    ? found.results.length === 0 ? `Nothing found for “${found.query}”.` : `Results for “${found.query}”${found.totalPages > 1 ? `, page ${found.page} of ${found.totalPages}` : ""}`
    : "Find a novel online and download it to your library.";
  return (
    <Page panel={<DownloadsPanel />}>
      <PageHeader title="Discover" note={<span role="status">{note}</span>} />
      <form className="mb-7 flex max-w-2xl items-center gap-2" onSubmit={(e) => { e.preventDefault(); void search(query.trim()); }}>
        <SearchField value={query} onChange={setQuery} placeholder={source?.searches === "title and author" ? "Title or author" : "Title"} autoFocus className="min-w-0 flex-1" />
        {sources.length > 1 && (
          <MenuSelect label="Where to look" value={sourceId} onValueChange={lookIn} options={sources.map((s) => ({ value: s.id, label: s.name }))} className="h-9" />
        )}
        <Button type="submit" disabled={searching || !query.trim() || !sourceId}>Search</Button>
      </form>
      {failed && <p role="alert" className="mb-6 text-base text-danger">{failed}</p>}
      {found && found.results.length > 0 && (
        <>
          <ul className={`grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-5 gap-y-7 transition-opacity duration-150 ${searching ? "opacity-50" : ""}`}>
            {found.results.map((r) => (
              <li key={r.url}>
                <button type="button" onClick={() => setOpen(r)} className="focus-ring group block w-full rounded-md text-left">
                  <RemoteCover src={r.thumbnail} title={r.title} className="w-full transition-transform duration-150 ease-apple group-hover:-translate-y-1 motion-reduce:transform-none" />
                  <span className="mt-2 line-clamp-2 block text-sm font-semibold text-label">{r.title}</span>
                  {r.author && <span className="block truncate text-xs text-label-secondary">{r.author}</span>}
                </button>
              </li>
            ))}
          </ul>
          {found.totalPages > 1 && (
            <nav aria-label="Pages of results" className="mt-8 flex gap-2">
              <Button variant="secondary" disabled={searching || found.page <= 1} onClick={() => search(found.query, found.page - 1)}>Previous</Button>
              <Button variant="secondary" disabled={searching || found.page >= found.totalPages} onClick={() => search(found.query, found.page + 1)}>Next</Button>
            </nav>
          )}
        </>
      )}
    </Page>
  );
}
