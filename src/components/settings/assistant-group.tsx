"use client";

/** What Buddy, the wiki and look-ups may give away, and the language they translate into. */

import type { PublicAISettings } from "@shared/ai/types";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { MenuSelect } from "@/components/ui/menu-select";
import type { useAISettings } from "@/lib/ai/useAISettings";
import { languageOptions } from "./languages";

const SPOILERS: { value: PublicAISettings["spoilerMode"]; label: string }[] = [
  { value: "frontier", label: "As far as I have read" },
  { value: "position", label: "Up to the open page" },
  { value: "off", label: "The whole book" },
];
const NOTES: Record<PublicAISettings["spoilerMode"], string> = {
  frontier: "Nothing past the furthest page you reached",
  position: "Nothing past the page you are on, even in a reread",
  off: "Answers may give away the ending",
};

export function AssistantGroup({ settings, update }: { settings: PublicAISettings; update: ReturnType<typeof useAISettings>["update"] }) {
  const { selected, options } = languageOptions(settings.targetLanguage);
  return (
    <ListGroup title="Assistant">
      <ListRow label="May talk about" description={NOTES[settings.spoilerMode]}>
        <MenuSelect label="May talk about" value={settings.spoilerMode} onValueChange={(v) => void update({ spoilerMode: v })} options={SPOILERS} className="w-48" />
      </ListRow>
      <ListRow label="Translate into">
        {/* Picking the language already shown keeps a regional tag ("en-US"). */}
        <MenuSelect label="Translate into" value={selected} onValueChange={(v) => { if (v !== selected) void update({ targetLanguage: v }); }} options={options} className="w-48" />
      </ListRow>
    </ListGroup>
  );
}
