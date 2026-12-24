"use client";

/** Help with remembering: the check-in, the questions kept from earlier ones, and the series so far. */

import { useEffect, useState } from "react";
import type { QuizOverview, SeriesPosition } from "@shared/assistant/types";
import { Switch } from "@/components/ui/switch";
import type { CompanionView } from "@/components/companion/ReaderCompanions";
import { hasRpc } from "@/lib/ai/rpc";
import { companion } from "@/lib/assistant/bridge";
import { CHECK_IN_OFFER, useFlag } from "@/lib/companion/prefs";
import { useFrontier } from "@/lib/knowledge/useKnowledge";
import { isNonStoryTitle } from "@/lib/chapter-labels";
import { AskRow } from "./AskRow";

export function RememberTools({ filePath, chapterIndex, chapterLabel, onOpen }: {
  filePath: string;
  chapterIndex: number;
  chapterLabel: (index: number) => string;
  onOpen: (view: CompanionView) => void;
}) {
  const frontier = useFrontier(filePath);
  const [overview, setOverview] = useState<QuizOverview | null>(null);
  const [series, setSeries] = useState<SeriesPosition | null>(null);
  const [offer, setOffer] = useFlag(CHECK_IN_OFFER, true);

  useEffect(() => {
    if (!hasRpc()) return;
    let live = true;
    companion.quizOverview(filePath).then((o) => { if (live) setOverview(o); }, () => undefined);
    companion.findSeries(filePath).then((s) => { if (live) setSeries(s); }, () => undefined);
    return () => { live = false; };
  }, [filePath]);

  // The chapter being read counts once its last page has been seen; before that, ask about the last finished one.
  const finished = frontier ? frontier.chapterIndex : -1;
  // The contents page has nothing to ask about.
  const target = finished >= chapterIndex ? chapterIndex : isNonStoryTitle(chapterLabel(finished)) ? -1 : finished;
  const last = overview && Object.values(overview.results).find((r) => r.chapterIndex === target);
  const about = target === chapterIndex ? "This chapter" : `${chapterLabel(target)}, the last one you finished`;

  return (
    <>
      <AskRow
        disabled={target < 0}
        note={target < 0 ? "Ready when you finish a chapter" : last ? `Last time: ${last.score} of ${last.total} right` : about}
        onClick={() => onOpen({ kind: "checkIn", chapterIndex: target })}
      >
        Check what you remember
      </AskRow>
      {!!overview?.saved && (
        <AskRow note={overview.due > 0 ? `${overview.due} due now` : `${overview.saved} kept, none due today`} onClick={() => onOpen({ kind: "checkIn", chapterIndex: null })}>
          Go over saved questions
        </AskRow>
      )}
      {series && <AskRow note="What happened earlier in the series" onClick={() => onOpen({ kind: "series" })}>Before book {series.number}</AskRow>}
      <label className="flex min-h-10 cursor-pointer items-center justify-between gap-4 text-sm text-label-secondary">
        Offer a check-in after each chapter
        <Switch size="sm" checked={offer ?? true} onCheckedChange={setOffer} />
      </label>
    </>
  );
}
