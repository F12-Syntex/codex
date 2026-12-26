"use client";

/** Wiki text in which the names of other entries open them. */

import * as React from "react";
import { linkNames } from "@shared/knowledge/name-links";
import { useWiki } from "./wiki-context";

export function LinkedText({ text, self }: { text: string; self?: string }) {
  const { names, openEntry } = useWiki();
  const parts = React.useMemo(() => linkNames(text, names, self), [text, names, self]);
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
