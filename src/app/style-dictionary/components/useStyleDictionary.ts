"use client";

/** The styles Codex has learned for one book, kept fresh while chapters are formatted. */

import * as React from "react";
import type { StyleDictionary } from "@shared/ai/types";
import { ai, style } from "@/lib/ai/bridge";
import { onAIEvent } from "@/lib/ai/events";
import { hasRpc } from "@/lib/ai/rpc";

const FAILED = "Couldn't redo this style. Try again in a moment.";
const UNCHANGED = "Nothing changed. No chapter with this style got a new look.";

export function useStyleDictionary(filePath: string) {
  const [dictionary, setDictionary] = React.useState<StyleDictionary | null>(null);
  const [state, setState] = React.useState<"loading" | "ready" | "failed">("loading");
  /** The style being redone; one at a time, because each touches every chapter. */
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<{ component: string; message: string } | null>(null);

  const reload = React.useCallback(async () => {
    if (!hasRpc()) return;
    try {
      setDictionary(await style.get(filePath));
      setState("ready");
    } catch {
      setState("failed");
    }
  }, [filePath]);

  React.useEffect(() => {
    // A timer, so the first load is not a state change inside the effect.
    const first = setTimeout(() => void reload(), 0);
    const off = onAIEvent("artifact", (e) => {
      if (e.filePath === filePath && e.kind === "format") void reload();
    });
    return () => { clearTimeout(first); off(); };
  }, [filePath, reload]);

  /** Restyles every passage that uses `component`, in all formatted chapters. */
  const redo = async (component: string, instruction?: string) => {
    setBusy(component);
    setError(null);
    try {
      const ticket = await style.regenerate(filePath, component, instruction);
      const r = await ai.result(ticket.jobId);
      if (r.state === "error") setError({ component, message: r.error?.message ?? FAILED });
      else if ((r.output as { updates?: unknown[] } | undefined)?.updates?.length === 0) setError({ component, message: UNCHANGED });
      await reload();
    } catch (err) {
      setError({ component, message: err instanceof Error ? err.message : FAILED });
    } finally {
      setBusy(null);
    }
  };

  return { dictionary, state, busy, error, redo };
}
