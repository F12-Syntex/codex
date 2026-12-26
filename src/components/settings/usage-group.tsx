"use client";

/** What AI has cost, in all and for each feature. */

import * as React from "react";
import { TASK_LABELS } from "@shared/ai/models";
import type { TaskId } from "@shared/ai/types";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAIUsage } from "@/lib/ai/useAISettings";
import { plural } from "@/lib/stats/format";
import { formatTokens, formatUsd, startOfDay } from "./format";

type Span = "today" | "week" | "month";
const DAYS_BACK: Record<Span, number> = { today: 0, week: 6, month: 29 };

const what = (t: { requests: number; promptTokens: number; completionTokens: number }) =>
  `${plural(t.requests, "request")}, ${formatTokens(t.promptTokens + t.completionTokens)} tokens`;

export function UsageGroup() {
  const [span, setSpan] = React.useState<Span>("today");
  const sinceMs = React.useMemo(() => startOfDay(DAYS_BACK[span]), [span]);
  const { usage } = useAIUsage({ sinceMs });
  const tasks = usage?.byTask.filter((t) => t.requests > 0) ?? [];
  return (
    <ListGroup title="Spent on AI" footer={usage && usage.cacheHits > 0 ? `${plural(usage.cacheHits, "answer")} came from earlier ones at no cost.` : "Prices come from OpenRouter and Google."}>
      <ListRow label={usage ? formatUsd(usage.costUsd) : "Loading"} description={usage ? `${what(usage)}${usage.errors ? `, ${usage.errors} failed` : ""}` : undefined}>
        <SegmentedControl<Span>
          aria-label="Period"
          value={span}
          onValueChange={setSpan}
          options={[{ value: "today", label: "Today" }, { value: "week", label: "7 days" }, { value: "month", label: "30 days" }]}
        />
      </ListRow>
      {tasks.map((t) => (
        <ListRow key={t.task} label={TASK_LABELS[t.task as TaskId] ?? t.task} description={what(t)}>
          <span className="text-sm text-label tabular-nums">{formatUsd(t.costUsd)}</span>
        </ListRow>
      ))}
    </ListGroup>
  );
}
