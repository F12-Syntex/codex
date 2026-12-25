"use client";

/**
 * The AI features a book starts with (`AISettings.defaults`). A book whose own switches were changed
 * in its AI tools keeps them. Shown in Settings and in the welcome.
 */

import type { AISettings, BookAIPrefs, PublicAISettings } from "@shared/ai/types";
import { useReaderSettings } from "@/app/reader/hooks/useReaderSettings";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { Switch } from "@/components/ui/switch";
import { CHECK_IN_OFFER, useFlag } from "@/lib/companion/prefs";

type Toggle = Exclude<keyof BookAIPrefs, "rewrite">;

const ROWS: { key: Toggle; label: string; description: string }[] = [
  { key: "knowledge", label: "Story wiki", description: "People, places and events, as you read" },
  { key: "formatting", label: "Formatting", description: "Styled dialogue, status windows, sound effects" },
  { key: "recapOnReopen", label: "Recap when you come back", description: "A short reminder after some time away" },
  { key: "titles", label: "Chapter titles", description: "Names for chapters that have none" },
  { key: "comments", label: "Comments", description: "Reactions from a fellow reader, beside the text" },
  { key: "heat", label: "Chapter heat", description: "How big each chapter you finish was, from 0 to 100" },
  { key: "prefetchNext", label: "Prepare ahead", description: "Works on the next chapter while you read this one" },
];

export function EveryBookGroup({ settings, update, only, children }: {
  settings: PublicAISettings;
  update: (patch: Partial<AISettings>) => unknown;
  /** Show just these rows. */
  only?: readonly Toggle[];
  /** More rows, below the switches. */
  children?: React.ReactNode;
}) {
  const rows = only ? ROWS.filter((r) => only.includes(r.key)) : ROWS;
  return (
    <ListGroup title="AI for every book" footer="Chapters are sent to OpenRouter as you reach them. A book you changed in its AI tools keeps its own choices.">
      {rows.map(({ key, label, description }) => (
        <ListRow key={key} label={label} description={description}>
          <Switch
            checked={settings.defaults[key]}
            onCheckedChange={(on) => void update({ defaults: { ...settings.defaults, [key]: on } })}
            aria-label={`${label} in every book`}
          />
        </ListRow>
      ))}
      {children}
    </ListGroup>
  );
}

/** Two more choices for every book that are not AI settings: one needs no AI, one is only an offer. */
export function EveryBookExtras() {
  const { settings, updateSetting } = useReaderSettings();
  const [checkIn, setCheckIn] = useFlag(CHECK_IN_OFFER, true);
  return (
    <>
      <ListRow label="Game elements" description="Stat screens and quests as cards. Works without AI">
        <Switch checked={settings.gameElements} onCheckedChange={(v) => updateSetting("gameElements", v)} aria-label="Game elements in every book" />
      </ListRow>
      <ListRow label="Check-ins" description="Offers a few questions at the end of a chapter">
        <Switch checked={checkIn ?? true} onCheckedChange={setCheckIn} aria-label="Check-ins in every book" />
      </ListRow>
    </>
  );
}
