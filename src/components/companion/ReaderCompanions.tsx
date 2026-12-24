"use client";

/**
 * Reading companions in the reader: opens the check-in, Simplify, "Story so far" and series
 * catch-up, keeps them alive while the reader looks at a passage, and quietly offers a check-in at
 * the end of a chapter (or a catch-up before a later volume) in the bottom row's left slot.
 */

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X } from "@/components/icons";
import type { Frontier } from "@shared/knowledge/types";
import type { QuizOverview, SeriesPosition } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import { useAIHealth } from "@/lib/ai/useAISettings";
import { useBulkRun } from "@/lib/ai/chapters";
import { hasRpc } from "@/lib/ai/rpc";
import { companion } from "@/lib/assistant/bridge";
import type { SelectionPayload } from "@/lib/assistant/selection";
import { CHECK_IN_OFFER, seriesOfferKey, useFlag } from "@/lib/companion/prefs";
import { cn } from "@/lib/utils";
import { CheckInModal } from "./CheckInModal";
import { SeriesCatchupModal } from "./SeriesCatchupModal";
import { SimplifyModal } from "./SimplifyModal";
import { StoryModal } from "./StoryModal";

export type CompanionView =
  /** `chapterIndex: null` reviews the saved questions. */
  | { kind: "checkIn"; chapterIndex: number | null }
  | { kind: "simplify"; selection: SelectionPayload }
  | { kind: "story"; entity: { id: string; name: string } }
  | { kind: "series" };

export interface ReaderCompanionsProps {
  filePath: string;
  bookTitle?: string;
  view: CompanionView | null;
  onViewChange: (view: CompanionView | null) => void;
  /** Its dialog covers the page (not while it waits aside). Pass a stable function. */
  onOpenChange: (open: boolean) => void;
  chapterLabel: (index: number) => string;
  onReveal: (ref: ParaRef, chapterIndex: number) => void;
  /** Turn the Cleaned up reading mode on; omit when a mode is on already. */
  onReadCleanedUp?: () => void;
  frontier: Frontier | null;
  /** The chapter whose last page is showing, or null (also null while listening or speed reading). */
  endOfChapter: number | null;
  /** No chapter with a real amount of text is finished yet (a cover or title page doesn't count). */
  justStarted: boolean;
  /** No panel is open, so the bottom row is free for an offer. */
  roomForOffer: boolean;
  /** A pill holds the bottom-left slot. Pass a stable function. */
  onPillChange?: (shown: boolean) => void;
}

/** Counts the pills on screen, for `onPillChange`. */
const PillContext = React.createContext<(delta: 1 | -1) => void>(() => {});

const EXIT_MS = 260;

export function ReaderCompanions(props: ReaderCompanionsProps) {
  const { filePath, view, onViewChange, frontier, endOfChapter, justStarted, roomForOffer, onPillChange } = props;
  const pills = React.useRef(0);
  const countPill = React.useCallback((delta: 1 | -1) => {
    pills.current += delta;
    onPillChange?.(pills.current > 0);
  }, [onPillChange]);
  const [overview, setOverview] = React.useState<QuizOverview | null>(null);
  const refresh = React.useCallback(() => {
    if (hasRpc()) companion.quizOverview(filePath).then(setOverview, () => undefined);
  }, [filePath]);
  React.useEffect(() => refresh(), [refresh]);

  return (
    <PillContext.Provider value={countPill}>
      {view && <Companion key={viewKey(view)} {...props} view={view} onDone={() => onViewChange(null)} onChanged={refresh} />}
      {!view && roomForOffer && (
        <Offers filePath={filePath} frontier={frontier} endOfChapter={endOfChapter} justStarted={justStarted} overview={overview} chapterLabel={props.chapterLabel} onOpen={onViewChange} />
      )}
    </PillContext.Provider>
  );
}

function viewKey(v: CompanionView): string {
  switch (v.kind) {
    case "checkIn": return `checkIn:${v.chapterIndex}`;
    case "simplify": return `simplify:${v.selection.ref.paraId}:${v.selection.text}`;
    case "story": return `story:${v.entity.id}`;
    case "series": return "series";
  }
}

