"use client";

/** Whether a newer Codex exists, and how far its download is. */

import * as React from "react";

export type UpdateState =
  | { status: "idle" | "checking" | "current" }
  | { status: "downloading"; version?: string; percent?: number }
  | { status: "ready"; version?: string }
  | { status: "failed"; message: string };

export function useUpdates() {
  const [state, setState] = React.useState<UpdateState>({ status: "idle" });

  React.useEffect(() => window.electronAPI?.onUpdateStatus?.((event) => {
    const data = (event.data ?? {}) as { version?: string; percent?: number; message?: string };
    switch (event.status) {
      case "checking": return setState({ status: "checking" });
      case "not-available": return setState({ status: "current" });
      case "available": return setState({ status: "downloading", version: data.version });
      case "progress": return setState((s) => ({ status: "downloading", version: s.status === "downloading" ? s.version : undefined, percent: data.percent }));
      case "downloaded": return setState({ status: "ready", version: data.version });
      case "error": return setState({ status: "failed", message: data.message ?? "The update server didn't answer." });
    }
  }), []);

  /** The events carry the real answer; this only ends a check that got none. */
  const settle = (message: string) => setState((s) => (s.status === "checking" ? { status: "failed", message } : s));
  const check = async () => {
    setState({ status: "checking" });
    try {
      const found = await window.electronAPI?.checkForUpdates();
      // Run from source, the updater does nothing and says nothing.
      if (!found) settle("Updates arrive in the installed app only.");
    } catch {
      settle("Couldn't check for updates. Try again later.");
    }
  };
  const install = () => window.electronAPI?.installUpdate();
  return { state, check, install };
}
