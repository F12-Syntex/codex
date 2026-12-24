"use client";

/** The book you left: how long ago, where the story was, and the way back in. */

import * as React from "react";
import { X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { useBookAIPrefs } from "@/lib/ai/chapters";
import { useAISettings } from "@/lib/ai/useAISettings";
import { useRecap } from "@/lib/knowledge/useKnowledge";
import { useBookOutline } from "@/lib/library/useBookOutline";
import type { MockItem } from "@/lib/mock-data";
import { plural } from "@/lib/stats/format";

const HIDDEN_KEY = "codex:last-time-hidden";
const DAY = 86_400_000;

function awayLabel(days: number): string {
  if (days < 1) return "You read this today";
  if (days < 2) return "You read this yesterday";
  return days < 60 ? `You were away ${days} days` : `You were away ${plural(Math.floor(days / 30), "month")}`;
}

/** Whole days between two moments by the calendar, so last night counts as yesterday. */
function daysSince(then: number, now: number): number {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  return Math.round((midnight(now) - midnight(then)) / DAY);
}

export function LastTimeCard({ item, lastReadAt }: { item: MockItem; lastReadAt: number }) {
  const { read, progress } = useLibrary();
  const place = progress[item.filePath];
  const { chapters } = useBookOutline(item.filePath);
  const { prefs } = useBookAIPrefs(item.filePath);
  const { settings } = useAISettings();
  // Asking main whether a recap is due would count as opening the book, so the card looks at the date itself.
  const { recap, loading, error, generate, markSeen } = useRecap(item.filePath, { bookTitle: item.title, enabled: false });
  const [now] = React.useState(Date.now);
  const stamp = `${item.filePath}:${lastReadAt}`;
  const [hidden, setHidden] = React.useState(() => localStorage.getItem(HIDDEN_KEY) === stamp);

  const days = daysSince(lastReadAt, now);
  const canRecap = !!settings?.hasKey && (place?.chapter ?? 0) > 0;
  const auto = canRecap && !hidden && days >= 2 && prefs?.recapOnReopen === true;
  const asked = React.useRef(false);
  React.useEffect(() => {
    if (!auto || asked.current) return;
    asked.current = true;
    void generate();
  }, [auto, generate]);

  if (hidden) return null;
  const chapter = place && chapters?.find((c) => c.index === place.chapter);
  const story = recap ? [...recap.bullets.slice(-2), recap.leftOff].filter(Boolean).join(" ") : null;
  const resume = () => {
    if (recap) markSeen();
    read(item);
  };
  return (
    <section aria-label="Last time" className="relative flex min-w-86 flex-1 items-center gap-4 rounded-xl bg-fill-tertiary py-3.5 pr-11 pl-3.5">
      <Cover src={item.cover} title={item.title} className="w-16 rounded-xs" />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-label-secondary">{awayLabel(days)}</p>
        <p title={story ?? undefined} className="line-clamp-3 text-base text-pretty text-label">
          <strong className="font-bold">{story ? "Last time" : item.title}</strong>{" "}
          {story ?? (loading ? "Looking back at the story…" : chapter ? `You stopped in ${chapter.title}.` : "Your place is saved.")}
        </p>
        {error && <p role="alert" className="text-xs text-danger">Couldn’t write the recap. {error.message}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Button size="sm" onClick={resume}>Continue reading</Button>
          {canRecap && !recap && !loading && <Button variant="ghost" size="sm" onClick={() => void generate()}>What happened so far?</Button>}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-2 right-2"
        aria-label="Hide until you read again"
        title="Hide until you read again"
        onClick={() => {
          localStorage.setItem(HIDDEN_KEY, stamp);
          setHidden(true);
        }}
      >
        <X />
      </Button>
    </section>
  );
}
