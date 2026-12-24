"use client";

/**
 * Fill-in-the-blank practice for due words, inside the Vocabulary window. Each answer is graded into
 * the same SM-2 schedule as the flashcards (right → Good, hint or slip → Hard, wrong → Again).
 */

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check } from "@/components/icons";
import { DRILL_BATCH, type DrillInput, type DrillOutput, type VocabItem } from "@shared/assistant/types";
import { checkDrill, drillGrade, type DrillVerdict } from "@shared/assistant/drill";
import type { SrsGrade } from "@shared/srs";
import { Priority } from "@shared/ai/types";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useAIJob } from "@/lib/ai/useAIJob";
import { cn } from "@/lib/utils";
import { JobState, Notice, ProgressBar } from "./kit";

const WORD: Record<DrillVerdict, { text: string; tone: string }> = {
  right: { text: "Right.", tone: "text-success" },
  close: { text: "Close enough, check the spelling.", tone: "text-warning" },
  wrong: { text: "Not quite.", tone: "text-danger" },
};

export function DrillSession({ due, onGrade, onExit }: {
  due: VocabItem[];
  onGrade: (id: number, grade: SrsGrade) => Promise<unknown>;
  onExit: () => void;
}) {
  const reduce = useReducedMotion();
  const job = useAIJob<DrillInput, DrillOutput>();
  const { run } = job;
  // The deck shrinks as words are graded; the words of this round stay fixed.
  const [words, setWords] = React.useState(() => due.slice(0, DRILL_BATCH));
  const [at, setAt] = React.useState(0);
  const [typed, setTyped] = React.useState("");
  const [hint, setHint] = React.useState(false);
  const [verdict, setVerdict] = React.useState<DrillVerdict | null>(null);
  const [right, setRight] = React.useState(0);
  const nextRef = React.useRef<HTMLButtonElement>(null);

  const start = React.useCallback((list: VocabItem[]) => {
    void run({ task: "vocab.drill", input: { ids: list.map((w) => w.id) }, priority: Priority.Interactive, cache: "bypass" });
  }, [run]);
  React.useEffect(() => start(words), [start, words]);
  React.useEffect(() => { if (verdict) nextRef.current?.focus(); }, [verdict]);

  const items = job.status === "done" ? job.output?.items ?? [] : null;
  if (!items) return <JobState job={job} loading="Writing new sentences for your words…" onRetry={() => start(words)} className="py-4" />;

  const item = items[at];
  const word = item && words.find((w) => w.id === item.id);
  if (!item || !word) {
    const left = due.filter((d) => !words.some((w) => w.id === d.id));
    return (
      <Notice
        tone="success"
        icon={<Check strokeWidth={2.25} />}
        title={`${right} of ${items.length} right`}
        action={(
          <>
            {left.length > 0 && (
              <Button
                onClick={() => {
                  setWords(left.slice(0, DRILL_BATCH));
                  setAt(0);
                  setRight(0);
                }}
              >
                Next {Math.min(left.length, DRILL_BATCH)}
              </Button>
            )}
            <Button variant="secondary" onClick={onExit}>Done</Button>
          </>
        )}
      >
        {items.length < words.length
          ? `${words.length - items.length} of your words got no usable sentence and stay due.`
          : "Each word comes back when it is due again."}
      </Notice>
    );
  }

  const meaning = word.definition ?? word.translation;
  const check = (answer: string) => {
    if (verdict) return;
    const v = checkDrill(answer, [item.answer, word.term, word.lemma]);
    setVerdict(v);
    if (v !== "wrong") setRight((n) => n + 1);
    void onGrade(word.id, drillGrade(v, hint));
  };
  const next = () => {
    setAt(at + 1);
    setTyped("");
    setHint(false);
    setVerdict(null);
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (verdict) next();
        else if (typed.trim()) check(typed);
      }}
    >
      <ProgressBar value={(at + (verdict ? 1 : 0)) / items.length} label={`${at + 1} of ${items.length}`} />
      <motion.div
        key={item.id}
        initial={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 380, damping: 32 }}
        className="flex min-h-44 flex-col items-center justify-center gap-4 rounded-2xl bg-fill-quaternary px-6 py-6 text-center hairline"
      >
        <p className="font-display text-lg leading-loose text-label text-balance">
          {item.before}
          {verdict ? (
            <strong className={cn("font-semibold", verdict === "wrong" ? "text-danger" : "text-success")}>{item.answer}</strong>
          ) : (
            <input
              // Focus follows the question, so answering needs no mouse.
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-label="Missing word"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              style={{ width: `${Math.max(8, item.answer.length + 3)}ch` }}
              className="focus-ring mx-1 h-8 rounded-sm bg-fill-tertiary px-2 text-center text-base text-label"
            />
          )}
          {item.after}
        </p>
        {hint && !verdict && meaning && <p className="max-w-sm text-sm text-label-secondary">{meaning}</p>}
      </motion.div>
      <div className="flex min-h-12 items-center justify-between gap-3">
        {verdict ? (
          <>
            <p role="status" className="min-w-0 text-sm text-label-secondary">
              <span className={cn("font-medium", WORD[verdict].tone)}>{WORD[verdict].text}</span>
              {meaning && <> {meaning}</>}
            </p>
            <Button ref={nextRef} type="submit">{at === items.length - 1 ? "Finish" : "Next"}<Kbd className="bg-brand-fg/15 text-brand-fg shadow-none">↵</Kbd></Button>
          </>
        ) : (
          <>
            <div className="flex gap-1.5">
              <Button type="button" variant="ghost" disabled={hint || !meaning} onClick={() => setHint(true)}>Show meaning</Button>
              <Button type="button" variant="ghost" onClick={() => check("")}>I don’t know</Button>
            </div>
            <Button type="submit" disabled={!typed.trim()}>Check</Button>
          </>
        )}
      </div>
    </form>
  );
}
