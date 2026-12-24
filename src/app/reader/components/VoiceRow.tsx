"use client";

/** One speaker and their voice: a row that opens a searchable voice list with previews. */

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Loader2, Search, Sparkles, Square, Volume2 } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { EdgeVoice } from "../lib/types";

export const voiceName = (v: { shortName: string }) => v.shortName.split("-").pop()?.replace("Neural", "") ?? v.shortName;

const FALLBACK_SAMPLE = "This is how I sound when I read to you.";

interface VoiceRowProps {
  label: string;
  /** Extra word after the voice name. */
  detail?: string;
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
  /** Inside a filled group: rows get side padding and a hover fill. */
  inset?: boolean;
}

export function VoiceRow({ label, detail, speaking, voices, selected, pitch = 0, sample, open, onOpenChange, onSelect, onAutomatic, inset }: VoiceRowProps) {
  const current = voices.find((v) => v.shortName === selected);
  return (
    <div>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        className={cn(
          "focus-ring group/voice flex h-8 w-full items-center gap-2 rounded-md text-left transition-colors",
          inset && "px-2 hover:bg-fill-tertiary",
          speaking && "bg-fill-secondary",
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate text-sm text-label", speaking && "font-medium")}>{label}</span>
        {speaking && <Volume2 className="size-3.5 shrink-0 text-brand" strokeWidth={2} aria-label="Speaking" />}
        <span className="max-w-28 shrink-0 truncate text-sm text-label-secondary transition-colors group-hover/voice:text-label">
          {current ? voiceName(current) : inset ? voiceName({ shortName: selected }) : "Select voice"}
        </span>
        {detail && <span className="shrink-0 text-2xs text-label-secondary">{detail}</span>}
        <ChevronDown
          className={cn("size-4 shrink-0 text-label-tertiary transition-transform duration-300 ease-apple", open && "rotate-180")}
          strokeWidth={1.75}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", bounce: 0, duration: 0.35 }}
            className="overflow-hidden"
          >
            <VoiceList
              label={label}
              voices={voices}
              selected={selected}
              pitch={pitch}
              sample={sample}
              onSelect={(v) => { onSelect(v); onOpenChange(false); }}
              onAutomatic={onAutomatic && (() => { onAutomatic(); onOpenChange(false); })}
              className={inset ? "py-1" : "mt-1 rounded-lg bg-fill-quaternary p-1.5"}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function VoiceList({ label, voices, selected, pitch, sample, onSelect, onAutomatic, className }: {
  label: string;
  voices: EdgeVoice[];
  selected: string;
  pitch: number;
  sample: string;
  onSelect: (shortName: string) => void;
  onAutomatic?: () => void;
  className?: string;
}) {
  const [search, setSearch] = useState("");
  const preview = useVoicePreview(sample);
  const q = search.trim().toLowerCase();
  const shown = voices.filter((v) => !q || [v.shortName, v.locale, v.gender].some((t) => t.toLowerCase().includes(q)));

  return (
    <div className={className}>
      <label className="flex h-8 items-center gap-2 rounded-full bg-fill-tertiary px-3">
        <Search className="size-3.5 shrink-0 text-label-tertiary" strokeWidth={1.75} />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search voices"
          aria-label={`Search voices for ${label}`}
          autoFocus
          className="min-w-0 flex-1 bg-transparent text-xs text-label outline-none placeholder:text-label-tertiary"
        />
      </label>
      <div className="mt-1 max-h-52 overflow-y-auto">
        {onAutomatic && !q && (
          <button
            type="button"
            onClick={onAutomatic}
            className="focus-ring flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-label transition-colors hover:bg-fill-tertiary"
          >
            <Sparkles className="size-3.5 shrink-0 text-brand" strokeWidth={2} />
            Choose for me
          </button>
        )}
        {shown.map((v) => {
          const on = v.shortName === selected;
          const state = preview.voice === v.shortName ? preview.state : null;
          return (
            <div key={v.shortName} className={cn("flex items-center rounded-md transition-colors", on ? "bg-brand text-brand-fg" : "text-label hover:bg-fill-tertiary")}>
              <button
                type="button"
                onClick={() => onSelect(v.shortName)}
                aria-pressed={on}
                className="focus-ring flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left text-xs"
              >
                <Check className={cn("size-3.5 shrink-0", !on && "invisible")} strokeWidth={2} />
                <span className="min-w-0 flex-1 truncate">{voiceName(v)}</span>
                <span className={cn("shrink-0 text-2xs", on ? "opacity-80" : "text-label-secondary")}>{v.gender}</span>
                <span className={cn("w-11 shrink-0 text-right text-2xs", on ? "opacity-80" : "text-label-secondary")}>{v.locale}</span>
              </button>
              <button
                type="button"
                onClick={() => preview.toggle(v.shortName, on ? pitch : 0)}
                aria-label={state ? `Stop ${voiceName(v)}` : `Hear ${voiceName(v)}`}
                title={state ? "Stop" : "Hear this voice"}
                className="focus-ring grid size-8 shrink-0 place-items-center rounded-md opacity-70 transition-opacity hover:opacity-100"
              >
                {state === "loading" ? <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
                  : state === "playing" ? <Square className="size-3 fill-current" strokeWidth={2} />
                  : <Volume2 className="size-3.5" strokeWidth={1.75} />}
              </button>
            </div>
          );
        })}
        {shown.length === 0 && (
          <p className="px-2 py-3 text-center text-xs text-label-secondary">{voices.length === 0 ? "Loading voices…" : "No voice matches."}</p>
        )}
      </div>
    </div>
  );
}

function useVoicePreview(sample: string) {
  const [active, setActive] = useState<{ voice: string; state: "loading" | "playing" } | null>(null);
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
    setActive({ voice, state: "loading" });
    try {
      const text = sample.trim().slice(0, 160) || FALLBACK_SAMPLE;
      const res = await window.electronAPI?.ttsSynthesize(text, voice, "+0%", `${pitch >= 0 ? "+" : ""}${pitch}Hz`, "100%");
      if (id !== run.current) return;
      if (!res) return setActive(null);
      const a = new Audio(`data:audio/mp3;base64,${res.audio}`);
      audio.current = a;
      a.onended = () => { if (id === run.current) setActive(null); };
      await a.play();
      if (id === run.current) setActive({ voice, state: "playing" });
    } catch {
      if (id === run.current) setActive(null);
    }
  };

  return { voice: active?.voice ?? null, state: active?.state ?? null, toggle };
}
