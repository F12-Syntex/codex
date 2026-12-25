"use client";

/** The chapter as it is read: the line being heard is bright and stays in the middle. */

import * as React from "react";
import type { RenderedPara } from "@shared/pipeline/types";
import { cn } from "@/lib/utils";
import type { Playhead } from "../../lib/playhead";
import { wordRange } from "./word-range";

const HANDS_OFF_MS = 8000;
const WORD = "listen-word";

export function ReadingLines({ paras, current, playhead, light, readUpTo, style, onPlayFrom, before, after }: {
  paras: RenderedPara[];
  /** Paragraph being heard, or where playing would start. */
  current: number;
  /** Lights up the word being read; null for none. */
  playhead: Playhead | null;
  /** Dim everything but the current line. */
  light: boolean;
  /** Paragraphs before this one were read and are dimmed; -1 for none. */
  readUpTo: number;
  style: React.CSSProperties;
  onPlayFrom: (paragraph: number) => void;
  before?: React.ReactNode;
  after?: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const touched = React.useRef(0);
  const placed = React.useRef(false);

  React.useEffect(() => {
    if (Date.now() - touched.current < HANDS_OFF_MS) return;
    const view = ref.current;
    const line = view?.querySelector<HTMLElement>(`[data-line="${current}"]`);
    if (!view || !line) return;
    const v = view.getBoundingClientRect();
    const l = line.getBoundingClientRect();
    const by = l.top + l.height / 2 - (v.top + v.height / 2);
    // On to the next line it glides; a jump further off is cut to, as a long slide makes people queasy.
    const still = !placed.current || Math.abs(by) > v.height * 0.6 || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    placed.current = true;
    view.scrollTo({ top: view.scrollTop + by, behavior: still ? "instant" : "smooth" });
  }, [current, paras]);

  React.useEffect(() => {
    if (!playhead) return;
    const light = () => {
      const line = playhead.word < 0 || playhead.index !== current ? null : ref.current?.querySelector(`[data-line="${current}"]`);
      const range = line && wordRange(line, playhead.word);
      if (range) CSS.highlights.set(WORD, new Highlight(range));
      else CSS.highlights.delete(WORD);
    };
    light();
    const off = playhead.onWord(light);
    return () => {
      off();
      CSS.highlights.delete(WORD);
    };
  }, [current, playhead, paras]);

  return (
    <div
      ref={ref}
      onWheel={() => { touched.current = Date.now(); }}
      className="min-h-0 flex-1 overflow-y-auto bg-canvas px-10 py-8"
    >
      {/* Painted by the browser over the text itself, so nothing reflows from word to word. */}
      <style>{`::highlight(${WORD}) { color: var(--accent-brand); }`}</style>
      <div className="mx-auto max-w-3xl text-label [&_.wiki-entity]:no-underline!" style={style}>
        {before}
        {paras.map((p, i) => p.hidden ? null : (
          <Line key={p.id} index={i} html={p.html} playable={!!p.speech} current={i === current} dim={i < readUpTo ? "read" : light && i !== current ? "rest" : null} onPlayFrom={onPlayFrom} />
        ))}
        {after}
      </div>
    </div>
  );
}

const Line = React.memo(function Line({ index, html, playable, current, dim, onPlayFrom }: {
  index: number;
  html: string;
  playable: boolean;
  current: boolean;
  dim: "read" | "rest" | null;
  onPlayFrom: (paragraph: number) => void;
}) {
  const inner = React.useMemo(() => ({ __html: html }), [html]);
  return (
    <div
      data-line={index}
      aria-current={current || undefined}
      onClick={playable ? () => { if (!window.getSelection()?.toString()) onPlayFrom(index); } : undefined}
      className={cn(
        "mb-[0.8em] transition-opacity duration-150 motion-reduce:transition-none",
        playable && "cursor-pointer hover:opacity-100",
        dim === "read" ? "opacity-40" : dim === "rest" ? "opacity-60" : "opacity-100",
      )}
      dangerouslySetInnerHTML={inner}
    />
  );
});
