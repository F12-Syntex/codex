"use client";

/**
 * "Last time": the story up to where the reader stopped, written once and kept in main. Shown in the
 * help column and in the dialog that greets a reader who was away. It can be read aloud, one point at
 * a time, in the reader's voice. Nothing after the reader's place is ever in it.
 */

import * as React from "react";
import { RotateCw } from "@/components/icons";
import { escapeText } from "@shared/pipeline/html";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { buildSpeech } from "@shared/pipeline/speech";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { InlineMarkdown } from "@/components/assistant/MessageRenderer";
import { useLexicon } from "@/lib/book/lexicon";
import { useEntityIndex, useRecap } from "@/lib/knowledge/useKnowledge";
import { useTTS, type TTSItem } from "../../hooks/useTTS";

export interface RecapSpeech { voice: string; rate: number; pitch: number; volume: number }

const NO_SPEECH: RecapSpeech = { voice: "", rate: 1, pitch: 0, volume: 100 };
const noop = () => {};

/** The recap of `filePath`, written when first shown, and reading it aloud. */
export function useRecapReader({ filePath, bookTitle, shown, speech, onListen, chapterLabel }: {
  filePath: string;
  bookTitle?: string;
  shown: boolean;
  /** Without voice settings it can't be listened to. */
  speech?: RecapSpeech;
  /** It is about to be read aloud: silence anything else. */
  onListen?: () => void;
  /** Names chapters as the reader's list does. Without it the range counts every file in the book. */
  chapterLabel?: (chapterIndex: number) => string;
}) {
  const recap = useRecap(filePath, { bookTitle });
  const { generate, recap: data, loading, error, status } = recap;
  React.useEffect(() => {
    if (shown && !data && !loading && !error) void generate();
  }, [shown, data, loading, error, generate]);

  const lex = useLexicon();
  // One item per point, then where the reader left off.
  const items = React.useMemo<TTSItem[]>(() => {
    if (!data) return [];
    const last = [data.leftOff, data.leftOffQuote].filter(Boolean).join(" ");
    return [...data.bullets, last].flatMap((line, index) => {
      const sp = buildSpeech(escapeText(line.replace(/[*_`]+/g, "")), lex);
      return sp ? [{ id: `recap:${index}`, index, ...sp }] : [];
    });
  }, [data, lex]);
  const player = useTTS({ items, ...(speech ?? NO_SPEECH), autoAdvance: false, onChapterEnd: noop });
  const { playFrom, stop } = player.actions;
  React.useEffect(() => {
    if (!shown) stop();
  }, [shown, stop]);

  const reading = player.state.status !== "idle";
  const range = data ?? status;
  const from = range && (chapterLabel?.(range.fromChapter) ?? `Chapter ${range.fromLabel}`);
  const to = range && (chapterLabel?.(range.toChapter) ?? `Chapter ${range.toLabel}`);
  return {
    recap,
    data,
    empty: !!data && data.bullets.length === 0,
    canListen: !!speech && !!data && data.bullets.length > 0 && items.length > 0,
    reading,
    readingAt: reading ? player.state.currentParagraph : -1,
    listen: () => { onListen?.(); playFrom(0); },
    stop,
    span: range && range.toChapter >= range.fromChapter ? (from === to ? to : `${from} to ${to}`) : undefined,
  };
}

export type RecapReader = ReturnType<typeof useRecapReader>;

export function RecapBody({ reader, filePath, onEntityClick, className }: {
  reader: RecapReader;
  filePath: string;
  onEntityClick?: (entityId: string, rect: DOMRect) => void;
  className?: string;
}) {
  const { data, readingAt } = reader;
  const { loading, error, generate } = reader.recap;
  const lex = useLexicon();
  const t = (s: string) => applyLexiconText(s, lex, "display");
  const { data: index } = useEntityIndex(data ? filePath : null);
  const people = React.useMemo(() => {
    const byId = new Map((index ?? []).map((e) => [e.id, e]));
    return (data?.entityIds ?? []).map((id) => byId.get(id)).filter((e): e is NonNullable<typeof e> => !!e);
  }, [index, data?.entityIds]);
  /** While it is read aloud, everything but the current point steps back. */
  const dim = (i: number) => cn("transition-colors duration-240", readingAt >= 0 && readingAt !== i && "text-label-tertiary");

  if (error && !loading) {
    return (
      <div role="alert" className={cn("space-y-3", className)}>
        <p className="text-base text-label-secondary">{error.message || "The recap could not be written."}</p>
        <Button size="sm" variant="secondary" onClick={() => void generate()}><RotateCw />Try again</Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div aria-busy className={cn("space-y-3", className)}>
        <p role="status" className="text-base"><ShimmerText>Going back over what you read</ShimmerText></p>
        {[92, 78, 85, 64].map((w) => <div key={w} className="h-3 rounded-xs bg-fill-tertiary" style={{ width: `${w}%` }} />)}
      </div>
    );
  }
  if (reader.empty) return <p className={cn("text-base text-label-secondary", className)}>Finish a chapter and its story is kept here for next time.</p>;

  return (
    <div className={cn("space-y-5", className)}>
      <ul className="space-y-3">
        {data.bullets.map((b, i) => (
          // Inline Markdown: a stray ** from the model never prints.
          <li key={i} className={cn("text-base text-label", dim(i))}><InlineMarkdown text={b} /></li>
        ))}
      </ul>
      {(data.leftOff || data.leftOffQuote) && (
        <section className={dim(data.bullets.length)}>
          <h3 className="text-base font-bold">Where you stopped</h3>
          {data.leftOff && <p className="mt-1 text-base text-label-secondary">{t(data.leftOff)}</p>}
          {data.leftOffQuote && <blockquote className="mt-2 border-l-2 border-separator-strong pl-3 font-book text-base leading-6 font-normal text-label-secondary">“{t(data.leftOffQuote)}”</blockquote>}
        </section>
      )}
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Who is in it">
          {people.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                disabled={!onEntityClick}
                onClick={(ev) => onEntityClick?.(e.id, ev.currentTarget.getBoundingClientRect())}
                className="focus-ring h-8 rounded-full bg-fill-secondary px-3 text-xs font-medium text-label transition-colors duration-150 enabled:hover:bg-fill"
              >
                {t(e.name)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