function Companion({ filePath, bookTitle, view, chapterLabel, onReveal, onReadCleanedUp, onOpenChange, onDone, onChanged }: ReaderCompanionsProps & {
  view: CompanionView;
  onDone: () => void;
  onChanged: () => void;
}) {
  // "aside": the dialog is hidden, not closed, while the reader looks at a passage it linked to.
  const [state, setState] = React.useState<"open" | "aside" | "closing">("open");
  React.useEffect(() => {
    if (state !== "closing") return;
    const id = setTimeout(onDone, EXIT_MS);
    return () => clearTimeout(id);
  }, [state, onDone]);

  React.useEffect(() => {
    onOpenChange(state === "open");
    return () => onOpenChange(false);
  }, [state, onOpenChange]);

  const base = { open: state === "open", onClose: () => setState("closing"), filePath, bookTitle };
  const reveal = (ref: ParaRef, chapterIndex: number) => {
    setState("aside");
    onReveal(ref, chapterIndex);
  };

  return (
    <>
      {view.kind === "checkIn" && <CheckInModal {...base} chapterIndex={view.chapterIndex} chapterLabel={chapterLabel} onReveal={reveal} onChanged={onChanged} />}
      {view.kind === "story" && <StoryModal {...base} entity={view.entity} chapterLabel={chapterLabel} onReveal={reveal} />}
      {view.kind === "series" && <SeriesCatchupModal {...base} />}
      {view.kind === "simplify" && <SimplifyModal open={base.open} onClose={base.onClose} bookTitle={bookTitle} selection={view.selection} onReadCleanedUp={onReadCleanedUp} />}
      <CornerPill
        filePath={filePath}
        show={state === "aside"}
        label={view.kind === "story" ? `Back to ${view.entity.name}’s story` : "Back to the check-in"}
        closeLabel="Stay here"
        onClick={() => setState("open")}
        onClose={onDone}
      />
    </>
  );
}

function Offers({ filePath, frontier, endOfChapter, justStarted, overview, chapterLabel, onOpen }: {
  filePath: string;
  frontier: Frontier | null;
  endOfChapter: number | null;
  justStarted: boolean;
  overview: QuizOverview | null;
  chapterLabel: (index: number) => string;
  onOpen: (view: CompanionView) => void;
}) {
  const { hasKey } = useAIHealth();
  const [offerCheckIn] = useFlag(CHECK_IN_OFFER, true);
  const [seriesClosed, setSeriesClosed] = useFlag(seriesOfferKey(filePath), false);
  const [passed, setPassed] = React.useState<number | null>(null);
  const [series, setSeries] = React.useState<SeriesPosition | null>(null);

  React.useEffect(() => {
    if (!justStarted || !hasRpc()) return;
    let live = true;
    companion.findSeries(filePath).then((s) => { if (live) setSeries(s); }, () => undefined);
    return () => { live = false; };
  }, [filePath, justStarted]);

  // A chapter opened from the contents isn't finished: the frontier says what was really read.
  const finished = endOfChapter !== null && !!frontier && frontier.chapterIndex >= endOfChapter - (frontier.mode === "position" ? 1 : 0);
  const taken = !!overview && Object.values(overview.results).some((r) => r.chapterIndex === endOfChapter);
  const checkIn = finished && offerCheckIn === true && !!overview && !taken && passed !== endOfChapter;
  const catchUp = !checkIn && justStarted && !!series && seriesClosed === false;
  const ready = hasKey === true;

  return (
    <>
      <CornerPill
        filePath={filePath}
        show={ready && checkIn}
        label={endOfChapter === null ? "" : `Check in on ${chapterLabel(endOfChapter)}`}
        closeLabel="Not now"
        onClick={() => { if (endOfChapter !== null) onOpen({ kind: "checkIn", chapterIndex: endOfChapter }); }}
        onClose={() => setPassed(endOfChapter)}
      />
      <CornerPill
        filePath={filePath}
        show={ready && catchUp}
        label={`Before book ${series?.number ?? ""}`}
        closeLabel="Don’t offer this again for this book"
        onClick={() => onOpen({ kind: "series" })}
        onClose={() => setSeriesClosed(true)}
      />
    </>
  );
}

/** Left slot of the bottom row, on the footer's centre line, so it never covers the text. The bulk
 *  run owns that slot: offers wait for it, and the way back moves up a row. */
function CornerPill({ filePath, show, label, closeLabel, onClick, onClose }: {
  filePath: string;
  show: boolean;
  label: string;
  closeLabel: string;
  onClick: () => void;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const bulk = useBulkRun(filePath);
  const count = React.useContext(PillContext);
  React.useEffect(() => {
    if (!show) return;
    count(1);
    return () => count(-1);
  }, [show, count]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 420, damping: 34 }}
          className={cn(
            "glass absolute left-4 z-40 flex h-10 max-w-[min(26rem,calc(50vw-344px))] items-center rounded-full p-1",
            bulk.status ? "bottom-14" : "bottom-2.5",
          )}
        >
          <button type="button" onClick={onClick} className="focus-ring pressable h-8 min-w-0 truncate rounded-full px-3 text-xs font-medium text-label hover:bg-fill-tertiary">
            {label}
          </button>
          <button type="button" aria-label={closeLabel} title={closeLabel} onClick={onClose} className="focus-ring pressable inline-flex size-8 shrink-0 items-center justify-center rounded-full text-label-tertiary hover:bg-fill-tertiary hover:text-label">
            <X className="size-3.5" strokeWidth={2} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
