"use client";

/** What a page about one book shows before there is a book: a choice of covers. */

import { Page, PageHeader } from "@/components/shell/page";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import type { MockItem } from "@/lib/mock-data";
import { BookPicker, useBooksByRecency } from "./book-picker";

const SHOWN = 12;

export function ChooseBook({ title, note, onPick }: { title: string; note: string; onPick: (item: MockItem) => void }) {
  const { importFiles } = useLibrary();
  const books = useBooksByRecency();
  if (books.length === 0) {
    return (
      <Page>
        <PageHeader title={title} />
        <p className="max-w-lg text-lg text-label">{note}</p>
        <p className="mt-2 max-w-lg text-base text-label-secondary">Your library is empty. Add a book to begin.</p>
        <Button className="mt-5" onClick={importFiles}>Add books</Button>
      </Page>
    );
  }
  return (
    <Page>
      <PageHeader title={title} note={note}>
        {books.length > SHOWN && <BookPicker value={null} prompt="Find another book" onPick={onPick} />}
      </PageHeader>
      <h2 className="text-title text-label">Choose a book</h2>
      <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-5 gap-y-6">
        {books.slice(0, SHOWN).map((b) => (
          <li key={b.filePath}>
            <button type="button" onClick={() => onPick(b)} className="focus-ring group block w-full rounded-md text-left">
              <Cover src={b.cover} title={b.title} className="w-full transition-transform duration-150 ease-apple group-hover:-translate-y-1 motion-reduce:transform-none" />
              <span className="mt-2 line-clamp-2 block text-sm font-semibold text-label">{b.title}</span>
              {b.author && <span className="block truncate text-xs text-label-secondary">{b.author}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Page>
  );
}
