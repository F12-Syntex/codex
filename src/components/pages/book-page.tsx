"use client";

/** Everything about one book: where you are, its chapters, how it is filed, and what you marked in it. */

import type { Icon } from "@/components/icons";
import { BookText, HelpChat, Loader2, Network, NotebookPen } from "@/components/icons";
import { BookChapters } from "@/components/content/book/book-chapters";
import { BookFacts } from "@/components/content/book/book-facts";
import { BookHero } from "@/components/content/book/book-hero";
import { HighlightRow } from "@/components/content/book/book-highlights";
import { BookTags } from "@/components/content/book/book-tags";
import { HeatCatchUp } from "@/components/heat/heat-catch-up";
import { useHeatEditor } from "@/components/heat/heat-editor";
import { Page } from "@/components/shell/page";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { useBookAIPrefs } from "@/lib/ai/chapters";
import { useBookMeta } from "@/lib/library/useBookMeta";
import { useBookNotes } from "@/lib/library/useBookNotes";
import { useBookOutline } from "@/lib/library/useBookOutline";
import { useLibraryItem } from "@/lib/library/useLibraryAI";
import { minutesLabel, useTimeLeft } from "@/lib/library/useTimeLeft";
import type { MockItem } from "@/lib/mock-data";
import { navigate, type NavView } from "@/lib/shell/nav";
import { readState } from "@shared/library/browse";

const LINKS: { view: NavView; label: string; icon: Icon }[] = [
  { view: "buddy", label: "Buddy", icon: HelpChat },
  { view: "wiki", label: "Story wiki", icon: Network },
  { view: "notebook", label: "Notebook", icon: NotebookPen },
  { view: "style-dictionary", label: "Style dictionary", icon: BookText },
];
const HIGHLIGHTS = 4;

export function BookPage({ item }: { item: MockItem }) {
  const { progress, ctx } = useLibrary();
  const { chapters, failed } = useBookOutline(item.filePath);
  const meta = useBookMeta(item.filePath);
  const { info } = useLibraryItem(item.filePath);
  const notes = useBookNotes(item.filePath);
  const timeLeft = useTimeLeft([item.filePath], progress).get(item.filePath);

  const { heat, run, editor } = useHeatEditor(item.filePath);
  const { prefs } = useBookAIPrefs(item.filePath);
  const showHeat = !!prefs?.heat || heat.count > 0;

  const place = progress[item.filePath];
  const finished = readState(item, ctx) === "finished";
  const minutes = chapters?.reduce((n, c) => n + c.minutes, 0);
  return (
    <Page>
      <BookHero item={item} blurb={meta?.description || info?.oneLine} started={!!place} finished={finished} />
      <BookFacts item={item} timeLeft={timeLeft} length={minutes ? minutesLabel(minutes) : undefined} />
      <BookTags item={item} />

      <section aria-label="Chapters" className="pt-3">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-title text-label">Chapters</h2>
          <div className="-mr-3.5 flex flex-wrap">
            {prefs?.heat && <HeatCatchUp filePath={item.filePath} run={run} scored={heat.count} />}
            {LINKS.map((l) => (
              <Button key={l.view} variant="ghost" size="sm" className="text-label" onClick={() => navigate({ view: l.view, book: item.filePath })}><l.icon />{l.label}</Button>
            ))}
          </div>
        </div>
        {chapters && chapters.length > 0 ? (
          <BookChapters item={item} chapters={chapters} at={place?.chapter ?? null} finished={finished} heat={showHeat ? heat : null} />
        ) : chapters || failed ? (
          <p className="py-3 text-base text-label-secondary">{failed ? "Codex couldn’t open this file to list its chapters. Check that it is still in its folder." : "This book has no chapters to list."}</p>
        ) : (
          <p role="status" className="flex items-center gap-2 py-3 text-base text-label-secondary"><Loader2 className="size-4 animate-spin" />Reading the chapters</p>
        )}
        {editor}
      </section>

      {notes && notes.length > 0 && (
        <section aria-label="Highlights" className="pt-8">
          <div className="mb-1 flex min-h-8.5 items-center justify-between">
            <h2 className="text-title text-label">Highlights</h2>
            {notes.length > HIGHLIGHTS && (
              <Button variant="ghost" size="sm" className="-mr-3.5" onClick={() => navigate({ view: "notebook", book: item.filePath })}>All {notes.length} in the notebook</Button>
            )}
          </div>
          <div className="-mx-2 max-w-180">{notes.slice(0, HIGHLIGHTS).map((n) => <HighlightRow key={n.key} item={item} note={n} />)}</div>
        </section>
      )}
    </Page>
  );
}
