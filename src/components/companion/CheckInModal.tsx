"use client";

/**
 * Chapter check-in: 3–5 multiple-choice questions about a finished chapter, with instant feedback,
 * a link to the supporting paragraph, a score, and "Review later" for the missed ones. In review
 * mode it asks the saved questions that are due and reschedules them (SM-2 in main).
 */

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, CheckCheck, ListChecks, X } from "@/components/icons";
import type { NewQuizCard, QuizCard, QuizInput, QuizOutput, QuizQuestion } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import { Priority } from "@shared/ai/types";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { Kbd } from "@/components/ui/kbd";
import { useAIJob } from "@/lib/ai/useAIJob";
import { companion } from "@/lib/assistant/bridge";
import { cn } from "@/lib/utils";
import { JobState, Notice, onControl, PassageLink, ProgressBar, useDialogKeys, useDisplayText } from "./kit";

export interface CheckInModalProps {
  open: boolean;
  onClose: () => void;
  filePath: string;
  bookTitle?: string;
  chapterLabel: (index: number) => string;
  /** A chapter to ask about, or null to review saved questions. */
  chapterIndex: number | null;
  onReveal: (ref: ParaRef, chapterIndex: number) => void;
  /** Scores or saved questions changed. */
  onChanged?: () => void;
}

/** Lives in the modal, not in its body: the body unmounts while the reader looks at a passage. */
interface Attempt {
  at: number;
  picked: number | null;
  results: boolean[];
  saved: "no" | "saving" | "yes" | "failed";
}
const FRESH: Attempt = { at: 0, picked: null, results: [], saved: "no" };

type Item = { q: QuizQuestion; chapterIndex: number; card?: QuizCard };

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

export function CheckInModal({ open, onClose, filePath, bookTitle, chapterLabel, chapterIndex, onReveal, onChanged }: CheckInModalProps) {
  const review = chapterIndex === null;
  const job = useAIJob<QuizInput, QuizOutput>();
  const [due, setDue] = React.useState<QuizCard[] | null>(null);
  const [nextDue, setNextDue] = React.useState<number | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState<Attempt>(FRESH);

  const { run } = job;
  const start = React.useCallback((fresh = false) => {
    if (chapterIndex === null) return;
    setAttempt(FRESH);
    void run({
      task: "chapter.quiz",
      input: { filePath, chapterIndex, ...(bookTitle ? { bookTitle } : {}) },
      priority: Priority.Interactive,
      scope: { filePath },
      ...(fresh ? { cache: "refresh" as const } : {}),
    });
  }, [run, filePath, chapterIndex, bookTitle]);

  const loadDue = React.useCallback(() => {
    Promise.all([companion.quizDue(filePath), companion.quizOverview(filePath)]).then(
      ([cards, o]) => {
        setDue(cards);
        setNextDue(o.nextDueAt);
        setFailed(null);
        setAttempt(FRESH);
      },
      (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)),
    );
  }, [filePath]);

  React.useEffect(() => {
    if (review) loadDue();
    else start();
  }, [review, loadDue, start]);

  const items = React.useMemo<Item[] | null>(() => {
    if (review) return due && due.map((card) => ({ q: card, chapterIndex: card.chapterIndex, card }));
    const out = job.output;
    return out ? out.questions.map((q) => ({ q, chapterIndex: out.chapterIndex })) : null;
  }, [review, due, job.output]);

  const finished = React.useCallback((results: boolean[]) => {
    const first = items?.[0];
    if (!review && first) {
      void companion.quizResult({
        filePath, chapterId: first.q.ref.chapterId, chapterIndex: first.chapterIndex,
        score: results.filter(Boolean).length, total: results.length,
      }).then(onChanged, () => undefined);
    } else onChanged?.();
  }, [items, review, filePath, onChanged]);

  return (
    <GlassModal
      open={open}
      onClose={onClose}
      title={review ? "Questions to review" : "Chapter check-in"}
      subtitle={chapterIndex === null ? bookTitle : chapterLabel(chapterIndex)}
      width={540}
    >
      <GlassModal.Body className="pt-1">
        {review ? (
          failed ? (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-fill-quaternary p-3">
              <p className="text-sm text-label-secondary">{failed}</p>
              <Button size="sm" variant="secondary" onClick={loadDue}>Retry</Button>
            </div>
          ) : !items ? (
            <div aria-busy className="h-48 animate-pulse rounded-lg bg-fill-quaternary" />
          ) : null
        ) : (
          <JobState job={job} loading="Writing a few questions about this chapter…" onRetry={() => start()} />
        )}
        {items && items.length === 0 && (
          <Notice icon={<ListChecks strokeWidth={1.75} />} title="Nothing to review now" action={<Button variant="secondary" onClick={onClose}>Done</Button>}>
            {nextDue ? `The next question comes back on ${day(nextDue)}.` : "Questions you miss in a check-in can be kept here for later."}
          </Notice>
        )}
        {items && items.length > 0 && (review || job.status === "done") && (
          <Quiz
            open={open}
            attempt={attempt}
            onAttempt={setAttempt}
            items={items}
            chapterLabel={chapterLabel}
            onReveal={onReveal}
            onFinished={finished}
            onAnswer={review ? (it, ok) => { if (it.card) void companion.quizReview(it.card.cardId, ok).catch(() => undefined); } : undefined}
            onSaveMissed={review ? undefined : async (missed) => {
              await companion.quizSave(missed.map<NewQuizCard>((m) => ({ question: m.q, chapterIndex: m.chapterIndex })));
              onChanged?.();
            }}
            onRetry={review ? undefined : () => setAttempt(FRESH)}
            onNew={review ? undefined : () => start(true)}
            onClose={onClose}
          />
        )}
      </GlassModal.Body>
    </GlassModal>
  );
}

