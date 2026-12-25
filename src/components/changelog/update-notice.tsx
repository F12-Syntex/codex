"use client";

/** A newer version exists: get it, watch it download, restart into it. */

import { Button } from "@/components/ui/button";
import { useUpdates } from "@/lib/use-updates";
import { APP_VERSION } from "@/lib/version";

export function UpdateNotice({ newest }: { newest: string }) {
  const { state, check, install } = useUpdates();
  const text = state.status === "downloading" ? `Downloading${state.percent === undefined ? "" : `, ${state.percent}%`}`
    : state.status === "ready" ? "Downloaded. Codex restarts to install it."
    : state.status === "checking" ? "Looking for the download"
    : state.status === "failed" ? state.message
    : `You have ${APP_VERSION}.`;
  return (
    <section aria-label="Update" className="mb-6 flex items-center gap-6 rounded-lg bg-surface px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="text-section text-label">Codex {newest} is out</p>
        <p role="status" className="mt-0.5 text-sm text-label-secondary">{text}</p>
      </div>
      {state.status === "ready" ? <Button onClick={install}>Restart now</Button>
        : <Button disabled={state.status === "checking" || state.status === "downloading"} onClick={check}>Get the update</Button>}
    </section>
  );
}
