"use client";

/** The styles AI formatting has settled on in this book. They are changed in the style dictionary. */

import { useEffect, useState } from "react";
import type { StyleRule } from "@shared/ai/types";
import { ChevronRight } from "@/components/icons";
import { hasRpc, style } from "@/lib/ai/bridge";
import { onAIEvent } from "@/lib/ai/events";
import { PanelSection } from "./rows";

const SHOWN = 6;

export function BookStyles({ filePath, onOpen }: { filePath: string; onOpen: () => void }) {
  const [rules, setRules] = useState<StyleRule[] | null>(null);
  useEffect(() => {
    if (!hasRpc()) return;
    let live = true;
    const load = () => void style.get(filePath).then((d) => { if (live) setRules(d.rules); }, () => undefined);
    load();
    const off = onAIEvent("artifact", (e) => { if (e.filePath === filePath && e.kind === "format") load(); });
    return () => { live = false; off(); };
  }, [filePath]);

  if (!rules) return null;
  return (
    <PanelSection title="Styles in this book">
      {rules.length === 0 ? (
        <p className="py-1 text-xs text-label-secondary">Formatting adds a style here for every kind of message, stat or item it meets.</p>
      ) : (
        <ul className="divide-y divide-separator">
          {rules.slice(0, SHOWN).map((r) => <li key={r.id} className="py-2 text-sm text-label">{r.pattern}</li>)}
        </ul>
      )}
      {rules.length > 0 && (
        <button type="button" onClick={onOpen} className="focus-ring -mx-2 mt-1 flex h-9 w-[calc(100%+1rem)] items-center justify-between rounded-md px-2 text-left text-sm text-label-secondary transition-colors duration-150 hover:bg-fill-tertiary hover:text-label">
          {rules.length > SHOWN ? `All ${rules.length} styles` : "See and change them"}
          <ChevronRight className="size-3.5" />
        </button>
      )}
    </PanelSection>
  );
}
