"use client";

/** The chapter along time, one lane per voice. Click anywhere to hear it from there. */

import * as React from "react";
import { cn } from "@/lib/utils";
import type { Playhead } from "../../lib/playhead";
import { clock, type Lane, type Timeline, type Turn } from "./timeline";

const NAMES = 220;
const PX_PER_SECOND = 10;
const TICK = 30;
const EDGE = 24;
/** After scrolling by hand, how long the view is left alone. */
const HANDS_OFF_MS = 8000;
/** Drawn beyond both sides of the view, and how far it scrolls before more is drawn. */
const SPARE = 600;
const REDRAW = 300;

const COLORS = ["var(--system-blue)", "var(--system-green)", "var(--system-orange)", "var(--system-purple)", "var(--system-teal)", "var(--system-yellow)"];

export interface LaneInfo extends Lane {
  name: string;
  voice: string;
  speaking: boolean;
}

export function VoiceLanes({ timeline, lanes, ahead, current, playhead, corner, onJump, onStep }: {
  timeline: Timeline;
  lanes: LaneInfo[];
  /** Turns of people who haven't spoken yet. */
  ahead: Turn[];
  /** Paragraph being heard, or where playing would start. */
  current: number;
  playhead: Playhead;
  /** Controls above the names. */
  corner: React.ReactNode;
  onJump: (paragraph: number) => void;
  /** One paragraph back or on, from the keyboard. */
  onStep: (dir: -1 | 1) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState({ left: 0, width: 1200 });
  const touched = React.useRef(0);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setView((v) => (Math.abs(v.left - el.scrollLeft) < REDRAW && v.width === el.clientWidth ? v : { left: el.scrollLeft, width: el.clientWidth }));
    const observer = new ResizeObserver(read);
    observer.observe(el);
    el.addEventListener("scroll", read, { passive: true });
    return () => { observer.disconnect(); el.removeEventListener("scroll", read); };
  }, []);

  /** Seconds into the chapter. */
  const position = React.useCallback(() => {
    const span = timeline.items.get(current);
    return span ? span.start + (playhead.index === current ? playhead.frac * span.length : 0) : 0;
  }, [timeline, current, playhead]);

  // The playhead moves on its own, on the compositor: the lanes render when the turn changes.
  const line = React.useRef<HTMLSpanElement>(null);
  const dot = React.useRef<HTMLSpanElement>(null);
  const slider = React.useRef<HTMLDivElement>(null);
  const [turn, setTurn] = React.useState<Turn | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let second = -1;
    const place = () => {
      const at = position();
      const x = at * PX_PER_SECOND;
      const move = `translateX(${x.toFixed(2)}px)`;
      if (line.current) line.current.style.transform = move;
      if (dot.current) dot.current.style.transform = move;
      setTurn((t) => (t && t.start <= at && at < t.end && timeline.turns.includes(t) ? t : timeline.turns.find((n) => n.start <= at && at < n.end) ?? null));
      if (Math.round(at) === second) return;
      second = Math.round(at);
      slider.current?.setAttribute("aria-valuenow", String(second));
      slider.current?.setAttribute("aria-valuetext", `${clock(at)} of ${clock(timeline.total)}`);
      // Keep it in sight, a view at a time: a timeline sliding past the text is unpleasant to read by.
      if (Date.now() - touched.current < HANDS_OFF_MS) return;
      const room = el.clientWidth - NAMES;
      if (x < el.scrollLeft || x > el.scrollLeft + room * 0.8) el.scrollLeft = x - room * 0.2;
    };
    place();
    return playhead.onFrame(place);
  }, [position, playhead, timeline]);

  // Only what is near the view is drawn: a long chapter has thousands of turns.
  const from = (view.left - SPARE) / PX_PER_SECOND;
  const to = (view.left + view.width + SPARE) / PX_PER_SECOND;
  const near = (turns: readonly Turn[]) => turns.filter((t) => t.end >= from && t.start <= to);
  const ticks: number[] = [];
  for (let t = Math.max(0, Math.floor(from / TICK) * TICK); t <= Math.min(timeline.total, to); t += TICK) ticks.push(t);
  const width = timeline.total * PX_PER_SECOND + EDGE * 2;

  const jump = (e: React.MouseEvent<HTMLElement>) => {
    const at = (e.clientX - e.currentTarget.getBoundingClientRect().left - EDGE) / PX_PER_SECOND;
    const turn = timeline.turns.find((t) => at < t.end) ?? timeline.turns[timeline.turns.length - 1];
    if (turn) onJump(turn.index);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    onStep(dir);
  };

  const row = (key: string, turns: readonly Turn[], color: (t: Turn) => string, label: React.ReactNode) => (
    <div key={key} className="flex h-11.5 border-t border-separator">
      <div className="sticky left-0 z-20 flex w-55 shrink-0 flex-col justify-center border-r border-separator bg-canvas pr-3 pl-5">{label}</div>
      <div aria-hidden onClick={jump} className="relative shrink-0 cursor-pointer" style={{ width }}>
        {near(turns).map((t) => (
          <span
            key={`${t.index}:${t.start}`}
            className="absolute inset-y-2.5 rounded-xs"
            style={{ left: EDGE + t.start * PX_PER_SECOND, width: Math.max(3, (t.end - t.start) * PX_PER_SECOND - 2), backgroundColor: color(t) }}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div
      ref={ref}
      onWheel={() => { touched.current = Date.now(); }}
      // The scroller itself is only hit on its scroll bars.
      onPointerDown={(e) => { if (e.target === e.currentTarget) touched.current = Date.now(); }}
      className="max-h-46 shrink-0 overflow-auto border-t border-separator bg-canvas"
    >
      <div className="relative min-w-full" style={{ width: NAMES + width }}>
        <div className="sticky top-0 z-30 flex h-11 bg-canvas">
          <div className="sticky left-0 z-10 flex w-55 shrink-0 items-center border-r border-separator bg-canvas px-3">{corner}</div>
          <div
            ref={slider}
            role="slider"
            tabIndex={0}
            aria-label="Place in the chapter"
            aria-valuemin={0}
            aria-valuemax={Math.round(timeline.total)}
            // Kept up to date with the playhead, above.
            aria-valuenow={0}
            onClick={jump}
            onKeyDown={onKeyDown}
            className="focus-ring relative shrink-0 cursor-pointer rounded-xs text-xs text-label-secondary tabular-nums"
            style={{ width }}
          >
            {ticks.map((t) => <span key={t} className="absolute bottom-2" style={{ left: EDGE + t * PX_PER_SECOND }}>{clock(t)}</span>)}
            <span ref={dot} aria-hidden className="absolute bottom-0 z-10 -ml-1.5 size-3 rounded-full bg-label will-change-transform" style={{ left: EDGE }} />
          </div>
        </div>
        {lanes.map((l, i) => row(
          l.key,
          l.turns,
          (t) => (l.speaking && t === turn ? "var(--accent-brand)" : l.speaker === null ? "var(--fill)" : COLORS[(i - 1) % COLORS.length]),
          <>
            <span className={cn("truncate text-sm font-semibold", l.speaking ? "text-brand" : "text-label")}>{l.name}</span>
            <span className="truncate text-xs text-label-secondary">{l.voice}</span>
          </>,
        ))}
        {ahead.length > 0 && row("ahead", ahead, () => "var(--fill-secondary)", <span className="truncate text-sm text-label-secondary">Not heard yet</span>)}
        <span ref={line} aria-hidden className="pointer-events-none absolute top-11 bottom-0 z-10 -ml-px w-0.5 bg-label will-change-transform" style={{ left: NAMES + EDGE }} />
      </div>
    </div>
  );
}
