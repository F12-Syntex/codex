"use client";

/** Search the text of every book, the story wikis and the shelves, never past where you stopped reading. */

import * as React from "react";
import { Loader2, Search, X } from "@/components/icons";
import { EmptyNote } from "@/components/content/empty-note";
import { Marked } from "@/components/content/search/marked";
import { SearchStart } from "@/components/content/search/search-start";
import { BookHits } from "@/components/content/search/text-results";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { Page } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Switch } from "@/components/ui/switch";
import { useRecentSearches } from "@/lib/library/recent-searches";
import { useWikiMatches } from "@/lib/library/useWikiMatches";
import { textSearch } from "@/lib/search/bridge";
import { useTextIndexStatus, useTextSearch } from "@/lib/search/useTextSearch";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import { fold } from "@shared/library/palette";
import type { TextHit, TextSearchBook } from "@shared/search/types";

const MAX_BOOKS = 8;
/** Wikis looked through: the books read last. */
const MAX_WIKIS = 12;
const hitKey = (filePath: string, h: TextHit) => `${filePath}\n${h.chapterId}\n${h.paraId}`;

export function LibrarySearchPage({ query, onQueryChange }: { query: string; onQueryChange: (query: string) => void }) {
  const { items, byPath, ctx, overview, showBook, read } = useLibrary();
  const [includeUnread, setIncludeUnread] = React.useState(false);
  const [expanded, setExpanded] = React.useState<{ key: string; hits: Record<string, TextHit[]> }>({ key: "", hits: {} });
  const [active, setActive] = React.useState<{ key: string; index: number }>({ key: "", index: -1 });
  const [openError, setOpenError] = React.useState(false);
  const { recent, remember, forget } = useRecentSearches();
  const fieldRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => fieldRef.current?.focus(), []);

  const status = useTextIndexStatus();
  const search = useTextSearch(query, includeUnread, status?.indexed ?? 0);
  const { result, stale, key } = search;
  const hasQuery = query.trim().length >= 2;

  const wikiBooks = React.useMemo(
    () => items.filter((i) => ctx.lastRead(i)).sort((a, b) => (ctx.lastRead(b) ?? 0) - (ctx.lastRead(a) ?? 0)).slice(0, MAX_WIKIS),
    [items, ctx],
  );
  const wiki = useWikiMatches(query, wikiBooks);
  const books = React.useMemo(() => {
    const words = fold(query.trim()).split(/\s+/).filter(Boolean);
    if (!hasQuery) return [];
    return items.filter((i) => {
      const hay = fold([i.title, i.author, overview[i.filePath]?.series?.name ?? "", ...(overview[i.filePath]?.genres ?? [])].join(" "));
      return words.every((w) => hay.includes(w));
    });
  }, [items, overview, query, hasQuery]);

  // Books opened out and the keyboard position belong to one set of results.
  const more = expanded.key === key ? expanded.hits : null;
  const activeIndex = active.key === key ? active.index : -1;
  const rows = React.useMemo(
    () => (result?.books ?? []).flatMap((b) => (more?.[b.filePath] ?? b.hits).map((hit) => ({ filePath: b.filePath, hit }))),
    [result, more],
  );
  const activeKey = rows[activeIndex] ? hitKey(rows[activeIndex].filePath, rows[activeIndex].hit) : null;
  React.useEffect(() => {
    if (activeKey) listRef.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  const open = (filePath: string, hit: TextHit) => {
    setOpenError(false);
    remember(query);
    const item = byPath.get(filePath);
    if (item) read(item, { reveal: { chapterId: hit.chapterId, paraId: hit.paraId } });
    else textSearch.open(filePath, hit).catch(() => setOpenError(true));
  };
  const showAll = async (book: TextSearchBook) => {
    if (!result) return;
    const hits = await textSearch.book(book.filePath, { query: search.query, includeUnread: search.includeUnread, partial: result.partial }).catch(() => null);
    if (hits) setExpanded((prev) => ({ key, hits: { ...(prev.key === key ? prev.hits : {}), [book.filePath]: hits } }));
  };
  const showLess = (book: TextSearchBook) =>
    setExpanded((prev) => ({ key: prev.key, hits: Object.fromEntries(Object.entries(prev.hits).filter(([fp]) => fp !== book.filePath)) }));

  const onFieldKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && query) {
      e.preventDefault();
      onQueryChange("");
      return;
    }
    if (stale || rows.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive({ key, index: Math.max(0, Math.min(rows.length - 1, activeIndex + (e.key === "ArrowDown" ? 1 : -1))) });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[Math.max(0, activeIndex)];
      open(row.filePath, row.hit);
    }
  };

  const waiting = status ? status.total - status.indexed - status.skipped : 0;
  const places = result && result.total > 0
    ? `${plural(result.total, "place")} in ${plural(result.matchedBooks, "book")}.${result.partial ? " None has all of those words, so these have some of them." : ""}${includeUnread ? "" : " Only as far as you have read."}`
    : null;

  return (
    <Page
      bar={
        <div className="flex h-18 shrink-0 items-center gap-4.5 border-b border-separator pr-6 pl-8">
          <Search className="size-5 shrink-0 text-brand" />
          <input
            ref={fieldRef}
            type="text"
            role="searchbox"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onFieldKeyDown}
            aria-label="Search your books"
            placeholder="A word, a name, or a “quoted phrase”"
            spellCheck={false}
            className="text-title h-full min-w-0 flex-1 bg-transparent text-label outline-none placeholder:font-medium placeholder:text-label-tertiary"
          />
          {hasQuery && stale && <Loader2 aria-label="Searching" className="size-4 shrink-0 animate-spin text-label-secondary" />}
          {query && (
            <Button variant="ghost" size="icon-sm" aria-label="Clear search" title="Clear search" onClick={() => { onQueryChange(""); fieldRef.current?.focus(); }}><X /></Button>
          )}
        </div>
      }
    >
      <div ref={listRef}>
        {waiting > 0 && status && (
          <div role="status" className="flex items-center gap-3 pt-5 text-sm text-label-secondary">
            <ProgressBar value={((status.total - waiting) / status.total) * 100} className="w-32" />
            <span className="tabular-nums">Getting your books ready to search, {status.total - waiting} of {status.total}</span>
          </div>
        )}
        {openError && <p role="alert" className="pt-5 text-sm text-danger">This book couldn’t be opened. Its file may have been moved.</p>}
        {!hasQuery && <SearchStart recent={recent} onSearch={onQueryChange} onForget={forget} />}

        {hasQuery && (
          <section aria-label="In the text" className={cn("pt-7 transition-opacity duration-150", stale && result && "opacity-60")}>
            <div className="flex items-end justify-between gap-6 pb-4">
              <div className="min-w-0">
                <h2 className="text-title text-label">In the text</h2>
                <p aria-live="polite" className="mt-1.5 text-base text-label-secondary">{places}</p>
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2.5 text-sm text-label">
                Search ahead of where I am
                <Switch checked={includeUnread} onCheckedChange={setIncludeUnread} aria-label="Search ahead of where I am" />
              </label>
            </div>
            {result?.books.map((book) => (
              <BookHits
                key={book.filePath}
                book={book}
                item={byPath.get(book.filePath)}
                all={more?.[book.filePath]}
                isActive={(hit) => activeKey === hitKey(book.filePath, hit)}
                onOpen={(hit) => open(book.filePath, hit)}
                onShowBook={() => { const item = byPath.get(book.filePath); if (item) showBook(item); }}
                onShowAll={() => void showAll(book)}
                onShowLess={() => showLess(book)}
              />
            ))}
            {result && result.books.length > 0 && result.matchedBooks > result.books.length && (
              <p className="border-t border-separator pt-4 text-sm text-label-secondary">{plural(result.matchedBooks - result.books.length, "more book")} matched. Add a word to narrow it down.</p>
            )}
            {search.error && !stale && <EmptyNote title="The search didn’t work">Try again in a moment. If it keeps happening, restart Codex.</EmptyNote>}
            {!stale && result?.total === 0 && <NoPlaces searched={result.searchedBooks} waiting={waiting} everything={includeUnread} onEverything={() => setIncludeUnread(true)} />}
          </section>
        )}

        {hasQuery && wiki.length > 0 && (
          <section aria-label="Story wiki" className="pt-9">
            <h2 className="text-title mb-2 text-label">Story wiki</h2>
            <div className="-mx-3 grid grid-cols-2 gap-x-7">
              {wiki.map((w) => (
                <button key={`${w.item.id}:${w.id}`} type="button" onClick={() => { remember(query); navigate({ view: "wiki", book: w.item.filePath, entryId: w.id }); }} className="focus-ring min-w-0 rounded-md px-3 py-2 text-left hover:bg-fill-tertiary">
                  <span className="block truncate text-headline text-label"><Marked text={w.name} query={query} /></span>
                  <span className="line-clamp-2 text-xs text-label-secondary">{w.about || w.item.title}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {books.length > 0 && (
          <section aria-label="Books" className="pt-9">
            <h2 className="text-title mb-2 text-label">Books</h2>
            <div className="-mx-2 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-4">
              {books.slice(0, MAX_BOOKS).map((item) => (
                <button key={item.id} type="button" onClick={() => { remember(query); showBook(item); }} className="focus-ring flex min-w-0 items-center gap-3 rounded-md p-2 text-left hover:bg-fill-tertiary">
                  <Cover src={item.cover} title={item.title} className="w-10 rounded-xs" />
                  <span className="min-w-0">
                    <span className="block truncate text-headline text-label"><Marked text={item.title} query={query} /></span>
                    <span className="block truncate text-xs text-label-secondary"><Marked text={item.author} query={query} /></span>
                  </span>
                </button>
              ))}
            </div>
            {books.length > MAX_BOOKS && <p className="pt-2 text-sm text-label-secondary">{plural(books.length - MAX_BOOKS, "more book")} matched. Add a word to narrow it down.</p>}
          </section>
        )}
      </div>
    </Page>
  );
}

function NoPlaces({ searched, waiting, everything, onEverything }: { searched: number; waiting: number; everything: boolean; onEverything: () => void }) {
  if (everything) {
    return <EmptyNote title="Nothing found in the text">{waiting > 0 ? "Some books aren’t ready to search yet. This fills in as they are." : "Check the spelling, or try fewer words."}</EmptyNote>;
  }
  // Never say whether the parts ahead have a match: that alone can be a spoiler.
  return (
    <EmptyNote title={searched === 0 ? "You haven’t read anything yet" : "Nothing in what you have read"} action={<Button variant="secondary" size="sm" onClick={onEverything}>Search everything</Button>}>
      {searched === 0
        ? "Books can be searched as far as you have read them. You can also search everything, spoilers included."
        : `Codex looked through the parts you have read of ${plural(searched, "book")}.`}
    </EmptyNote>
  );
}
