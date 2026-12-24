"use client";

/** What a selected word means here, or its translation, right beside it. Words can be kept for
 *  practice; names from the story are handed to "Who is this?". */

import * as React from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { Check, Volume2 } from "@/components/icons";
import type { ParaRef } from "@shared/pipeline/types";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDismiss } from "./useDismiss";
import { useDefineLookup } from "@/lib/assistant/useVocab";
import { vocab } from "@/lib/assistant/bridge";

const WIDTH = 320;
const GAP = 8;

export interface DefinePopoverProps {
  term: string;
  /** The sentence the term is in (no text after the selection's paragraph). */
  sentence: string;
  anchorRect: { x: number; y: number; width: number; height: number };
  filePath?: string;
  bookTitle?: string;
  ref?: ParaRef;
  /** BCP-47; default from AI settings in main. */
  targetLanguage?: string;
  initialTab?: "define" | "translate";
  onClose: () => void;
  /** Route proper nouns to the "Who's this?" card. */
  onWhoIs?: (name: string) => void;
}

function speak(text: string) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* unsupported */ }
}

export function DefinePopover({
  term, sentence, anchorRect, filePath, bookTitle, ref, targetLanguage, initialTab = "define", onClose, onWhoIs,
}: DefinePopoverProps) {
  const reduce = useReducedMotion();
  const [tab, setTab] = React.useState<"define" | "translate">(initialTab);
  const [saved, setSaved] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  const panel = React.useRef<HTMLDivElement>(null);
  const look = useDefineLookup({ term, sentence, bookTitle, filePath, targetLanguage });

  React.useEffect(() => setMounted(true), []);
  React.useEffect(() => {
    if (tab === "define" && look.define.status === "idle") look.runDefine();
    if (tab === "translate" && look.translate.status === "idle") look.runTranslate();
  }, [tab, look]);

  useDismiss(panel, onClose);

  // Below the selection, flipped above when there is no room; clamped to the viewport.
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(12, Math.min(anchorRect.x + anchorRect.width / 2 - WIDTH / 2, vw - WIDTH - 12));
  const below = anchorRect.y + anchorRect.height + GAP;
  const above = vh - anchorRect.y + GAP;
  const placeAbove = below + 280 > vh && anchorRect.y > 300;

  const def = look.define.status === "done" ? look.define.value : null;
  const tr = look.translate.status === "done" ? look.translate.value : null;

  const save = async () => {
    await vocab.add({
      ...(filePath ? { filePath } : {}),
      ...(ref ? { ref } : {}),
      term,
      context: sentence,
      ...(def ? { lemma: def.lemma, definition: def.inContext || def.general } : {}),
      ...(def?.translation ? { translation: def.translation.text } : tr ? { translation: tr.text } : {}),
    });
    setSaved(true);
  };

  const state = tab === "define" ? look.define : look.translate;
  if (!mounted) return null;
  return createPortal(
    <motion.div
      ref={panel}
      role="dialog"
      aria-label={`What ${term} means`}
      initial={{ opacity: 0, y: reduce ? 0 : placeAbove ? 4 : -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.15 }}
      style={{ position: "fixed", left, width: WIDTH, ...(placeAbove ? { bottom: above } : { top: below }) }}
      className="glass-menu z-[110] rounded-xl p-4 text-label"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-title break-words">{def?.lemma ?? term}</p>
          {(def?.pos || def?.ipa) && <p className="mt-0.5 text-sm text-label-secondary">{[def.pos, def.ipa].filter(Boolean).join(", ")}</p>}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Hear it"
              onClick={() => speak(def?.lemma ?? term)}
              className="focus-ring -mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-md text-label-secondary transition-colors duration-150 hover:bg-fill-tertiary hover:text-label"
            >
              <Volume2 className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent className="z-[120]">Hear it</TooltipContent>
        </Tooltip>
      </div>

      <SegmentedControl
        size="sm"
        fill
        aria-label="What to show"
        className="mt-3"
        value={tab}
        onValueChange={setTab}
        options={[{ value: "define", label: "Meaning" }, { value: "translate", label: "Translation" }]}
      />

      <div className="mt-3 min-h-16 space-y-2 text-sm">
        {state.status === "loading" || state.status === "idle" ? (
          <ShimmerText>{tab === "define" ? "Looking it up" : "Translating"}</ShimmerText>
        ) : state.status === "error" ? (
          <p role="alert" className="text-danger">{state.error.message}</p>
        ) : tab === "translate" ? tr && (
          <>
            <p className="font-book text-lg">{tr.text}</p>
            <p className="text-xs text-label-secondary">{tr.sourceLang ? `${language(tr.sourceLang)} to ${language(tr.lang)}` : language(tr.lang)}</p>
            {tr.note && <p className="text-label-secondary">{tr.note}</p>}
          </>
        ) : def?.properNoun ? (
          <>
            <p className="text-label-secondary">“{term}” looks like a name from the story.</p>
            {onWhoIs && <Button size="sm" variant="secondary" onClick={() => onWhoIs(term)}>Who is this?</Button>}
          </>
        ) : def && (
          <>
            <p>{def.inContext}</p>
            {def.general && def.general !== def.inContext && <p className="text-label-secondary">In general: {def.general}</p>}
            {def.example && <p className="font-book text-label-secondary italic">“{def.example}”</p>}
            {def.translation && <p className="text-label-secondary">{language(def.translation.lang)}: {def.translation.text}</p>}
          </>
        )}
      </div>

      {!def?.properNoun && (
        <div className="mt-3 flex min-h-8.5 items-center">
          {saved ? (
            <p role="status" className="flex items-center gap-1.5 text-sm text-success"><Check className="size-4" />Kept in your words</p>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => void save()}>Keep this word</Button>
          )}
        </div>
      )}
    </motion.div>,
    document.body,
  );
}

/** "de" → "German", in the reader's own language. */
function language(tag: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}
