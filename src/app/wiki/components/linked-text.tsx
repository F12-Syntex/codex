"use client";

/** Wiki text in which the names of other entries open them. */

import * as React from "react";
import type { WikiEntryListItem } from "@shared/knowledge/types";
import { useWiki } from "./wiki-context";

const EDGE = /[\s,.\-—()"'“”‘’;:!?/[\]]/;

interface Segment { text: string; id: string | null }

function link(text: string, entries: Iterable<WikiEntryListItem>, self: string | undefined): Segment[] {
  const names = [...entries].filter((e) => e.id !== self && e.name.length >= 2).sort((a, b) => b.name.length - a.name.length);
  const lower = text.toLowerCase();
  const used = new Uint8Array(text.length);
  const hits: { start: number; end: number; id: string }[] = [];
  // Longest names first: "Kim Dokja" is never linked as "Kim".
  for (const e of names) {
    const name = e.name.toLowerCase();
    for (let at = lower.indexOf(name); at !== -1; at = lower.indexOf(name, at + 1)) {
      const end = at + name.length;
      const whole = (at === 0 || EDGE.test(text[at - 1])) && (end === text.length || EDGE.test(text[end]));
      if (!whole || used.subarray(at, end).includes(1)) continue;
      used.fill(1, at, end);
      hits.push({ start: at, end, id: e.id });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start > cursor) out.push({ text: text.slice(cursor, h.start), id: null });
    out.push({ text: text.slice(h.start, h.end), id: h.id });
    cursor = h.end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), id: null });
  return out;
}

export function LinkedText({ text, self }: { text: string; self?: string }) {
  const { entries, openEntry } = useWiki();
  const parts = React.useMemo(() => link(text, entries.values(), self), [text, entries, self]);
  return parts.map((p, i) => p.id ? (
    <button
      key={i}
      type="button"
      onClick={() => openEntry(p.id!)}
      className="focus-ring inline rounded-xs text-left underline decoration-label-tertiary/50 underline-offset-3 hover:decoration-current"
    >
      {p.text}
    </button>
  ) : <React.Fragment key={i}>{p.text}</React.Fragment>);
}
