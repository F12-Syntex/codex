"use client";

/** Listening: the narrator, how fast, and what is marked in the text. Shared with the reader. */

import * as React from "react";
import { VoiceRow } from "@/app/reader/components/VoiceRow";
import { useReaderSettings } from "@/app/reader/hooks/useReaderSettings";
import type { EdgeVoice, TTSHighlightMode } from "@/app/reader/lib/types";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { MenuSelect } from "@/components/ui/menu-select";
import { NumberStepper } from "@/components/ui/number-stepper";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { useAISettings } from "@/lib/ai/useAISettings";

const SAMPLE = "“Who are you?” said the Caterpillar. This was not an encouraging opening for a conversation.";
const LIGHT: { value: TTSHighlightMode; label: string }[] = [
  { value: "both", label: "Line and word" },
  { value: "paragraph", label: "The line" },
  { value: "word", label: "The word" },
  { value: "none", label: "Nothing" },
];

/** The voice list, fetched when the picker first opens: it comes from the network. */
function useVoices(wanted: boolean): EdgeVoice[] {
  const [voices, setVoices] = React.useState<EdgeVoice[]>([]);
  const missing = wanted && voices.length === 0;
  React.useEffect(() => {
    if (!missing) return;
    let live = true;
    window.electronAPI?.ttsGetVoices().then((v) => { if (live && Array.isArray(v)) setVoices(v); }, () => undefined);
    return () => { live = false; };
  }, [missing]);
  return voices;
}

export function VoiceGroup() {
  const { settings: s, updateSetting: set } = useReaderSettings();
  const { settings: ai, update } = useAISettings();
  const [open, setOpen] = React.useState(false);
  const voices = useVoices(open);
  return (
    <ListGroup title="Listening">
      <VoiceRow label="Narrator" voices={voices} selected={s.ttsVoice} pitch={s.ttsPitch} sample={SAMPLE} open={open} onOpenChange={setOpen} onSelect={(v) => set("ttsVoice", v)} />
      <ListRow label="Speed">
        <NumberStepper label="Speed" value={s.ttsRate} min={0.5} max={3} step={0.25} format={(v) => `${v}×`} onValueChange={(v) => set("ttsRate", v)} />
      </ListRow>
      <ListRow label="Light up">
        <MenuSelect label="Light up" value={s.ttsHighlightMode} onValueChange={(v) => set("ttsHighlightMode", v)} options={LIGHT} className="w-40" />
      </ListRow>
      <ListRow label="Go on to the next chapter">
        <Switch checked={s.ttsAutoAdvance} onCheckedChange={(v) => set("ttsAutoAdvance", v)} aria-label="Go on to the next chapter" />
      </ListRow>
      <ListRow label="A voice for each character" description="Codex picks one for everyone who speaks">
        <Switch checked={s.ttsFullCast} onCheckedChange={(v) => set("ttsFullCast", v)} aria-label="A voice for each character" />
      </ListRow>
      {ai && (
        <ListRow label="Rewritten chapters" description="Read the text on the page, or always the original">
          <SegmentedControl aria-label="Rewritten chapters" value={ai.readAloud} onValueChange={(v) => void update({ readAloud: v })} options={[{ value: "displayed", label: "As shown" }, { value: "original", label: "Original" }]} />
        </ListRow>
      )}
    </ListGroup>
  );
}
