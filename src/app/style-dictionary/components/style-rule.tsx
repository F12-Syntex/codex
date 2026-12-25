"use client";

/** One learned style: its name, how it looks on the page, and a way to have it redone. */

import * as React from "react";
import type { StyleRule as Rule } from "@shared/ai/types";
import { RefreshCw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AppearanceMode } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function StyleRule({ rule, appearance, busy, disabled, error, onRedo }: {
  rule: Rule;
  appearance: AppearanceMode;
  busy: boolean;
  /** Another style is being redone. */
  disabled: boolean;
  error?: string;
  onRedo: (instruction?: string) => void;
}) {
  const [asking, setAsking] = React.useState(false);
  const [instruction, setInstruction] = React.useState("");

  const close = () => { setAsking(false); setInstruction(""); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onRedo(instruction.trim() || undefined);
    close();
  };

  return (
    <li className="border-t border-separator py-5 first:border-t-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="min-w-0 text-section text-label">{rule.pattern}</h3>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" disabled={busy || disabled} aria-expanded={asking} onClick={() => (asking ? close() : setAsking(true))}>Say how</Button>
          <Button size="sm" variant="secondary" disabled={busy || disabled} onClick={() => onRedo()}>
            <RefreshCw className={cn("size-3.5", busy && "animate-spin motion-reduce:animate-none")} />
            {busy ? "Redoing" : "Redo"}
          </Button>
        </div>
      </div>
      {asking && (
        <form onSubmit={submit} className="mt-3 flex gap-2">
          <Input
            autoFocus
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
            placeholder="Make it more compact"
            aria-label={`How ${rule.pattern} should look`}
            className="min-w-0 flex-1"
          />
          <Button type="submit" size="sm" className="h-9">Redo it</Button>
        </form>
      )}
      <div
        data-reading-theme={appearance}
        className={cn("mt-3 overflow-x-auto rounded-lg bg-surface px-5 py-4 font-book text-lg text-label transition-opacity duration-150", busy && "opacity-50")}
        // The same markup and styles the reader puts on the page; cleaned when the chapter was formatted.
        dangerouslySetInnerHTML={{ __html: rule.exampleHtml }}
      />
      {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </li>
  );
}
