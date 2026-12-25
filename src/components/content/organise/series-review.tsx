"use client";

/**
 * Volumes that seem to belong together, found by titles and file names (and AI tags for the gaps).
 * Nothing is grouped until you say so; "Not a series" is remembered.
 */

import * as React from "react";
import { Loader2 } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { hasRpc } from "@/lib/ai/rpc";
import { libraryAI } from "@/lib/library/bridge";
import { errorText } from "@/lib/library/files";
import { plural } from "@/lib/stats/format";
import type { SeriesSuggestion } from "@shared/library/types";

export function SeriesReview() {
  const { items, byPath, overview, toast } = useLibrary();
  const [found, setFound] = React.useState<SeriesSuggestion[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Looks again after a group was accepted or dismissed (`overview`) and when books come or go.
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    libraryAI.detectSeries().then(
      (s) => alive && setFound(s),
      (e) => {
        if (!alive) return;
        setFound([]);
        setError(errorText(e));
      },
    );
    return () => { alive = false; };
  }, [items.length, overview]);

  const decide = async (groups: SeriesSuggestion[], accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await libraryAI.applySeries(groups.flatMap((g) => g.volumes.map((v) =>
        accept ? { filePath: v.filePath, name: g.name, number: v.number } : { filePath: v.filePath, name: g.name, status: "dismissed" as const })));
      setFound((list) => list?.filter((g) => !groups.includes(g)) ?? null);
      if (accept) toast({ id: "series", message: groups.length === 1 ? `${groups[0].name} is now a series` : `Grouped ${groups.length} series` });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Series">
      <div className="flex min-h-8.5 items-center justify-between gap-4">
        <h2 className="text-title text-label">Series to check</h2>
        {found && found.length > 1 && <Button variant="secondary" size="sm" disabled={busy} onClick={() => void decide(found, true)}>Group all {found.length}</Button>}
      </div>
      <p className="mt-1 mb-2 text-sm text-label-secondary">Volumes that seem to belong together, by their titles and file names. Grouped series show their volumes in order.</p>
      {error && <p role="alert" className="py-2 text-sm text-danger">{error}</p>}
      {found === null ? (
        <p role="status" className="flex items-center gap-2 py-3 text-base text-label-secondary"><Loader2 className="size-4 animate-spin" />Looking for volumes</p>
      ) : found.length === 0 ? (
        <p className="py-3 text-base text-label">Nothing to check right now.</p>
      ) : (
        <ul className="[&>li+li]:border-t [&>li+li]:border-separator">
          {found.map((g) => {
            const numbers = g.volumes.flatMap((v) => (v.number === null ? [] : [v.number]));
            return (
              <li key={g.key} className="flex min-h-18 items-center gap-4 py-2">
                {/* Fixed width, so every name starts at the same place. */}
                <span className="flex w-20 shrink-0">
                  {g.volumes.slice(0, 3).map((v, n) => {
                    const item = byPath.get(v.filePath);
                    return <span key={v.filePath} className="-ml-4 block first:ml-0" style={{ zIndex: 3 - n }}><Cover src={item?.cover ?? ""} title={item?.title ?? g.name} className="w-9 rounded-xs" /></span>;
                  })}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-headline text-label">{g.name}</span>
                  <span className="block truncate text-xs text-label-secondary tabular-nums">
                    {plural(g.volumes.length, "volume")}{numbers.length > 0 && `: ${numbers.join(", ")}`}{g.source === "ai" && ". Suggested by AI"}
                  </span>
                </span>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void decide([g], false)}>Not a series</Button>
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => void decide([g], true)}>Group</Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
