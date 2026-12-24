"use client";

/** Premium voices: what there is to choose from, and the audio already paid for. */

import { useCallback, useEffect, useState } from "react";
import type { PaidVoiceModel, SavedAudio } from "@shared/tts/voices";
import { hasRpc } from "@/lib/ai/rpc";
import { speech } from "./bridge";

/** Models with their voices, cheapest first per service. Null while loading. */
export function usePremiumVoices(): { models: PaidVoiceModel[] | null; reload: () => void } {
  const [models, setModels] = useState<PaidVoiceModel[] | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    const ask = hasRpc() ? speech.premiumVoices().then((c) => c.models, () => []) : Promise.resolve([]);
    void ask.then((m) => { if (live) setModels(m); });
    return () => { live = false; };
  }, [turn]);
  const reload = useCallback(() => {
    setModels(null);
    setTurn((t) => t + 1);
  }, []);
  return { models, reload };
}

export function useSavedAudio(): { saved: SavedAudio | null; setLimit: (mb: number | null) => Promise<void>; clear: () => Promise<void> } {
  const [saved, setSaved] = useState<SavedAudio | null>(null);
  useEffect(() => {
    if (!hasRpc()) return;
    let live = true;
    speech.savedAudio().then((s) => { if (live) setSaved(s); }, () => undefined);
    return () => { live = false; };
  }, []);
  const setLimit = useCallback(async (mb: number | null) => setSaved(await speech.setSavedAudioLimit(mb)), []);
  const clear = useCallback(async () => setSaved(await speech.clearSavedAudio()), []);
  return { saved, setLimit, clear };
}
