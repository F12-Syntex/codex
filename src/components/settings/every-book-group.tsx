"use client";

/**
 * "In every book" — the AI features a book starts with (`AISettings.defaults`). A book whose own
 * switches were changed in AI tools keeps them. Shown in Settings → Intelligence and in the welcome.
 */

import * as React from "react";
import { BookMarked, FastForward, History, MessageCircle, Paintbrush, Type } from "@/components/icons";
import type { AISettings, BookAIPrefs, PublicAISettings } from "@shared/ai/types";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { Switch } from "@/components/ui/switch";

type Toggle = Exclude<keyof BookAIPrefs, "rewrite">;

const ROWS: { key: Toggle; label: string; description: string; Icon: React.ElementType }[] = [
  { key: "knowledge", label: "Wiki", description: "Builds a record of people, places and events as you read", Icon: BookMarked },
  { key: "formatting", label: "Formatting", description: "Styles dialogue, letters and stat screens", Icon: Paintbrush },
  { key: "titles", label: "Titles", description: "Names chapters that have none", Icon: Type },
  { key: "comments", label: "Comments", description: "Reactions from a fellow reader", Icon: MessageCircle },
  { key: "recapOnReopen", label: "Recap when you return", description: "A short reminder after some days away", Icon: History },
  { key: "prefetchNext", label: "Prepare ahead", description: "Works on the next chapter while you read this one", Icon: FastForward },
];

export function EveryBookGroup({ settings, update, only }: {
  settings: PublicAISettings;
  update: (patch: Partial<AISettings>) => unknown;
  /** Show just these rows. */
  only?: readonly Toggle[];
}) {
  const rows = only ? ROWS.filter((r) => only.includes(r.key)) : ROWS;
  return (
    <ListGroup
      title="In every book"
      footer="Chapters are sent to OpenRouter as you reach them. Books you’ve changed in AI tools keep their own choices."
    >
      {rows.map(({ key, label, description, Icon }) => (
        <ListRow key={key} icon={<Icon strokeWidth={1.75} />} label={label} description={description}>
          <Switch
            checked={settings.defaults[key]}
            onCheckedChange={(on) => void update({ defaults: { ...settings.defaults, [key]: on } })}
            aria-label={`${label} in every book`}
          />
        </ListRow>
      ))}
    </ListGroup>
  );
}
