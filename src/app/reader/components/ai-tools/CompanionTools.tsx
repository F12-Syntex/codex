"use client";

/** AI Tools → "Memory": the check-in, saved questions, the end-of-chapter offer and the series catch-up. */

import { useEffect, useState } from "react";
import { BellRing, History, ListChecks, RotateCcw } from "@/components/icons";
import type { QuizOverview, SeriesPosition } from "@shared/assistant/types";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { CompanionView } from "@/components/companion/ReaderCompanions";
import { hasRpc } from "@/lib/ai/rpc";
import { companion } from "@/lib/assistant/bridge";
import { CHECK_IN_OFFER, useFlag } from "@/lib/companion/prefs";
import { useFrontier } from "@/lib/knowledge/useKnowledge";

export function CompanionTools({ filePath, chapterIndex, chapterLabel, disabled, onOpen }: {
  filePath: string;
  chapterIndex: number;
  chapterLabel: (index: number) => string;
  disabled?: boolean;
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
  const target = finished >= chapterIndex ? chapterIndex : finished;
  const last = overview && Object.values(overview.results).find((r) => r.chapterIndex === target);
  const which = target === chapterIndex ? "This chapter" : `${chapterLabel(target)}, the last one you finished`;

  return (
    <ListGroup title="Memory">
      <ListRow
        icon={<ListChecks strokeWidth={1.75} />}
        label="Check-in"
        description={target < 0 ? "Ready when you finish a chapter" : last ? `Last time: ${last.score} of ${last.total} right` : which}
      >
        <Button size="sm" variant="secondary" disabled={disabled || target < 0} onClick={() => onOpen({ kind: "checkIn", chapterIndex: target })}>
          Start
        </Button>
      </ListRow>
      {!!overview?.saved && (
        <ListRow
          icon={<RotateCcw strokeWidth={1.75} />}
          label="Saved questions"
          description={overview.due > 0 ? `${overview.due} due now` : `${overview.saved} kept, none due today`}
        >
          <Button size="sm" variant="secondary" onClick={() => onOpen({ kind: "checkIn", chapterIndex: null })}>Review</Button>
        </ListRow>
      )}
      <ListRow icon={<BellRing strokeWidth={1.75} />} label="Offer check-ins" description="At the end of a chapter">
        <Switch size="sm" checked={offer ?? true} onCheckedChange={setOffer} aria-label="Offer check-ins at the end of a chapter" />
      </ListRow>
      {series && (
        <ListRow icon={<History strokeWidth={1.75} />} label={`Before book ${series.number}`} description="What happened earlier in the series">
          <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onOpen({ kind: "series" })}>Open</Button>
        </ListRow>
      )}
    </ListGroup>
  );
}
