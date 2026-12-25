"use client";

/** One version: its number and date on the left, what changed on the right. */

import * as React from "react";
import { ChevronDown, ExternalLink } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Change, ChangeKind, Version } from "./history";
import { NotesText } from "./notes-text";

export const KINDS: { value: ChangeKind; label: string }[] = [
  { value: "feature", label: "New" },
  { value: "improvement", label: "Improved" },
  { value: "fix", label: "Fixed" },
  { value: "chore", label: "Under the hood" },
];

function date(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: "numeric", month: "long", ...(thisYear ? {} : { year: "numeric" }) });
}

function ChangeRow({ change }: { change: Change }) {
  const [open, setOpen] = React.useState(false);
  if (!change.details) return <li className="py-1 text-base text-label">{change.title}</li>;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="focus-ring group flex w-full items-start gap-2 rounded-sm py-1 text-left text-base text-label">
        <span className="min-w-0 group-hover:underline">{change.title}</span>
        <ChevronDown className={cn("mt-1 size-3.5 shrink-0 text-label-secondary transition-transform duration-150", open && "rotate-180")} />
      </button>
      {open && <div className="pb-3 pl-4"><NotesText text={change.details} /></div>}
    </li>
  );
}

export function VersionEntry({ version, note, children }: { version: Pick<Version, "number" | "date">; note?: string; children: React.ReactNode }) {
  return (
    <li className="grid gap-x-8 gap-y-2 border-t border-separator py-6 @2xl:grid-cols-[150px_minmax(0,1fr)]">
      <div>
        <h2 className="text-title text-label tabular-nums">{version.number ?? "Not released yet"}</h2>
        <p className="text-sm text-label-secondary">{[date(version.date), note].filter(Boolean).join(", ")}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </li>
  );
}

export function VersionChanges({ version, filtered }: { version: Version; filtered: boolean }) {
  const { release, changes } = version;
  return (
    <>
      {release?.name && <h3 className="text-section mb-2 text-label">{release.name}</h3>}
      {/* Written notes say it better than the list, unless one kind was asked for. */}
      {release?.notes && !filtered ? <NotesText text={release.notes} /> : KINDS.map(({ value, label }) => {
        const mine = changes.filter((c) => c.kind === value);
        return mine.length > 0 && (
          <section key={value} className="mb-3 last:mb-0">
            <h3 className="text-sm font-semibold text-label-secondary">{label}</h3>
            <ul>{mine.map((c) => <ChangeRow key={c.id} change={c} />)}</ul>
          </section>
        );
      })}
      {release && (
        <Button variant="link" size="sm" className="mt-2 px-0" onClick={() => window.open(release.url, "_blank")}>
          Read it on GitHub <ExternalLink />
        </Button>
      )}
    </>
  );
}
