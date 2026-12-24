"use client";

/** Going over the words kept while reading: flash cards or fill in the blanks, and the whole list.
 *  When a word comes back is decided in main (SM-2, `@shared/srs`). */

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Trash2 } from "@/components/icons";
import type { VocabItem } from "@shared/assistant/types";
import { formatInterval, previewIntervals, SRS_GRADES, type SrsGrade } from "@shared/srs";
import { GlassModal } from "@/components/ui/glass-modal";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { useVocabDeck } from "@/lib/assistant/useVocab";
import { DrillSession } from "@/components/companion/DrillSession";
import { Notice, ProgressBar } from "@/components/companion/kit";

const GRADE_LABEL: Record<SrsGrade, string> = { again: "Again", hard: "Hard", good: "Good", easy: "Easy" };

interface Turn {
  id: number;
  /** A repeat of a card already graded this session (not rescheduled again). */
  drill: boolean;
}

/** Context sentence with the term emphasised (React nodes, never html). */
function Highlighted({ text, term }: { text: string; term: string }) {
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (!term || i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-transparent font-semibold text-label">{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  );
}

function Flashcard({ item, revealed, onReveal }: { item: VocabItem; revealed: boolean; onReveal: () => void }) {
  return (
    <button type="button" onClick={onReveal} disabled={revealed} className="focus-ring flex min-h-60 w-full flex-col justify-center rounded-xl bg-elevated px-8 py-6 text-left disabled:cursor-default">
      <span className="font-display text-2xl font-bold text-label">{revealed ? item.lemma ?? item.term : item.term}</span>
      {revealed && (
        <span className="mt-2 block text-base text-label">{item.definition ?? "No meaning was kept with this word."}</span>
      )}
      {revealed && item.translation && <span className="mt-1 block text-base text-label-secondary">{item.translation}</span>}
      {item.context && (
        <span className="mt-4 line-clamp-3 font-book text-base text-label-secondary">
          <Highlighted text={item.context} term={item.term} />
        </span>
      )}
    </button>
  );
}

export interface VocabularyDeckProps {
  open: boolean;
  onClose: () => void;
  /** Limit to one book; omit for every saved word. */
  filePath?: string;
  /** Shown in the subtitle, e.g. the book title. */
  scopeLabel?: string;
}

export function VocabularyDeck({ open, onClose, filePath, scopeLabel }: VocabularyDeckProps) {
  const reduce = useReducedMotion();
  const deck = useVocabDeck(filePath, open);
  const [view, setView] = React.useState<"review" | "words">("review");
  const [queue, setQueue] = React.useState<Turn[] | null>(null);
  const [drilling, setDrilling] = React.useState(false);
  const [revealed, setRevealed] = React.useState(false);
  const [done, setDone] = React.useState(0);
  const [now, setNow] = React.useState(0);

  React.useEffect(() => {
    if (!open) {
      setQueue(null);
      setDrilling(false);
      setRevealed(false);
      setDone(0);
    } else setNow(Date.now());
  }, [open]);

  const turn = queue?.[0];
  const card = turn ? deck.items.find((i) => i.id === turn.id) : undefined;

  const startSession = React.useCallback(() => {
    setQueue(deck.due.map((d) => ({ id: d.id, drill: false })));
    setDone(0);
    setRevealed(false);
    setNow(Date.now());
  }, [deck.due]);

  const grade = React.useCallback(async (g: SrsGrade) => {
    if (!card || !turn || !queue) return;
    let rest = queue.slice(1);
    if (!turn.drill) await deck.review(card.id, g);
    // SM-2: anything below "good" comes back at the end of this session (once rescheduled).
    if (g === "again" || g === "hard") rest = [...rest, { id: card.id, drill: true }];
    setQueue(rest);
    setDone((d) => d + 1);
    setRevealed(false);
  }, [card, turn, queue, deck]);

  // Keyboard: Space reveals, 1 to 4 grade.
  React.useEffect(() => {
    if (!open || view !== "review" || !card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!revealed && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        void grade(SRS_GRADES[Number(e.key) - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, view, card, revealed, grade]);

  const previews = card && !turn?.drill ? previewIntervals(card.srs, now) : null;
  // A new card graded Again or Hard comes back in this session, not "in 1 d".
  const isNew = !!card && card.srs.reps === 0 && card.srs.intervalDays === 0;
  const gradeHint = (g: SrsGrade) =>
    !previews ? "Once more" : isNew && (g === "again" || g === "hard") ? "Again soon" : formatInterval(previews[g]);
  const total = queue ? done + queue.length : 0;
  const subtitle = `${deck.stats.total} ${deck.stats.total === 1 ? "word" : "words"}, ${deck.stats.due} due${scopeLabel ? `, from ${scopeLabel}` : ""}`;

  return (
    <GlassModal open={open} onClose={onClose} title="Your words" subtitle={subtitle} width={520}>
      <GlassModal.Body className="pt-1">
        <SegmentedControl
          size="sm"
          className="mb-4"
          value={view}
          onValueChange={setView}
          options={[
            { value: "review", label: "Practise", badge: deck.stats.due || undefined },
            { value: "words", label: "All words" },
          ]}
        />

        {view === "review" ? (
          drilling ? (
            <DrillSession due={deck.due} onGrade={deck.review} onExit={() => setDrilling(false)} />
          ) : card && queue ? (
            <div className="space-y-4">
              <ProgressBar value={total ? done / total : 0} label={`${done} of ${total}${turn?.drill ? ", once more" : ""}`} />
              <motion.div key={`${card.id}:${done}`} initial={{ opacity: 0, x: reduce ? 0 : 8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }}>
                <Flashcard item={card} revealed={revealed} onReveal={() => setRevealed(true)} />
              </motion.div>
              <div className="h-12">
                {revealed ? (
                  <div className="grid grid-cols-4 gap-2" role="group" aria-label="How well did you remember?">
                    {SRS_GRADES.map((g, i) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => void grade(g)}
                        aria-keyshortcuts={String(i + 1)}
                        className={cn(
                          "focus-ring flex h-12 flex-col items-center justify-center rounded-md text-sm font-semibold transition-colors duration-150",
                          g === "good" ? "bg-brand text-brand-fg hover:brightness-108" : "bg-fill-secondary text-label hover:bg-fill",
                        )}
                      >
                        {GRADE_LABEL[g]}
                        <span className="text-xs font-normal tabular-nums">{gradeHint(g)}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <Button variant="secondary" className="h-12 w-full" onClick={() => setRevealed(true)}>Show the meaning <Kbd>Space</Kbd></Button>
                )}
              </div>
            </div>
          ) : (
            <Notice
              title={queue ? "All caught up" : deck.stats.total === 0 ? "No words yet" : deck.due.length ? `${deck.due.length} ${deck.due.length === 1 ? "word is" : "words are"} due` : "Nothing due today"}
              action={deck.due.length > 0 && (
                <>
                  <Button onClick={startSession}>{queue ? "Go again" : "Start"}</Button>
                  <Button variant="secondary" onClick={() => setDrilling(true)}>Fill in the blanks</Button>
                </>
              )}
            >
              {deck.stats.total === 0 ? "Select a word while you read, choose Define, then Keep this word."
                : queue ? `You went over ${done} ${done === 1 ? "card" : "cards"}.`
                : deck.due.length > 0 ? "Go over them now, or come back any time."
                : "Each word comes back when it is time to see it again."}
            </Notice>
          )
        ) : deck.items.length === 0 ? (
          <Notice title="No words yet">Select a word while you read, choose Define, then Keep this word.</Notice>
        ) : (
          <ul className="divide-y divide-separator">
            {deck.items.map((it) => {
              const due = it.srs.dueAt <= now;
              return (
                <li key={it.id} className="group flex min-h-13 items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-label">{it.term}{it.translation && <span className="font-normal text-label-secondary">, {it.translation}</span>}</p>
                    {it.definition && <p className="truncate text-xs text-label-secondary">{it.definition}</p>}
                  </div>
                  <span className={cn("shrink-0 text-xs tabular-nums", due ? "font-semibold text-brand" : "text-label-secondary")}>
                    {due ? "Due" : `In ${formatInterval(Math.max(1, Math.round((it.srs.dueAt - now) / 86_400_000)))}`}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${it.term}`}
                    title="Remove this word"
                    onClick={() => void deck.remove(it.id)}
                    className="focus-ring grid size-8 shrink-0 place-items-center rounded-md text-label-secondary opacity-0 transition-[opacity,color] duration-150 group-hover:opacity-100 hover:text-danger focus-visible:opacity-100"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </GlassModal.Body>
    </GlassModal>
  );
}

export default VocabularyDeck;
