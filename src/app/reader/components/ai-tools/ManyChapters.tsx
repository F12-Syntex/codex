"use client";

/** Work through a range of chapters: what, which ones, how far it is and what it costs. */

import { useState } from "react";
import type { ChapterKind } from "@shared/ai/types";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronsUpDown } from "@/components/icons";
import { MenuSelect } from "@/components/ui/menu-select";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Slider } from "@/components/ui/slider";
import { bulkProgress, useBookAIPrefs, useBulkRun } from "@/lib/ai/chapters";
import { useAISettings, useAIUsage } from "@/lib/ai/useAISettings";
import { bulkFailed, bulkHeadline, orderedKinds } from "./bulk";
import { KIND_META, KIND_ORDER, fmtDuration, kindOn } from "./kind-meta";
import { PanelSection } from "./rows";

type Which = "upto" | "rest" | "all" | "custom";
const RANGES: { value: Which; label: string }[] = [
  { value: "upto", label: "Up to this chapter" },
  { value: "rest", label: "From this chapter on" },
  { value: "all", label: "Whole book" },
  { value: "custom", label: "Choose chapters" },
];

const usd = (n: number) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
const midnight = () => new Date().setHours(0, 0, 0, 0);

export function ManyChapters({ filePath, chapterIndex, totalChapters, chapterLabel }: {
  filePath: string;
  chapterIndex: number;
  totalChapters: number;
  chapterLabel: (index: number) => string;
}) {
  const { prefs } = useBookAIPrefs(filePath);
  const { settings } = useAISettings();
  const [since] = useState(midnight);
  const { usage } = useAIUsage({ sinceMs: since });
  const run = useBulkRun(filePath);
  const [which, setWhich] = useState<Which>("upto");
  const [custom, setCustom] = useState<[number, number] | null>(null);
  // Comments are chatter: they are left out until asked for.
  const [left, setLeft] = useState<ChapterKind[]>(["comments"]);
  const [starting, setStarting] = useState(false);

  const last = Math.max(0, totalChapters - 1);
  const here = Math.min(chapterIndex, last);
  const [from, to] = which === "upto" ? [0, here] : which === "rest" ? [here, last] : which === "all" ? [0, last] : custom ?? [0, here];
  const count = totalChapters ? to - from + 1 : 0;
  const on = prefs ? KIND_ORDER.filter((k) => kindOn(prefs, k)) : [];
  const kinds = on.filter((k) => !left.includes(k));
  const { status } = run;

  const start = async () => {
    setStarting(true);
    await run.start({ kinds, from, to });
    setStarting(false);
  };

  const spent = usage && settings?.hasKey
    ? settings.dailyBudgetUsd !== undefined ? `${usd(usage.costUsd)} of ${usd(settings.dailyBudgetUsd)} today` : `${usd(usage.costUsd)} spent today`
    : null;

  return (
    <PanelSection title="Many chapters">
      {status && (
        <div role="status" className="pt-1 pb-3">
          <p className="text-sm font-medium text-label tabular-nums">{bulkHeadline(status)}</p>
          {run.running && <ProgressBar className="mt-2" value={bulkProgress(status) * 100} />}
          <dl className="mt-2 space-y-0.5 text-xs text-label-secondary tabular-nums">
            {orderedKinds(status).map((k) => {
              const p = status.perKind[k];
              return (
                <div key={k} className="flex justify-between gap-3">
                  <dt>{KIND_META[k].label}</dt>
                  <dd>{p.failed > 0 && <span className="text-danger">{p.failed} didn’t work, </span>}{p.done} of {p.total}</dd>
                </div>
              );
            })}
          </dl>
          {run.running && status.active[0] && (
            <p className="mt-2 text-xs text-label-secondary">
              Now: {chapterLabel(status.active[0].chapterIndex)}{status.etaMs ? `, about ${fmtDuration(status.etaMs)} left` : ""}
            </p>
          )}
          {!run.running && bulkFailed(status) > 0 && <p className="mt-2 text-xs text-label-secondary">Start again to retry them. Finished chapters aren’t redone.</p>}
        </div>
      )}

      {run.running ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-label-secondary tabular-nums">{spent}</p>
          <Button size="sm" variant="secondary" onClick={() => void run.cancel()}>Stop</Button>
        </div>
      ) : on.length === 0 ? (
        <p className="py-1 text-xs text-label-secondary">Switch on a tool above and it can work through as many chapters as you like.</p>
      ) : (
        <div className="space-y-2 pt-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="secondary" className="h-8 w-full justify-between" aria-label="What to do">
                <span className="truncate">{kinds.length ? kinds.map((k, i) => (i ? KIND_META[k].label.toLowerCase() : KIND_META[k].label)).join(", ") : "Nothing chosen"}</span>
                <ChevronsUpDown className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {on.map((k) => (
                <DropdownMenuCheckboxItem key={k} checked={!left.includes(k)} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => setLeft((l) => (v ? l.filter((x) => x !== k) : [...l, k]))}>
                  {KIND_META[k].label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="flex gap-2">
            <MenuSelect label="Which chapters" value={which} onValueChange={(v) => { if (v === "custom") setCustom([from, to]); setWhich(v); }} options={RANGES} className="min-w-0 flex-1" />
            <Button size="sm" className="h-8" disabled={kinds.length === 0 || starting || count === 0 || settings?.hasKey === false} onClick={() => void start()}>Start</Button>
          </div>
          {which === "custom" && (
            <div className="space-y-1 pt-1">
              <Slider min={0} max={last} step={1} value={[from, to]} disabled={totalChapters <= 1} onValueChange={(v) => setCustom([Math.min(v[0], v[1]), Math.max(v[0], v[1])])} aria-label="Chapters" />
              <div className="flex justify-between gap-3 text-xs text-label-secondary">
                <span className="truncate">{chapterLabel(from)}</span>
                <span className="truncate text-right">{chapterLabel(to)}</span>
              </div>
            </div>
          )}
          <p className="text-xs text-label-secondary tabular-nums">
            {count} {count === 1 ? "chapter" : "chapters"}; finished ones aren’t redone.{spent && ` ${spent}.`}
          </p>
          {run.error && <p role="alert" className="text-xs text-danger">{run.error}</p>}
        </div>
      )}
    </PanelSection>
  );
}
