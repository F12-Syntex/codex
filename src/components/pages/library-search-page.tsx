"use client";

/**
 * Search inside books — the text of the whole library, limited to what has been read.
 *
 * Results are grouped per book like 21st.dev "Tool Search Code" (chatcn, id 45587: file heading,
 * match count, lines with the match marked), rebuilt on Codex tokens.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, ChevronDown, Loader2, SearchX, TextSearch, TriangleAlert } from "@/components/icons";
import type { SnippetPart, TextHit, TextSearchBook } from "@shared/search/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchField } from "@/components/ui/search-field";
import { Switch } from "@/components/ui/switch";
import type { MockItem } from "@/lib/mock-data";
import { textSearch } from "@/lib/search/bridge";
import { useTextIndexStatus, useTextSearch } from "@/lib/search/useTextSearch";
import { cn } from "@/lib/utils";

interface LibrarySearchPageProps {
  query: string;
  onQueryChange: (query: string) => void;
  /** Library items, for covers. */
  items: MockItem[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const hitKey = (filePath: string, h: TextHit) => `${filePath}\n${h.chapterId}\n${h.paraId}`;

export function LibrarySearchPage({ query, onQueryChange, items }: LibrarySearchPageProps) {
  const [includeUnread, setIncludeUnread] = useState(false);
  const [expanded, setExpanded] = useState<{ key: string; hits: Record<string, TextHit[]> }>({ key: "", hits: {} });
  const [active, setActive] = useState<{ key: string; index: number }>({ key: "", index: -1 });
  const [openError, setOpenError] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const status = useTextIndexStatus();
  const search = useTextSearch(query, includeUnread, status?.indexed ?? 0);
  const { result, stale, key } = search;
  const itemByPath = useMemo(() => new Map(items.map((i) => [i.filePath, i])), [items]);

  useEffect(() => fieldRef.current?.focus(), []);

  // Expanded books and the keyboard position belong to one set of results.
  const more = expanded.key === key ? expanded.hits : null;
  const activeIndex = active.key === key ? active.index : -1;

  const rows = useMemo(
    () => (result?.books ?? []).flatMap((b) => (more?.[b.filePath] ?? b.hits).map((hit) => ({ filePath: b.filePath, hit }))),
    [result, more],
  );
  const activeKey = rows[activeIndex] ? hitKey(rows[activeIndex].filePath, rows[activeIndex].hit) : null;

  useEffect(() => {
    if (activeKey) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  const open = useCallback((filePath: string, hit: TextHit) => {
    setOpenError(null);
    textSearch.open(filePath, hit).catch(() => setOpenError("This book couldn't be opened. Its file may have been moved."));
  }, []);

  const showAll = async (book: TextSearchBook) => {
    if (!result) return;
    const hits = await textSearch
      .book(book.filePath, { query: search.query, includeUnread: search.includeUnread, partial: result.partial })
      .catch(() => null);
    if (hits) setExpanded((prev) => ({ key, hits: { ...(prev.key === key ? prev.hits : {}), [book.filePath]: hits } }));
  };
  const showLess = (book: TextSearchBook) =>
    setExpanded((prev) => ({ key: prev.key, hits: Object.fromEntries(Object.entries(prev.hits).filter(([fp]) => fp !== book.filePath)) }));

  const onFieldKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || stale || rows.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive({ key, index: Math.max(0, Math.min(rows.length - 1, activeIndex + step)) });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[Math.max(0, activeIndex)];
      open(row.filePath, row.hit);
    }
  };

  const waiting = status ? status.total - status.indexed - status.skipped : 0;
  const hasQuery = query.trim().length >= 2;
  const summary = result && result.total > 0
    ? `${plural(result.total, "passage")} in ${plural(result.matchedBooks, "book")}`
    : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 px-8 pt-6 pb-4">
        <h1 className="text-large-title animate-blur-in text-label">Search inside books</h1>
        <div className="mt-4 flex max-w-3xl items-center gap-5" onKeyDown={onFieldKeyDown}>
          <SearchField
            ref={fieldRef}
            value={query}
            onChange={onQueryChange}
            placeholder="A word, a name, or a “quoted phrase”"
            className="h-10 px-4"
            trailing={hasQuery && stale ? <Loader2 className="size-3.5 animate-spin text-label-tertiary" /> : undefined}
          />
          <label className="flex shrink-0 cursor-pointer items-center gap-2.5 text-sm text-label-secondary">
            <Switch size="sm" checked={includeUnread} onCheckedChange={setIncludeUnread} />
            Include unread parts
          </label>
        </div>

        {waiting > 0 && status && (
          <div className="mt-4 flex max-w-3xl items-center gap-3 text-xs text-label-secondary">
            <ProgressBar value={((status.total - waiting) / status.total) * 100} className="w-32" />
            <span className="tabular-nums">
              Preparing your library: {(status.total - waiting).toLocaleString()} of {plural(status.total, "book")} ready to search
            </span>
          </div>
        )}
        {openError && (
          <p role="alert" className="mt-4 flex items-center gap-2 text-xs text-danger">
            <TriangleAlert className="size-3.5" strokeWidth={2} />
            {openError}
          </p>
        )}
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div ref={listRef} className={cn("max-w-3xl px-8 pb-32 transition-opacity duration-150", stale && result && "opacity-60")}>
          <p aria-live="polite" className={cn("text-xs text-label-secondary", summary && "pb-3")}>
            {summary}
            {summary && result?.partial && ". No passage has all of those words, so these have some of them."}
          </p>

          {hasQuery && result?.books.map((book) => {
            const all = more?.[book.filePath];
            const hits = all ?? book.hits;
            const item = itemByPath.get(book.filePath);
            return (
              <section key={book.filePath} aria-label={book.title} className="border-t border-separator py-4">
                <div className="flex items-center gap-3 pb-2">
                  <div className="hairline relative h-12 w-8 shrink-0 overflow-hidden rounded-xs shadow-sm">
                    {item?.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.cover} alt="" loading="lazy" className="size-full bg-fill-tertiary object-cover" />
                    ) : (
                      <div className="size-full bg-fill-tertiary" style={item ? { background: item.gradient } : undefined} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-headline truncate text-label">{book.title}</h2>
                    {book.author && <p className="truncate text-xs text-label-secondary">{book.author}</p>}
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-label-secondary">{plural(book.count, "match", "matches")}</span>
                </div>

                <ul className="flex flex-col gap-0.5">
                  {hits.map((hit) => (
                    <HitRow
                      key={hitKey(book.filePath, hit)}
                      hit={hit}
                      active={activeKey === hitKey(book.filePath, hit)}
                      onOpen={() => open(book.filePath, hit)}
                    />
                  ))}
                </ul>

                {(all || book.count > book.hits.length) && (
                  <div className="flex items-center gap-3 pt-1 pl-8">
                    <Button variant="ghost" size="xs" onClick={() => (all ? showLess(book) : void showAll(book))}>
                      <ChevronDown className={cn("transition-transform duration-200 ease-apple", all && "rotate-180")} />
                      {all ? "Show fewer" : `Show all ${book.count.toLocaleString()}`}
                    </Button>
                    {all && all.length < book.count && (
                      <span className="text-xs text-label-secondary">First {all.length.toLocaleString()} shown</span>
                    )}
                  </div>
                )}
              </section>
            );
          })}

          {hasQuery && result && result.books.length > 0 && result.matchedBooks > result.books.length && (
            <p className="border-t border-separator pt-4 text-xs text-label-secondary">
              {plural(result.matchedBooks - result.books.length, "more book")} matched. Add a word to narrow it down.
            </p>
          )}

          {!hasQuery && (
            <EmptyState
              className="pt-20"
              icon={<TextSearch strokeWidth={1.75} />}
              title="Find any passage you've read"
              description="Results stop where you stopped reading, so nothing here spoils a book."
            />
          )}
          {hasQuery && search.error && !stale && (
            <EmptyState className="pt-20" icon={<TriangleAlert strokeWidth={1.75} />} title="Search didn't work" description="Try again in a moment. If it keeps happening, restart Codex." />
          )}
          {hasQuery && !stale && result?.total === 0 && (
            <NoMatches
              searchedBooks={result.searchedBooks}
              waiting={waiting}
              includeUnread={includeUnread}
              onIncludeUnread={() => setIncludeUnread(true)}
            />
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function Snippet({ parts }: { parts: SnippetPart[] }) {
  return parts.map((p, i) =>
    p.hit ? (
      <mark key={i} className="rounded-xs bg-brand/20 px-0.5 font-medium text-label">{p.text}</mark>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  );
}

function HitRow({ hit, active, onOpen }: { hit: TextHit; active: boolean; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-active={active}
        onClick={onOpen}
        className={cn(
          "focus-ring group/hit block w-full rounded-md py-2 pr-3 pl-11 text-left transition-colors duration-150 hover:bg-fill-quaternary",
          active && "bg-fill-secondary hover:bg-fill-secondary",
        )}
      >
        <span className="flex items-center gap-2 text-xs text-label-secondary">
          <span className="truncate">{hit.chapterTitle || `Section ${hit.chapterIndex + 1}`}</span>
          {hit.unread && <Badge variant="warning">Unread</Badge>}
        </span>
        <span className="mt-0.5 block text-sm leading-relaxed text-label">
          <Snippet parts={hit.snippet} />
        </span>
      </button>
    </li>
  );
}

function NoMatches({
  searchedBooks, waiting, includeUnread, onIncludeUnread,
}: { searchedBooks: number; waiting: number; includeUnread: boolean; onIncludeUnread: () => void }) {
  if (includeUnread) {
    return (
      <EmptyState
        className="pt-20"
        icon={<SearchX strokeWidth={1.75} />}
        title="No matches"
        description={waiting > 0 ? "Some books aren't ready to search yet. This updates as they are." : "Check the spelling, or try fewer words."}
      />
    );
  }
  // Never say whether the unread parts have a match: that alone can be a spoiler.
  return (
    <EmptyState
      className="pt-20"
      icon={<BookOpenText strokeWidth={1.75} />}
      title={searchedBooks === 0 ? "Nothing read yet" : "No matches in what you've read"}
      description={
        searchedBooks === 0
          ? "Books appear here as you read them. You can also search everything, spoilers included."
          : `Searched the parts you've read of ${plural(searchedBooks, "book")}.`
      }
      action={<Button variant="secondary" onClick={onIncludeUnread}>Include unread parts</Button>}
    />
  );
}
