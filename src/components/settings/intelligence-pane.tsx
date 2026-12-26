"use client";

/** Every AI setting in one column. The Settings page shows it on the right; the reader shows it in a sheet. */

import * as React from "react";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { useAISettings } from "@/lib/ai/useAISettings";
import { AssistantGroup } from "./assistant-group";
import { BudgetRow } from "./budget-row";
import { EveryBookExtras, EveryBookGroup } from "./every-book-group";
import { GoogleKeyGroup, KeyGroup } from "./key-group";
import { ModelsGroup } from "./models-group";
import { UsageGroup } from "./usage-group";

export function IntelligencePane() {
  const ai = useAISettings();
  const s = ai.settings;
  if (!s) {
    return (
      <ListGroup title="AI for every book">
        <ListRow label={ai.loading ? "Loading" : "Couldn't load the AI settings"} description={ai.error ?? undefined} />
      </ListGroup>
    );
  }
  // Without a working key nothing else here does anything, so it comes first.
  const keyFirst = !s.hasKey || ai.health === "auth_failed";
  const key = <React.Fragment key="key"><KeyGroup ai={ai} /><GoogleKeyGroup hasKey={s.hasGoogleKey} /></React.Fragment>;
  return (
    <>
      {keyFirst && key}
      <EveryBookGroup settings={s} update={ai.update}>
        <EveryBookExtras />
        <BudgetRow settings={s} update={ai.update} />
      </EveryBookGroup>
      <AssistantGroup settings={s} update={ai.update} />
      {!keyFirst && key}
      <ModelsGroup settings={s} update={ai.update} />
      <UsageGroup />
    </>
  );
}
