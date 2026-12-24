"use client";

/** One speaker and their voice: a row that opens a searchable voice list with previews. */

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Square, Volume2 } from "@/components/icons";
import { SearchField } from "@/components/ui/search-field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { EdgeVoice } from "../lib/types";

export const voiceName = (v: { shortName: string }) => v.shortName.split("-").pop()?.replace("Neural", "") ?? v.shortName;

const FALLBACK_SAMPLE = "This is how I sound when I read to you.";

interface VoiceRowProps {
  label: string;
  /** This speaker is being heard now. */
  speaking?: boolean;
  voices: EdgeVoice[];
  selected: string;
  /** Pitch shift the current voice is used with (Hz). */
  pitch?: number;
  /** Text to try voices with. */
  sample: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (shortName: string) => void;
  /** Offered when the voice was chosen by hand: go back to the automatic one. */
  onAutomatic?: () => void;
}

export function VoiceRow({ label, speaking, voices, selected, pitch = 0, sample, open, onOpenChange, onSelect, onAutomatic }: VoiceRowProps) {
  return (
    <div>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        className="focus-ring -mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 text-left transition-colors duration-150 hover:bg-fill-tertiary"
      >
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm font-medium", speaking ? "text-brand" : "text-label")}>{label}</span>
          <span className="block truncate text-xs text-label-secondary">{selected ? voiceName({ shortName: selected }) : "Choose a voice"}{speaking && ", speaking now"}</span>
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 text-label-secondary transition-transform duration-150", open && "rotate-180")} />
      </button>
      {open && (
        <VoiceList
          label={label}
          voices={voices}
          selected={selected}
          pitch={pitch}
          sample={sample}
          onSelect={(v) => { onSelect(v); onOpenChange(false); }}
          onAutomatic={onAutomatic && (() => { onAutomatic(); onOpenChange(false); })}
        />
      )}
    </div>
  );
}

function VoiceList({ label, voices, selected, pitch, sample, onSelect, onAutomatic }: {
  label: string;
  voices: EdgeVoice[];
  selected: string;
  pitch: number;
  sample: string;
  onSelect: (shortName: string) => void;
  onAutomatic?: () => void;
}) {
  const [search, setSearch] = useState("");
  const preview = useVoicePreview(sample);
  const q = search.trim().toLowerCase();
  const shown = voices.filter((v) => !q || [v.shortName, v.locale, v.gender].some((t) => t.toLowerCase().includes(q)));

  return (
    <div className="mt-1 mb-3">
      <SearchField value={search} onChange={setSearch} placeholder={`Search voices for ${label}`} autoFocus />
      <div className="mt-1.5 -mr-2 max-h-60 overflow-y-auto pr-2">
        {onAutomatic && !q && (
          <button type="button" onClick={onAutomatic} className="focus-ring flex h-9 w-full items-center rounded-md px-2 text-left text-sm text-label transition-colors duration-150 hover:bg-fill-tertiary">
            Choose for me
          </button>
        )}
        {shown.map((v) => {
          const on = v.shortName === selected;
          const state = preview.voice === v.shortName ? preview.state : null;
          return (
            <div key={v.shortName} className="flex items-center rounded-md transition-colors duration-150 hover:bg-fill-tertiary">
              <button type="button" onClick={() => onSelect(v.shortName)} aria-pressed={on} className="focus-ring flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left">
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-sm", on ? "font-semibold text-brand" : "text-label")}>{voiceName(v)}</span>
                  <span className="block truncate text-xs text-label-secondary">{v.gender}, {v.locale}</span>
                </span>
                {on && <Check className="size-4 shrink-0 text-brand" />}
              </button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => void preview.toggle(v.shortName, on ? pitch : 0)}
                    aria-label={state ? `Stop ${voiceName(v)}` : `Hear ${voiceName(v)}`}
                    className="focus-ring grid size-9 shrink-0 place-items-center rounded-md text-label-secondary transition-colors duration-150 hover:text-label"
                  >
                    {state === "loading" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                      : state === "playing" ? <Square className="size-3.5 fill-current" />
                      : <Volume2 className="size-4" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent>{state ? "Stop" : "Hear this voice"}</TooltipContent>
              </Tooltip>
            </div>
          );
        })}
        {preview.failed && <p role="alert" className="px-2 py-2 text-xs text-danger">That voice didn’t answer. Check your connection.</p>}
        {shown.length === 0 && <p className="px-2 py-3 text-xs text-label-secondary">{voices.length === 0 ? "The voices load when you’re online." : "No voice matches."}</p>}
      </div>
    </div>
  );
}

function useVoicePreview(sample: string) {
  const [active, setActive] = useState<{ voice: string; state: "loading" | "playing" } | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);

  const stop = () => {
    run.current++;
    audio.current?.pause();
    audio.current = null;
  };
  useEffect(() => stop, []);

  const toggle = async (voice: string, pitch: number) => {
    stop();
    if (active?.voice === voice) return setActive(null);
    const id = run.current;
    setFailed(false);
    setActive({ voice, state: "loading" });
    try {
      const text = sample.trim().slice(0, 160) || FALLBACK_SAMPLE;
      const res = await window.electronAPI?.ttsSynthesize(text, voice, "+0%", `${pitch >= 0 ? "+" : ""}${pitch}Hz`, "100%");
      if (id !== run.current) return;
      if (!res) throw new Error("no audio");
      const a = new Audio(`data:audio/mp3;base64,${res.audio}`);
      audio.current = a;
      a.onended = () => { if (id === run.current) setActive(null); };
      await a.play();
      if (id === run.current) setActive({ voice, state: "playing" });
    } catch {
      if (id === run.current) { setActive(null); setFailed(true); }
    }
  };

  return { voice: active?.voice ?? null, state: active?.state ?? null, failed, toggle };
}
