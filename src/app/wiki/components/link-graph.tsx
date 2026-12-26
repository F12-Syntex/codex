"use client";

/** One entry in the middle, the people and places it is connected to around it. */

import * as React from "react";
import { relationText } from "@shared/knowledge/relation-text";
import type { WikiEntryListItem } from "@shared/knowledge/types";
import { cn } from "@/lib/utils";
import type { Link, Tone } from "./relations";
import { toneOf } from "./relations";

const STROKE: Record<Tone, string> = { warm: "var(--system-green)", tense: "var(--accent-brand)", plain: "var(--label-tertiary)" };

interface Spot { x: number; y: number }

/** Around an ellipse from the top, in percent; two sit above and below, where their labels have room. Every second one sits further in when it gets crowded. */
function place(i: number, n: number): Spot {
  const angle = -Math.PI / 2 + ((i + (n % 2 || n === 2 ? 0 : 0.5)) / n) * Math.PI * 2;
  const reach = n > 6 && i % 2 ? 0.72 : 1;
  return { x: 50 + Math.cos(angle) * 38 * reach, y: 50 + Math.sin(angle) * 41 * reach };
}

export function LinkGraph({ center, links, max = 6, onPick, onCenter, className }: {
  center: WikiEntryListItem;
  links: readonly Link[];
  max?: number;
  onPick: (id: string) => void;
  /** Without it the middle is plain text. */
  onCenter?: () => void;
  className?: string;
}) {
  const shown = links.slice(0, max);
  const spots = shown.map((_, i) => place(i, shown.length));
  const middle = "absolute flex h-8 max-w-45 -translate-x-1/2 -translate-y-1/2 items-center rounded-full bg-label px-3 text-sm font-semibold text-canvas";
  return (
    <div className={cn("relative w-full", className)}>
      <svg aria-hidden className="absolute inset-0 size-full">
        {shown.map((l, i) => (
          <line key={l.entry.id} x1="50%" y1="50%" x2={`${spots[i].x}%`} y2={`${spots[i].y}%`} strokeWidth={2} style={{ stroke: STROKE[toneOf(l.relation)] }} />
        ))}
      </svg>
      {shown.map((l, i) => (
        <React.Fragment key={l.entry.id}>
          <span
            className="absolute max-w-32 -translate-x-1/2 -translate-y-1/2 truncate bg-canvas px-1 text-xs text-label-secondary"
            style={{ left: `${50 + (spots[i].x - 50) * 0.54}%`, top: `${50 + (spots[i].y - 50) * 0.54}%` }}
          >
            {relationText(l.relation)}
          </span>
          <button
            type="button"
            title={l.entry.shortDescription}
            onClick={() => onPick(l.entry.id)}
            className="focus-ring absolute flex h-8 max-w-40 -translate-x-1/2 -translate-y-1/2 items-center group rounded-full bg-canvas px-3 text-sm font-semibold text-label"
            style={{ left: `${spots[i].x}%`, top: `${spots[i].y}%` }}
          >
            {/* The see-through fill sits on an opaque button, so the line behind never shows. */}
            <span aria-hidden className="absolute inset-0 -z-10 rounded-full bg-fill-secondary transition-colors duration-150 group-hover:bg-fill" />
            <span className="truncate">{l.entry.name}</span>
          </button>
        </React.Fragment>
      ))}
      {onCenter
        ? <button type="button" onClick={onCenter} title="Open this entry" className={cn(middle, "focus-ring top-1/2 left-1/2 transition-shadow duration-150 hover:shadow-[0_0_0_3px_var(--fill)]")}><span className="truncate">{center.name}</span></button>
        : <span className={cn(middle, "top-1/2 left-1/2")}><span className="truncate">{center.name}</span></span>}
    </div>
  );
}
