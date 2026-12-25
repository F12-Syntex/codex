"use client";

import { useEffect, useState } from "react";
import { APP_VERSION } from "@/lib/version";

function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** The newest release when it is newer than this build, else null. */
export function useUpdateAvailable(): string | null {
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    fetch("https://api.github.com/repos/F12-Syntex/codex/releases/latest", { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => r.json())
      .then((data) => {
        const version = String(data?.tag_name ?? "").replace(/^v/, "");
        if (version && newer(version, APP_VERSION)) setLatest(version);
      })
      .catch(() => {});
  }, []);
  return latest;
}

/** Checks for a new version and reports each step as one line of text. */
export async function checkForUpdates(report: (message: string, failed?: boolean) => void): Promise<void> {
  const api = window.electronAPI;
  if (!api?.checkForUpdates) return report("Updates aren’t available here", true);
  report("Checking for updates…");
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const finish = (message: string, failed?: boolean) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    off?.();
    report(message, failed);
  };
  const version = (data: unknown) => (data as { version?: string } | undefined)?.version ?? "";
  const off = api.onUpdateStatus?.((e) => {
    if (e.status === "not-available") finish("Codex is up to date");
    else if (e.status === "available") {
      if (timer) clearTimeout(timer);
      report(`Downloading version ${version(e.data)}…`);
    } else if (e.status === "downloaded") finish(`Version ${version(e.data)} is ready. Restart Codex to install it.`);
    else if (e.status === "error") finish("Couldn’t check for updates", true);
  });
  timer = setTimeout(() => finish("Couldn’t check for updates", true), 20_000);
  try {
    // Null when this build doesn't update itself (not installed); no status event follows then.
    if ((await api.checkForUpdates()) === null) finish("This build doesn’t update itself", true);
  } catch (err) {
    // With an update waiting, the reply itself can't cross to this window; the events still do.
    if (!String(err).includes("cloned")) finish("Couldn’t check for updates", true);
  }
}
