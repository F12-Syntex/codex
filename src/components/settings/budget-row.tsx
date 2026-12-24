"use client";

/** The daily spending limit, with what today has cost so far. */

import * as React from "react";
import type { PublicAISettings } from "@shared/ai/types";
import { ListRow } from "@/components/ui/list-group";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Switch } from "@/components/ui/switch";
import { useAIUsage, type useAISettings } from "@/lib/ai/useAISettings";
import { formatUsd, startOfDay } from "./format";

export function BudgetRow({ settings, update }: { settings: PublicAISettings; update: ReturnType<typeof useAISettings>["update"] }) {
  const on = settings.dailyBudgetUsd !== undefined;
  // Kept, so switching the limit off and on again brings the same amount back.
  const [amount, setAmount] = React.useState(settings.dailyBudgetUsd ?? 1);
  const [sinceMs] = React.useState(() => startOfDay());
  const { usage } = useAIUsage({ sinceMs });
  const spent = usage ? `${formatUsd(usage.costUsd)} used today` : undefined;
  return (
    <ListRow label="Spend at most each day" description={on ? spent : ["No limit", spent].filter(Boolean).join(", ")}>
      {on && (
        <NumberStepper
          label="Daily limit in US dollars"
          value={settings.dailyBudgetUsd ?? amount}
          min={0.5}
          max={100}
          step={0.5}
          format={(v) => `$${v.toFixed(2)}`}
          onValueChange={(v) => { setAmount(v); void update({ dailyBudgetUsd: v }); }}
        />
      )}
      <Switch checked={on} onCheckedChange={(v) => void update({ dailyBudgetUsd: v ? amount : undefined })} aria-label="Limit what AI spends each day" />
    </ListRow>
  );
}
