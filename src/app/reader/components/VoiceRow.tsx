"use client";

/** One speaker and their voice: a row that opens a searchable voice list with previews. */

import { useEffect, useRef, useState } from "react";
import { parsePaidVoice, voiceName } from "@shared/tts/voices";
import { VOICE_PREVIEW_DIR, VOICE_PREVIEW_MANIFEST, previewKey, previewSampleText } from "@shared/tts/previews";
import { Check, ChevronDown, Loader2, Square, Volume2 } from "@/components/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SearchField } from "@/components/ui/search-field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { EdgeVoice } from "../lib/types";
import { PremiumVoices } from "./PremiumVoices";

const FALLBACK_SAMPLE = "This is how I sound when I read to you.";

export interface Priced {
  chars: number;
  /** "this chapter" */
  of: string;
}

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
  /** What this speaker reads, for the price of premium voices. */
  priced?: Priced;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (shortName: string) => void;
  /** Offered when the voice was chosen by hand: go back to the automatic one. */
  onAutomatic?: () => void;
}

export function VoiceRow({ label, speaking, voices, selected, pitch = 0, sample, priced, open, onOpenChange, onSelect, onAutomatic }: VoiceRowProps) {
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
          <span className="block truncate text-xs text-label-secondary">{selected ? voiceName(selected) : "Choose a voice"}{speaking && ", speaking now"}</span>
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
          priced={priced}
          onSelect={(v) => { onSelect(v); onOpenChange(false); }}
          onAutomatic={onAutomatic && (() => { onAutomatic(); onOpenChange(false); })}
        />
      )}
    </div>
  );
}

type Tab = "free" | "google" | "openrouter";
const TABS: { value: Tab; label: string }[] = [
  { value: "free", label: "Free" },
  { value: "google", label: "Google" },
  { value: "openrouter", label: "OpenRouter" },
];

function VoiceList({ label, voices, selected, pitch, sample, priced, onSelect, onAutomatic }: {
  label: string;
  voices: EdgeVoice[];
  selected: string;
  pitch: number;
  sample: string;
  priced?: Priced;
  onSelect: (shortName: string) => void;
  onAutomatic?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>(parsePaidVoice(selected)?.service ?? "free");
  const preview = useVoicePreview(sample);
  const q = search.trim().toLowerCase();
  const shown = voices.filter((v) => !q || [v.shortName, v.locale, v.gender].some((t) => t.toLowerCase().includes(q)));

  return (
    <div className="mt-1 mb-3">
      <SegmentedControl aria-label={`Kind of voice for ${label}`} size="sm" fill value={tab} onValueChange={setTab} options={TABS} className="mb-2" />
      <SearchField value={search} onChange={setSearch} placeholder={`Search voices for ${label}`} autoFocus />
      <div className="mt-1.5 -mr-2 max-h-80 overflow-y-auto pr-2">
        {onAutomatic && !q && (
          <button type="button" onClick={onAutomatic} className="focus-ring flex h-9 w-full items-center rounded-md px-2 text-left text-sm text-label transition-colors duration-150 hover:bg-fill-tertiary">
            Choose for me
          </button>
        )}
        {tab === "free" ? (
          <>
            {shown.map((v) => (
              <VoiceOption key={v.shortName} id={v.shortName} note={`${v.gender}, ${v.locale}`} selected={v.shortName === selected} pitch={v.shortName === selected ? pitch : 0} preview={preview} onSelect={onSelect} />
            ))}
            {shown.length === 0 && <p className="px-2 py-3 text-xs text-label-secondary">{voices.length === 0 ? "The voices load when you’re online." : "No voice matches."}</p>}
          </>
        ) : (
          <PremiumVoices key={tab} service={tab} search={q} selected={selected} priced={priced} preview={preview} onSelect={onSelect} />
        )}
      </div>
      {preview.error && <p role="alert" className="px-2 pt-2 text-xs text-danger">{preview.error}</p>}
    </div>
  );
}

/** One voice: choose it, or hear it first. */
export function VoiceOption({ id, note, selected, pitch = 0, hearNote, preview, onSelect }: {
  id: string;
  note?: string;
  selected: boolean;
  pitch?: number;
  /** What hearing it costs. */
  hearNote?: string;
  preview: VoicePreview;
  onSelect: (id: string) => void;
}) {
  const name = voiceName(id);
  const state = preview.voice === id ? preview.state : null;
  return (
    <div className="flex items-center rounded-md transition-colors duration-150 hover:bg-fill-tertiary">
      <button type="button" onClick={() => onSelect(id)} aria-pressed={selected} className="focus-ring flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left">
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm", selected ? "font-semibold text-brand" : "text-label")}>{name}</span>
          {note && <span className="block truncate text-xs text-label-secondary">{note}</span>}
        </span>
        {selected && <Check className="size-4 shrink-0 text-brand" />}
      </button>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => void preview.toggle(id, pitch)}
            aria-label={state ? `Stop ${name}` : `Hear ${name}${hearNote ? `, ${hearNote}` : ""}`}
            className="focus-ring grid size-9 shrink-0 place-items-center rounded-md text-label-secondary transition-colors duration-150 hover:text-label"
          >
            {state === "loading" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              : state === "playing" ? <Square className="size-3.5 fill-current" />
              : <Volume2 className="size-4" />}
          </button>
        </TooltipTrigger>
        <TooltipContent>{state ? "Stop" : `Hear this voice${hearNote ? `, ${hearNote}` : ""}`}</TooltipContent>
      </Tooltip>
    </div>
  );
}

let clips: Promise<Record<string, string>> | null = null;
/** A recording of a premium voice that ships with Codex, if there is one (`yarn voice-previews`). */
async function shippedClip(voice: string): Promise<string | null> {
  const paid = parsePaidVoice(voice);
  if (!paid) return null;
  clips ??= fetch(`/${VOICE_PREVIEW_DIR}/${VOICE_PREVIEW_MANIFEST}`).then((r) => r.json()).then((m) => m?.clips ?? {}).catch(() => ({}));
  const file = (await clips)[previewKey(paid.model, paid.voice)];
  return file ? `/${VOICE_PREVIEW_DIR}/${encodeURIComponent(file)}` : null;
}

export type VoicePreview = ReturnType<typeof useVoicePreview>;

function useVoicePreview(sample: string) {
  const [active, setActive] = useState<{ voice: string; state: "loading" | "playing" } | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    setError(null);
    setActive({ voice, state: "loading" });
    let why = "That voice didn’t answer. Check your connection.";
    try {
      const paid = parsePaidVoice(voice);
      let src = await shippedClip(voice);
      if (id !== run.current) return;
      if (!src) {
        // Always the same short line for a premium voice: it is paid for once, then kept.
        const text = paid ? previewSampleText(paid.model, paid.voice) : sample.trim().slice(0, 160) || FALLBACK_SAMPLE;
        const res = await window.electronAPI?.ttsSynthesize(text, voice, "+0%", `${pitch >= 0 ? "+" : ""}${pitch}Hz`, "100%");
        if (id !== run.current) return;
        if (!res) throw new Error("no audio");
        if ("error" in res) {
          why = res.error.message;
          throw new Error(why);
        }
        src = `data:audio/mp3;base64,${res.audio}`;
      }
      const a = new Audio(src);
      audio.current = a;
      a.onended = () => { if (id === run.current) setActive(null); };
      await a.play();
      if (id === run.current) setActive({ voice, state: "playing" });
    } catch {
      if (id === run.current) { setActive(null); setError(why); }
    }
  };

  return { voice: active?.voice ?? null, state: active?.state ?? null, error, toggle };
}
