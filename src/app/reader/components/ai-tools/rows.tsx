"use client";

/** The rows of the reader's side panels: a label with a note under it, and one control at the end. */

import * as React from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function PanelSection({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="px-5 pt-5">
      {title && <h2 className="mb-1 text-base font-bold text-label">{title}</h2>}
      {children}
    </section>
  );
}

export function PanelRows({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-separator", className)}>{children}</div>;
}

export function PanelLine({ label, note, tone, children }: {
  label: React.ReactNode;
  note?: React.ReactNode;
  tone?: "danger" | "warning";
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-13 items-center justify-between gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-label">{label}</p>
        {note && <p className={cn("mt-0.5 text-xs", tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-label-secondary")}>{note}</p>}
      </div>
      {children}
    </div>
  );
}

export function SwitchLine({ label, name, note, tone, checked, disabled, onCheckedChange, children }: {
  label: React.ReactNode;
  /** Accessible name, when `label` is more than text. */
  name?: string;
  note?: React.ReactNode;
  tone?: "danger" | "warning";
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (on: boolean) => void;
  /** Extra control before the switch. */
  children?: React.ReactNode;
}) {
  return (
    <PanelLine label={label} note={note} tone={tone}>
      {children}
      <Switch checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} aria-label={name ?? (typeof label === "string" ? label : undefined)} />
    </PanelLine>
  );
}
