"use client";

/** On the book page: scores chapters read before heat existed, only when asked, with the price first. */

import * as React from "react";
import { Flame } from "@/components/icons";
import { formatUsd } from "@/components/settings/format";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAIHealth } from "@/lib/ai/useAISettings";
import { heatApi } from "@/lib/heat/bridge";
import { plural } from "@/lib/stats/format";
import type { HeatPlan, HeatRun } from "@shared/heat/types";

export function HeatCatchUp({ filePath, run, scored }: { filePath: string; run: HeatRun | null; scored: number }) {
  const { hasKey } = useAIHealth();
  const [plan, setPlan] = React.useState<HeatPlan | null>(null);
  const [open, setOpen] = React.useState(false);
  const running = run?.state === "running";

  React.useEffect(() => {
    if (!hasKey || running) return;
    let alive = true;
    heatApi.plan(filePath).then((p) => { if (alive) setPlan(p); }, () => undefined);
    return () => { alive = false; };
  }, [filePath, hasKey, running, scored]);

  if (!hasKey) return null;
  if (running) {
    return (
      <span role="status" className="flex items-center gap-2 pl-3 text-sm text-label-secondary tabular-nums">
        {run.total ? `Scoring heat, ${run.done} of ${run.total}` : "Scoring heat"}
        <Button variant="secondary" size="xs" onClick={() => void heatApi.stop(filePath)}>Stop</Button>
      </span>
    );
  }
  if (!plan?.unscored) return null;
  return (
    <>
      <Button variant="ghost" size="sm" className="text-label" onClick={() => setOpen(true)}><Flame />{run?.state === "error" ? "Heat stopped early" : "Score earlier chapters"}</Button>
      <CatchUpDialog open={open} onClose={() => setOpen(false)} filePath={filePath} plan={plan} error={run?.state === "error" ? run.error : undefined} />
    </>
  );
}

function CatchUpDialog({ open, onClose, filePath, plan, error }: { open: boolean; onClose: () => void; filePath: string; plan: HeatPlan; error?: string }) {
  const [picked, setPicked] = React.useState(0);
  const option = plan.options[Math.min(picked, plan.options.length - 1)];
  const all = option.chapters === plan.unscored;
  const start = () => {
    void heatApi.catchUp(filePath, option.chapters).catch(() => undefined);
    onClose();
  };
  return (
    <GlassModal open={open} onClose={onClose} title="Score earlier chapters" width={480} height={360}>
      <GlassModal.Body>
        <p className="text-base text-pretty text-label-secondary">
          New chapters get a heat score as you finish them. {plan.unscored === 1 ? "1 chapter" : `${plan.unscored} chapters`} you read before {plan.unscored === 1 ? "has" : "have"} none yet.
        </p>
        {plan.options.length > 1 && (
          <SegmentedControl
            fill
            className="mt-4"
            aria-label="How many"
            value={String(option.chapters)}
            onValueChange={(v) => setPicked(plan.options.findIndex((o) => String(o.chapters) === v))}
            options={plan.options.map((o) => ({ value: String(o.chapters), label: o.chapters === plan.unscored ? `All ${o.chapters}` : `Last ${o.chapters}` }))}
          />
        )}
        <p className="mt-4 h-10 text-sm text-label-secondary">
          {option.costUsd === null
            ? `${plural(option.chapters, "chapter")} will be sent to your AI model. Its price isn’t known.`
            : `${option.costUsd < 0.01 ? "Less than a cent" : `About ${formatUsd(option.costUsd)}`} on your AI key for ${all ? "all of them" : `the last ${option.chapters}`}. Your daily limit still applies, and you can stop at any time.`}
        </p>
        {error && <p className="mt-2 line-clamp-2 text-sm text-danger" title={error}>Last time it stopped: {error}</p>}
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={start}>Score {plural(option.chapters, "chapter")}</Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