interface QuizProps {
  open: boolean;
  attempt: Attempt;
  onAttempt: React.Dispatch<React.SetStateAction<Attempt>>;
  items: Item[];
  chapterLabel: (i: number) => string;
  onReveal: CheckInModalProps["onReveal"];
  onFinished: (results: boolean[]) => void;
  onAnswer?: (item: Item, correct: boolean) => void;
  onSaveMissed?: (missed: Item[]) => Promise<void>;
  onRetry?: () => void;
  onNew?: () => void;
  onClose: () => void;
}

function Quiz({ open, attempt, onAttempt, items, chapterLabel, onReveal, onFinished, onAnswer, onSaveMissed, onRetry, onNew, onClose }: QuizProps) {
  const t = useDisplayText();
  const reduce = useReducedMotion();
  const { at, picked, results } = attempt;
  const item = items[at];
  const answered = picked !== null;

  const pick = (i: number) => {
    if (!item || answered) return;
    const ok = i === item.q.answer;
    onAttempt((a) => ({ ...a, picked: i, results: [...a.results, ok] }));
    onAnswer?.(item, ok);
  };
  const next = () => {
    if (!answered) return;
    if (at === items.length - 1) onFinished(results);
    onAttempt((a) => ({ ...a, at: a.at + 1, picked: null }));
  };

  useDialogKeys(open, (e) => {
    if (!item) return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= item.q.options.length) pick(n - 1);
    else if (e.key === "Enter" && answered && !onControl(e)) next();
  });

  if (!item) {
    return (
      <Score attempt={attempt} onAttempt={onAttempt} items={items} chapterLabel={chapterLabel} onReveal={onReveal} onSaveMissed={onSaveMissed} onRetry={onRetry} onNew={onNew} onClose={onClose} />
    );
  }

  const { q } = item;
  const correct = picked === q.answer;
  return (
    <div className="space-y-4">
      <ProgressBar value={(at + (answered ? 1 : 0)) / items.length} label={`${at + 1} of ${items.length}`} />
      <motion.div
        key={at}
        initial={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 420, damping: 36 }}
        className="space-y-3"
      >
        <p className="text-base font-medium leading-relaxed text-label">{t(q.question)}</p>
        <div className="space-y-1.5" role="group" aria-label="Answers">
          {q.options.map((o, i) => {
            const right = answered && i === q.answer;
            const wrong = answered && i === picked && !right;
            return (
              <button
                key={i}
                type="button"
                disabled={answered}
                aria-keyshortcuts={String(i + 1)}
                onClick={() => pick(i)}
                className={cn(
                  "focus-ring flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors duration-150",
                  !answered && "pressable bg-fill-quaternary text-label hover:bg-fill-tertiary",
                  answered && !right && !wrong && "bg-fill-quaternary text-label-tertiary",
                  right && "bg-success/15 text-label",
                  wrong && "bg-danger/12 text-label",
                )}
              >
                <span className={cn("flex size-5 shrink-0 items-center justify-center text-xs tabular-nums text-label-tertiary", right && "text-success", wrong && "text-danger")}>
                  {right ? <Check className="size-4" strokeWidth={2.25} aria-label="Right answer" /> : wrong ? <X className="size-4" strokeWidth={2.25} aria-label="Your answer" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">{t(o)}</span>
              </button>
            );
          })}
        </div>
      </motion.div>
      {/* Fixed place for the feedback, so the options never move when it appears. */}
      <div className="flex min-h-24 items-end justify-between gap-4">
        <div aria-live="polite" className="min-w-0 flex-1 self-start">
          {answered && (
            <motion.div initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
              <p className="text-sm leading-relaxed text-label-secondary">
                <span className={cn("font-medium", correct ? "text-success" : "text-danger")}>{correct ? "Right." : "Not quite."}</span> {t(q.explanation)}
              </p>
              <PassageLink onClick={() => onReveal(q.ref, item.chapterIndex)} title={t(q.snippet)}>See the passage</PassageLink>
            </motion.div>
          )}
        </div>
        {answered && (
          <Button onClick={next}>
            {at === items.length - 1 ? "See score" : "Next"}
            <Kbd className="bg-brand-fg/15 text-brand-fg shadow-none">↵</Kbd>
          </Button>
        )}
      </div>
    </div>
  );
}

