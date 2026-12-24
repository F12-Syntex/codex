"use client";

/** Notebook: highlights, quotes, bookmarks and words from one book or all of them. */

import * as React from "react";
import { filterNotes } from "@shared/notes/format";
import type { HighlightColor, NoteItem } from "@shared/notes/types";
import { ColorFilter } from "@/app/quotes/components/color-filter";
import { NoteRow, QUOTE_KINDS } from "@/app/quotes/components/note-row";
import { NotebookPanel } from "@/app/quotes/components/notebook-panel";
import { useNotebook } from "@/app/quotes/components/useNotebook";
import { WordList } from "@/app/quotes/components/word-list";
import { BookPicker } from "@/components/pages/book-picker";
import { useLibrary } from "@/components/shell/library-context";
import { Page, PageHeader } from "@/components/shell/page";
import { MenuSelect } from "@/components/ui/menu-select";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useVocabDeck } from "@/lib/assistant/useVocab";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";

const TABS = [
  { value: "highlights", label: "Highlights" },
  { value: "quotes", label: "Quotes" },
  { value: "bookmarks", label: "Bookmarks" },
  { value: "words", label: "Words" },
] as const;
type Tab = (typeof TABS)[number]["value"];

const EMPTY: Record<Tab, string> = {
  highlights: "Select a sentence while you read and pick a colour. It is kept here, with any note you write on it.",
  quotes: "Select a passage while you read and save it as a quote. It is kept here with who said it.",
  bookmarks: "Bookmark a page while you read to find it again here.",
  words: "Select a word while you read and save it. It is kept here with its meaning, and comes back for review.",
};
const KIND_OPTIONS = [{ value: "all", label: "All kinds" }, ...Object.entries(QUOTE_KINDS).map(([value, label]) => ({ value, label }))];

/** A comment on a paragraph is listed with the highlights: both are what you marked and wrote. */
const inTab = (n: NoteItem, tab: Tab) =>
  tab === "highlights" ? n.kind === "highlight" || n.kind === "note" : tab === "quotes" ? n.kind === "quote" : tab === "bookmarks" && n.kind === "bookmark";

const has = (text: string | null | undefined, q: string) => !!text && text.toLowerCase().includes(q);

export function NotebookPage({ book, tab: wanted }: { book?: string; tab?: string }) {
  const { byPath } = useLibrary();
  const tab: Tab = TABS.find((t) => t.value === wanted)?.value ?? "highlights";
  const about = (book && byPath.get(book)) || null;
  const filePath = about?.filePath;
  const notebook = useNotebook(filePath);
  const deck = useVocabDeck(filePath);
  const [query, setQuery] = React.useState("");
  const [color, setColor] = React.useState<HighlightColor | null>(null);
  const [kind, setKind] = React.useState("all");
  const [cardKey, setCardKey] = React.useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const all = React.useMemo(() => notebook.items ?? [], [notebook.items]);
  const mine = React.useMemo(() => all.filter((n) => inTab(n, tab)), [all, tab]);
  const shown = React.useMemo(() => {
    const words = q.split(/\s+/).filter(Boolean);
    return mine.filter((n) =>
      (tab !== "highlights" || !color || n.color === color) &&
      (tab !== "quotes" || kind === "all" || notebook.quotes?.get(n.ids[0])?.kind === kind) &&
      // The book's title counts too when every book is shown.
      words.every((w) => has(n.bookTitle, w) || filterNotes([n], { kind: "all", color: null, query: w }).length > 0));
  }, [mine, q, tab, color, kind, notebook.quotes]);
  const words = q ? deck.items.filter((w) => [w.term, w.definition, w.translation, w.context].some((t) => has(t, q))) : deck.items;

  const shareable = all.filter((n) => (n.kind === "highlight" || n.kind === "quote") && n.text);
  const card = shareable.find((n) => n.key === cardKey) ?? shown.find((n) => shareable.includes(n)) ?? shareable[0] ?? null;

  const total = tab === "words" ? deck.items.length : mine.length;
  const visible = tab === "words" ? words.length : shown.length;
  const loading = tab === "words" ? deck.loading && total === 0 : !notebook.items && !notebook.failed;
  const label = tab.slice(0, -1);
  const note = loading ? "Loading" : visible === total ? plural(total, label) : `${visible} of ${plural(total, label)}`;

  const go = (next: { book?: string; tab?: string }) =>
    navigate({ view: "notebook", ...(filePath ? { book: filePath } : {}), tab, ...next }, { replace: true });

  return (
    <Page
      panel={<NotebookPanel about={about} card={card} hasNotes={all.length > 0} />}
      className="@container"
    >
      <PageHeader title="Notebook" note={note}>
        <BookPicker
          value={filePath ?? null}
          onPick={(b) => go({ book: b.filePath })}
          allLabel="All books"
          onPickAll={() => navigate({ view: "notebook", tab }, { replace: true })}
          className="max-w-52"
        />
        <SearchField value={query} onChange={setQuery} placeholder="Search notes" className="w-55" />
      </PageHeader>
      <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SegmentedControl<Tab> aria-label="What to show" value={tab} onValueChange={(t) => go({ tab: t })} options={[...TABS]} />
        {tab === "highlights" && total > 0 && <ColorFilter value={color} onChange={setColor} />}
        {tab === "quotes" && total > 0 && <MenuSelect label="Kind of quote" value={kind} onValueChange={setKind} options={KIND_OPTIONS} />}
      </div>

      {tab === "words"
        ? total > 0 && <WordList deck={deck} words={words} about={about} />
        : (
          <ul>
            {shown.map((n) => (
              <NoteRow
                key={n.key}
                note={n}
                info={n.kind === "quote" ? notebook.quotes?.get(n.ids[0]) : undefined}
                showBook={!about}
                onCard={card?.key === n.key}
                onMakeCard={() => setCardKey(n.key)}
                actions={notebook}
              />
            ))}
          </ul>
        )}
      {tab !== "words" && notebook.failed && !notebook.items && <p className="py-4 text-base text-label-secondary">Couldn&apos;t load your notes. Open the notebook again in a moment.</p>}
      {!loading && !notebook.failed && total === 0 && <p className="max-w-md py-4 text-base text-label-secondary">{EMPTY[tab]}</p>}
      {total > 0 && visible === 0 && <p className="py-4 text-base text-label-secondary">Nothing matches.</p>}
    </Page>
  );
}
