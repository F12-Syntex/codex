"use client";

/** The voices of one paid service: models with their price for this chapter, opened to pick a voice. */

import { useState } from "react";
import { formatUsd, paidVoiceId, paidVoiceLabel, parsePaidVoice, type PaidVoiceModel, type VoiceService } from "@shared/tts/voices";
import { previewSampleText } from "@shared/tts/previews";
import { ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useAISettings } from "@/lib/ai/useAISettings";
import { navigate } from "@/lib/shell/nav";
import { usePremiumVoices } from "@/lib/speech/premium";
import { cn } from "@/lib/utils";
import { VoiceOption, type Priced, type VoicePreview } from "./VoiceRow";

/** Where the text isn't known (Settings). */
const USUAL_CHAPTER: Priced = { chars: 10_000, of: "a chapter of about ten minutes" };

const KEY_NOTE: Record<VoiceService, string> = {
  google: "These need your own Gemini API key. Credits from Google AI Pro can pay for them.",
  openrouter: "These need an OpenRouter key and are paid from its credits.",
};

interface PremiumVoicesProps {
  service: VoiceService;
  /** Lower case. */
  search: string;
  selected: string;
  priced?: Priced;
  preview: VoicePreview;
  onSelect: (id: string) => void;
}

export function PremiumVoices({ service, search, selected, priced, preview, onSelect }: PremiumVoicesProps) {
  const { settings } = useAISettings();
  const { models: all, reload } = usePremiumVoices();
  const chosen = parsePaidVoice(selected);
  const [open, setOpen] = useState<string | null>(chosen?.model ?? null);
  const hasKey = service === "google" ? settings?.hasGoogleKey : settings?.hasKey;
  const { chars, of } = priced?.chars ? priced : USUAL_CHAPTER;

  if (!all) return <p role="status" className="px-2 py-3 text-xs text-label-secondary">Loading voices</p>;
  const models = all.filter((m) => m.service === service);
  if (!models.length) {
    return (
      <div className="flex items-center justify-between gap-3 px-2 py-2 text-xs text-label-secondary">
        <p>Couldn’t load these voices. Check your connection.</p>
        <Button size="sm" variant="secondary" onClick={reload}>Try again</Button>
      </div>
    );
  }
  const shown = models.flatMap((m) => {
    if (!search || `${m.provider} ${m.name}`.toLowerCase().includes(search)) return [{ model: m, voices: m.voices }];
    const voices = m.voices.filter((v) => `${paidVoiceLabel(v).name} ${v}`.toLowerCase().includes(search));
    return voices.length ? [{ model: m, voices }] : [];
  });

  return (
    <>
      {settings && !hasKey && (
        <div className="px-2 pt-1 pb-2">
          <p className="text-xs text-label-secondary">{KEY_NOTE[service]}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => navigate({ view: "settings", tab: "ai" })}>Add a key</Button>
        </div>
      )}
      <p className="px-2 pb-1 text-xs text-label-secondary">
        Prices are for {of}. Hearing it again is free.
      </p>
      {shown.map(({ model: m, voices }) => {
        const expanded = open === m.id || (!!search && voices.length < m.voices.length);
        return (
          <div key={m.id}>
            <button
              type="button"
              onClick={() => setOpen(expanded ? null : m.id)}
              aria-expanded={expanded}
              title={m.description || undefined}
              className="focus-ring flex min-h-12 w-full items-center gap-2 rounded-md px-2 text-left transition-colors duration-150 hover:bg-fill-tertiary"
            >
              <ChevronRight className={cn("size-3.5 shrink-0 text-label-secondary transition-transform duration-150", expanded && "rotate-90")} />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-sm font-medium", chosen?.model === m.id ? "text-brand" : "text-label")}>{m.name}</span>
                <span className="block truncate text-xs text-label-secondary">{service === "google" ? m.description : m.provider}</span>
              </span>
              <span className="shrink-0 text-xs text-label-secondary tabular-nums">about {formatUsd(chars * m.usdPerChar)}</span>
            </button>
            {expanded && (
              <div className="pl-5">
                {voices.map((v) => <PremiumOption key={v} model={m} voice={v} selected={selected} preview={preview} onSelect={onSelect} />)}
              </div>
            )}
          </div>
        );
      })}
      {shown.length === 0 && <p className="px-2 py-3 text-xs text-label-secondary">No voice matches.</p>}
    </>
  );
}

function PremiumOption({ model, voice, selected, preview, onSelect }: { model: PaidVoiceModel; voice: string; selected: string; preview: VoicePreview; onSelect: (id: string) => void }) {
  const id = paidVoiceId(model.service, model.id, voice);
  const cost = formatUsd(previewSampleText(model.id, voice).length * model.usdPerChar);
  return <VoiceOption id={id} note={paidVoiceLabel(voice).locale} selected={id === selected} hearNote={`about ${cost} the first time`} preview={preview} onSelect={onSelect} />;
}
