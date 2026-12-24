"use client";

/** Answers kept so the same question costs nothing twice. Clearing them loses no work of the reader's. */

import * as React from "react";
import { TASK_LABELS } from "@shared/ai/models";
import type { TaskId } from "@shared/ai/types";
import { Button } from "@/components/ui/button";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { useAICacheStats } from "@/lib/ai/useAISettings";
import { formatBytes } from "@/lib/library/files";
import { plural } from "@/lib/stats/format";

export function AICacheGroup() {
  const { stats, clear } = useAICacheStats();
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState<string | null>(null);

  const run = async (task?: TaskId) => {
    setBusy(true);
    try {
      setStatus(`Cleared ${plural(await clear(task ? { task } : {}), "answer")}.`);
    } catch {
      setStatus("Couldn't clear the answers. Try again.");
    }
    setBusy(false);
  };
  const size = (s: { rows: number; bytes: number }) => (s.rows ? `${plural(s.rows, "answer")}, ${formatBytes(s.bytes)}` : "Nothing kept yet");

  return (
    <ListGroup title="Kept AI answers" footer={<span role="status">{status ?? "Asking for the same thing again is instant and free. Cleared answers are fetched again when needed."}</span>}>
      <ListRow label="All answers" description={stats ? size(stats) : "Loading"}>
        <Button size="sm" variant="secondary" disabled={!stats?.rows || busy} onClick={() => run()}>Clear all</Button>
      </ListRow>
      {stats?.byTask.map((t) => (
        <ListRow key={t.task} label={TASK_LABELS[t.task] ?? t.task} description={size(t)}>
          <Button size="sm" variant="ghost" disabled={busy} aria-label={`Clear ${TASK_LABELS[t.task] ?? t.task}`} onClick={() => run(t.task)}>Clear</Button>
        </ListRow>
      ))}
    </ListGroup>
  );
}
