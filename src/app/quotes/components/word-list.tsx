"use client";

/** Saved words with their meaning, and when each comes up for review. */

import * as React from "react";
import type { VocabItem } from "@shared/assistant/types";
import { X } from "@/components/icons";
import { VocabularyDeck } from "@/components/assistant";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { UseVocabDeck } from "@/lib/assistant/useVocab";
import type { MockItem } from "@/lib/mock-data";
import { plural } from "@/lib/stats/format";

const DAY = 86_400_000;

function nextReview(dueAt: number, now: number): string {
  const days = Math.ceil((dueAt - now) / DAY);
  if (days <= 0) return "Review now";
  return days === 1 ? "Review tomorrow" : `Review in ${days} days`;
}

export function WordList({ deck, words, about }: { deck: UseVocabDeck; words: VocabItem[]; about: MockItem | null }) {
  const { byPath, read, toast } = useLibrary();
  const [reviewing, setReviewing] = React.useState(false);
  const [now] = React.useState(() => Date.now());

  const remove = async (w: VocabItem) => {
    await deck.remove(w.id);
    toast({
      id: "notebook",
      message: `Removed "${w.term}"`,
      action: {
        label: "Undo",
        run: () => void deck.add({
          term: w.term,
          ...(w.filePath ? { filePath: w.filePath } : {}),
          ...(w.ref ? { ref: w.ref } : {}),
          ...(w.lemma ? { lemma: w.lemma } : {}),
          ...(w.context ? { context: w.context } : {}),
          ...(w.definition ? { definition: w.definition } : {}),
          ...(w.translation ? { translation: w.translation } : {}),
        }),
      },
    });
  };

  return (
    <>
      {deck.stats.total > 0 && (
        <div className="mb-2 flex items-center justify-between gap-4 rounded-lg bg-surface px-5 py-3.5">
          <p className="text-base text-label">
            {deck.stats.due > 0 ? `${plural(deck.stats.due, "word")} to review today` : "Nothing to review today"}
          </p>
          <Button variant={deck.stats.due > 0 ? "default" : "secondary"} onClick={() => setReviewing(true)}>
            {deck.stats.due > 0 ? "Review" : "Practise anyway"}
          </Button>
        </div>
      )}
      <ul>
        {words.map((w) => {
          const item = w.filePath ? byPath.get(w.filePath) : undefined;
          const ref = w.ref;
          return (
            <li key={w.id} className="-mx-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] items-center gap-6 rounded-md border-t border-separator px-3 py-3.5 transition-colors duration-150 first:border-transparent hover:bg-fill-secondary">
              <div className="min-w-0">
                <p className="truncate pb-1 font-book text-xl text-label">{w.term}</p>
                <p className="text-xs text-label-secondary">{nextReview(w.srs.dueAt, now)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-label">{w.definition ?? w.translation ?? "No meaning saved"}</p>
                {w.definition && w.translation && <p className="text-sm text-label-secondary">{w.translation}</p>}
                {w.context && (item && ref
                  ? <button type="button" title="Open in the book" onClick={() => read(item, { reveal: ref })} className="focus-ring mt-0.5 line-clamp-2 rounded-sm text-left font-book text-sm text-label-secondary hover:text-label">{w.context}</button>
                  : <p className="mt-0.5 line-clamp-2 font-book text-sm text-label-secondary">{w.context}</p>)}
                {!about && item && <p className="mt-0.5 truncate text-xs text-label-secondary">{item.title}</p>}
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-xs" aria-label={`Remove ${w.term}`} onClick={() => void remove(w)}><X /></Button>
                </TooltipTrigger>
                <TooltipContent>Remove</TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <VocabularyDeck
        open={reviewing}
        onClose={() => { setReviewing(false); void deck.reload(); }}
        filePath={about?.filePath}
        scopeLabel={about?.title}
      />
    </>
  );
}
