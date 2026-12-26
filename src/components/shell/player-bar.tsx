"use client";

/**
 * The bar along the bottom, on every page: the book you are in, read-aloud controls, and where you
 * are in the chapter. With no book open it offers the last one.
 */

import * as React from "react";
import { Slider as SliderPrimitive } from "radix-ui";
import { Headphones, HelpChat, Lines, Loader2, MoonStar, Pause, Play, Queue, SkipBack, SkipForward } from "@/components/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { placeLabel } from "@/lib/reading-progress";
import { isLibraryView, useRoute } from "@/lib/shell/nav";
import { setSleep, usePlayer, usePlayerElapsed, type Sleep } from "@/lib/shell/player";
import { useReaderSession } from "@/lib/shell/reader-session";
import { toggleShellFlag, useShellFlag } from "@/lib/shell/ui-state";
import { cn } from "@/lib/utils";

const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const SLEEPS: { value: string; label: string; choice: Sleep | null }[] = [
  { value: "off", label: "Off", choice: null },
  { value: "15", label: "In 15 minutes", choice: 15 },
  { value: "30", label: "In 30 minutes", choice: 30 },
  { value: "60", label: "In an hour", choice: 60 },
  { value: "chapter", label: "At the end of the chapter", choice: "chapter" },
];

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(t % 60).padStart(2, "0")}`;
};

const iconButton = "focus-ring pressable grid size-9 shrink-0 place-items-center rounded-md text-label-secondary hover:bg-fill-secondary hover:text-label disabled:pointer-events-none disabled:opacity-40";
const textButton = "focus-ring flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-label-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-label data-[state=open]:bg-fill-secondary data-[state=open]:text-label disabled:pointer-events-none disabled:opacity-40";

/** `now` that ticks while the sleep timer runs, to count it down. */
function useMinutesLeft(until: number | null | undefined): number | null {
  const [now, setNow] = React.useState(0);
  React.useEffect(() => {
    if (!until) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, [until]);
  return until && now ? Math.max(1, Math.ceil((until - now) / 60_000)) : null;
}

function Scrubber({ total, onSeek }: { total: number; onSeek?: (fraction: number) => void }) {
  const elapsed = usePlayerElapsed();
  const [drag, setDrag] = React.useState<number | null>(null);
  const at = drag ?? (total > 0 ? Math.min(1, elapsed / total) : 0);
  return (
    <div className="grid grid-cols-[3rem_1fr_3rem] items-center gap-2.5 text-xs text-label-secondary tabular-nums">
      <span className="text-right">{total ? clock(at * total) : ""}</span>
      <SliderPrimitive.Root
        aria-label="Place in the chapter"
        value={[at * 1000]}
        max={1000}
        step={5}
        disabled={!onSeek || !total}
        onValueChange={([v]) => setDrag(v / 1000)}
        onValueCommit={([v]) => { setDrag(null); onSeek?.(v / 1000); }}
        className="group/scrub relative flex h-4.5 w-full touch-none items-center select-none"
      >
        <SliderPrimitive.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-fill">
          <SliderPrimitive.Range className="absolute h-full bg-label group-hover/scrub:bg-brand" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label="Place in the chapter"
          aria-valuetext={total ? `${clock(at * total)} of ${clock(total)}` : undefined}
          className="block size-3 rounded-full bg-label outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
      </SliderPrimitive.Root>
      <span>{total ? clock(total) : ""}</span>
    </div>
  );
}

export function PlayerBar() {
  const { current, progress, read } = useLibrary();
  const { state, controls, sleep } = usePlayer();
  const session = useReaderSession();
  const route = useRoute();
  const panel = useShellFlag("panel");
  const minutesLeft = useMinutesLeft(sleep?.until);

  const shown = session?.shown ?? false;
  const live = state && session?.book.filePath === state.filePath ? state : null;
  const place = current ? progress[current.filePath] : undefined;
  const title = live?.chapterTitle || (place && placeLabel(place)) || (current ? "Not started" : "");
  const busy = live?.status === "loading";
  const playing = live?.status === "playing" || busy;
  const show = (mode: "text" | "listen") => {
    if (live && shown) controls?.setMode(mode);
    else if (current) read(current, { mode });
  };

  return (
    <footer data-player-bar aria-label="Player" className="grid h-22 shrink-0 grid-cols-[minmax(0,1fr)_minmax(20rem,30rem)_minmax(0,1fr)] items-center gap-6 border-t border-separator bg-bar pr-5 pl-4">
      {current ? (
        <button
          type="button"
          onClick={() => show("text")}
          title={shown ? undefined : "Open the book"}
          className="focus-ring flex max-w-full min-w-0 items-center gap-3.5 justify-self-start rounded-md py-1.5 pr-3 pl-1 text-left transition-colors duration-150 hover:bg-fill-secondary"
        >
          <Cover src={current.cover} title={current.title} className="w-10 rounded-xs" />
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold text-label">{title}</span>
            <span className="block truncate text-xs text-label-secondary">{current.title}</span>
          </span>
        </button>
      ) : (
        <span className="text-base text-label-secondary">Open a book to start reading</span>
      )}

      <div className="grid gap-1">
        <div className="flex items-center justify-center gap-3">
          <button type="button" aria-label="Previous chapter" title="Previous chapter" disabled={!controls?.prev} onClick={() => controls?.prev?.()} className={iconButton}>
            <SkipBack className="size-5" />
          </button>
          <button
            type="button"
            aria-label={playing ? "Pause" : "Read aloud"}
            title={playing ? "Pause" : "Read aloud"}
            disabled={!current || live?.silent}
            onClick={() => {
              if (live && controls) (playing ? controls.pause : controls.play)();
              else if (current) read(current, { autoplay: true });
            }}
            className="focus-ring grid size-10.5 shrink-0 place-items-center rounded-full bg-brand text-brand-fg transition-transform duration-150 hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-5 animate-spin" /> : playing ? <Pause className="size-5" /> : <Play className="size-5" />}
          </button>
          <button type="button" aria-label="Next chapter" title="Next chapter" disabled={!controls?.next} onClick={() => controls?.next?.()} className={iconButton}>
            <SkipForward className="size-5" />
          </button>
        </div>
        <Scrubber total={live?.total ?? 0} onSeek={controls?.seek} />
      </div>

      <div className="flex items-center justify-end gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={`Reading speed ${live?.rate ?? 1} times`} disabled={!live} className={cn(textButton, "tabular-nums")}>
            {live?.rate ?? 1}×
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuRadioGroup value={String(live?.rate ?? 1)} onValueChange={(v) => controls?.setRate(Number(v))}>
              {SPEEDS.map((s) => <DropdownMenuRadioItem key={s} value={String(s)}>{s}×</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger disabled={!live} aria-label="Sleep timer" className={cn(textButton, sleep && "text-brand")}>
            <MoonStar className="size-4.5" />
            <span className="max-[1100px]:hidden">{minutesLeft ? `${minutesLeft} min` : sleep ? "End of chapter" : "Sleep"}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuRadioGroup
              value={sleep ? String(sleep.choice) : "off"}
              onValueChange={(v) => setSleep(SLEEPS.find((s) => s.value === v)?.choice ?? null)}
            >
              {SLEEPS.map((s) => <DropdownMenuRadioItem key={s.value} value={s.value}>{s.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" aria-label="Listen" title="Voices and read aloud" disabled={!current} aria-pressed={shown && live?.mode === "listen"} onClick={() => show("listen")} className={cn(iconButton, shown && live?.mode === "listen" && "text-brand")}>
          <Headphones className="size-5" />
        </button>
        <button type="button" aria-label="Text" title="Read the text" disabled={!current} aria-pressed={shown && live?.mode === "text"} onClick={() => show("text")} className={cn(iconButton, shown && live?.mode === "text" && "text-brand")}>
          <Lines className="size-5" />
        </button>
        {shown ? (
          <button type="button" aria-label="Help with this page" title="Help with this page" disabled={!live} aria-pressed={live?.helpOpen ?? false} onClick={() => controls?.toggleHelp()} className={cn(iconButton, live?.helpOpen && "text-brand")}>
            <HelpChat className="size-5" />
          </button>
        ) : (isLibraryView(route.view) || route.view === "book") && (
          <button type="button" aria-label="Up next" title={panel ? "Hide up next" : "Show up next"} aria-pressed={panel} onClick={() => toggleShellFlag("panel")} className={cn(iconButton, panel && "text-brand")}>
            <Queue className="size-5" />
          </button>
        )}
      </div>
    </footer>
  );
}