function Score({ attempt, onAttempt, items, chapterLabel, onReveal, onSaveMissed, onRetry, onNew, onClose }: Omit<QuizProps, "open" | "onFinished" | "onAnswer">) {
  const t = useDisplayText();
  const { results, saved } = attempt;
  const missed = items.filter((_, i) => !results[i]);
  const score = results.filter(Boolean).length;
  const setSaved = (v: Attempt["saved"]) => onAttempt((a) => ({ ...a, saved: v }));
  const save = () => {
    if (!onSaveMissed) return;
    setSaved("saving");
    onSaveMissed(missed).then(() => setSaved("yes"), () => setSaved("failed"));
  };
  return (
    <div className="space-y-5">
      <Notice
        tone={missed.length === 0 ? "success" : "neutral"}
        icon={missed.length === 0 ? <CheckCheck strokeWidth={2} /> : <ListChecks strokeWidth={1.75} />}
        title={`${score} of ${items.length} right`}
      >
        {missed.length === 0
          ? "You remember this well."
          : onSaveMissed ? "Here is what slipped by." : "The ones you missed come back tomorrow."}
      </Notice>
      {missed.length > 0 && (
        <ul className="divide-y divide-separator overflow-hidden rounded-lg bg-fill-quaternary hairline">
          {missed.map((m) => (
            <li key={m.q.id} className="space-y-1.5 px-3 py-2.5">
              <p className="text-sm text-label">{t(m.q.question)}</p>
              <p className="flex gap-1.5 text-sm text-label-secondary">
                <Check className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={2} aria-label="Right answer" />
                {t(m.q.options[m.q.answer])}
              </p>
              <PassageLink onClick={() => onReveal(m.q.ref, m.chapterIndex)}>{chapterLabel(m.chapterIndex)}</PassageLink>
            </li>
          ))}
        </ul>
      )}
      {saved === "failed" && <p role="alert" className="text-xs text-danger">Those questions could not be saved. Try again.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
          {onNew && <Button variant="ghost" onClick={onNew}>New questions</Button>}
        </div>
        <div className="flex items-center gap-1.5">
          {onSaveMissed && missed.length > 0 && (
            saved === "yes" ? (
              <span role="status" className="inline-flex h-8 items-center gap-1.5 px-2 text-sm text-success">
                <Check className="size-4" strokeWidth={2.25} />
                Back tomorrow
              </span>
            ) : (
              <Button variant="secondary" disabled={saved === "saving"} onClick={save}>Review later</Button>
            )
          )}
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </div>
  );
}
